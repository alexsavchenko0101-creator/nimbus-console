#!/usr/bin/env python3
"""Line-framed bridge between Nimbus and remote Claude Code print sessions."""

import json
import os
import signal
import subprocess
import sys
import threading
from urllib.parse import quote, urlsplit, urlunsplit


write_lock = threading.Lock()
state_lock = threading.Lock()
current_process = None
current_turn = None
session_id = ""
session_started = False
stop_requested = False
workdir = os.path.realpath(os.path.expanduser(sys.argv[1])) if len(sys.argv) > 1 else os.getcwd()
base_env = os.environ.copy()
home = os.path.expanduser("~")
preferred_bins = [os.path.join(home, path) for path in (".local/bin", "bin", ".npm-global/bin")]
base_env["PATH"] = os.pathsep.join([*preferred_bins, base_env.get("PATH", "")])


def emit(payload):
    with write_lock:
        sys.stdout.write(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n")
        sys.stdout.flush()


def configure_proxy(message):
    proxy = str(message.get("url") or "")
    username = str(message.get("username") or "")
    password = str(message.get("password") or "")
    if not proxy:
        return
    if username:
        parsed = urlsplit(proxy)
        host = parsed.hostname or ""
        if ":" in host and not host.startswith("["):
            host = f"[{host}]"
        authority = host + (f":{parsed.port}" if parsed.port else "")
        authority = f"{quote(username, safe='')}:{quote(password, safe='')}@{authority}"
        proxy = urlunsplit((parsed.scheme, authority, "", "", ""))
    for key in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
        base_env[key] = proxy


def route_event(event):
    kind = event.get("type")
    if kind == "system" and event.get("subtype") == "init":
        global session_started
        session_started = True
        emit({"type": "session", "sessionId": event.get("session_id") or session_id, "model": event.get("model")})
    elif kind == "stream_event":
        payload = event.get("event") or {}
        delta = payload.get("delta") or {}
        if delta.get("type") == "text_delta" and isinstance(delta.get("text"), str):
            emit({"type": "delta", "text": delta["text"]})
        elif delta.get("type") in ("input_json_delta", "thinking_delta"):
            return
    elif kind == "assistant":
        message = event.get("message") or {}
        for block in message.get("content") or []:
            if block.get("type") == "tool_use":
                emit({"type": "activity", "tool": str(block.get("name") or "Инструмент")[:80]})
    elif kind == "system" and event.get("subtype") == "api_retry":
        emit({"type": "status", "text": "Claude повторяет запрос после временной ошибки сети."})
    elif kind == "result":
        emit({
            "type": "result",
            "sessionId": event.get("session_id") or session_id,
            "costUsd": event.get("total_cost_usd"),
            "durationMs": event.get("duration_ms"),
            "usage": event.get("usage"),
            "stopReason": event.get("stop_reason"),
        })


def run_turn(message):
    global current_process, current_turn, session_started, stop_requested
    prompt = message.get("text")
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 32000:
        emit({"type": "error", "message": "Введите текст до 32 000 символов."})
        return
    model = message.get("model") if message.get("model") in ("sonnet", "opus", "haiku", "fable") else "sonnet"
    permission_mode = message.get("permissionMode") if message.get("permissionMode") in ("auto", "plan", "acceptEdits") else "auto"
    args = [
        "claude", "-p", "--output-format", "stream-json", "--verbose",
        "--include-partial-messages", "--permission-mode", permission_mode,
        "--permission-prompts", "none", "--model", model,
    ]
    if session_started:
        args.extend(["--resume", session_id])
    else:
        args.extend(["--session-id", session_id])

    emit({"type": "turn-start"})
    errors = []
    try:
        process = subprocess.Popen(
            args,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            cwd=workdir,
            env=base_env,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
    except FileNotFoundError:
        emit({"type": "error", "message": "Claude Code не найден. Установите его на сервере и добавьте команду claude в PATH."})
        return
    except Exception as error:
        emit({"type": "error", "message": f"Не удалось запустить Claude Code: {error}"})
        return

    with state_lock:
        current_process = process
        current_turn = str(message.get("turnId") or "")
        stop_requested = False

    try:
        process.stdin.write(prompt)
        process.stdin.close()
    except (BrokenPipeError, OSError):
        pass

    def read_stdout():
        for line in process.stdout:
            raw = line.strip()
            if not raw:
                continue
            try:
                route_event(json.loads(raw))
            except json.JSONDecodeError:
                emit({"type": "notice", "text": raw[:1000]})

    def read_stderr():
        for line in process.stderr:
            if line.strip():
                errors.append(line.rstrip())
                del errors[:-40]

    out_thread = threading.Thread(target=read_stdout, daemon=True)
    err_thread = threading.Thread(target=read_stderr, daemon=True)
    out_thread.start()
    err_thread.start()
    code = process.wait()
    out_thread.join(timeout=2)
    err_thread.join(timeout=2)
    with state_lock:
        was_stopped = stop_requested
        stop_requested = False
        if current_process is process:
            current_process = None
            current_turn = None
    if code == 0 or was_stopped:
        emit({"type": "done", "exitCode": code, "stopped": was_stopped, "sessionId": session_id})
    else:
        detail = "\n".join(errors)[-2400:] or f"Claude Code завершился с кодом {code}."
        emit({"type": "error", "message": detail, "exitCode": code})


try:
    os.chdir(workdir)
except Exception as error:
    emit({"type": "error", "message": f"Папка проекта не найдена: {error}"})
    sys.exit(72)

emit({"type": "ready", "root": workdir})

for raw in sys.stdin:
    try:
        message = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        continue
    kind = message.get("type")
    if kind == "configure":
        configure_proxy(message.get("claudeProxy") or {})
    elif kind == "prompt":
        with state_lock:
            running = current_process is not None
        if running:
            emit({"type": "error", "message": "Дождитесь завершения текущего ответа."})
            continue
        session_id = str(message.get("sessionId") or "")
        if not session_id or len(session_id) > 64:
            emit({"type": "error", "message": "Не удалось определить идентификатор переписки."})
            continue
        if message.get("resume"):
            session_started = True
        else:
            session_started = False
        threading.Thread(target=run_turn, args=(message,), daemon=True).start()
    elif kind == "stop":
        with state_lock:
            process = current_process
        if process and process.poll() is None:
            try:
                stop_requested = True
                process.send_signal(signal.SIGINT)
            except OSError:
                pass
