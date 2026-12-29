import base64
import hashlib
import json
import os
import re
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path


ROOT = Path(os.path.expanduser(sys.argv[1])).resolve(strict=True)
MAX_FILE_BYTES = 1_048_576
IGNORED_DIRECTORIES = {".git", "node_modules", ".next", "dist", "build", "coverage", "vendor", ".turbo", ".venv", "venv", "target", "Pods", "DerivedData"}
OUTPUT_LOCK = threading.Lock()
COMMANDS = {}
COMMANDS_LOCK = threading.Lock()


def inside_root(path):
    return path == ROOT or ROOT in path.parents


def sensitive_path(value):
    for part in Path(str(value).replace("\\", "/")).parts:
        lowered = part.lower()
        if lowered == ".env" or (lowered.startswith(".env.") and lowered not in {".env.example", ".env.sample", ".env.template"}):
            return True
        if any(word in lowered for word in ("privatekey", "private_key", "credential", "secret")):
            return True
        if lowered.endswith((".pem", ".p12", ".pfx", ".key")) or lowered in {".ssh", ".aws", ".npmrc", ".pypirc", ".netrc", "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"}:
            return True
    return False


def resolve_relative(value):
    value = value or "."
    candidate = Path(str(value).replace("\\", "/"))
    if candidate.is_absolute() or ".." in candidate.parts:
        raise ValueError("The path must stay inside this project.")
    resolved = (ROOT / candidate).resolve(strict=True)
    if not inside_root(resolved):
        raise ValueError("The path must stay inside this project.")
    return resolved


def resolve_safe_relative(value):
    if sensitive_path(value):
        raise ValueError("Nimbus protects environment files and private credentials from project tools.")
    resolved = resolve_relative(value)
    if sensitive_path(resolved.relative_to(ROOT).as_posix()):
        raise ValueError("Nimbus protects environment files and private credentials from project tools.")
    return resolved


def reply(request_id, action, **fields):
    with OUTPUT_LOCK:
        print(json.dumps({"id": request_id, "action": action, **fields}, ensure_ascii=False), flush=True)


def resolve_write_target(value, create_parents=False):
    relative = Path(str(value).replace("\\", "/"))
    if relative.is_absolute() or ".." in relative.parts or not relative.name:
        raise ValueError("Enter a file path inside this project.")
    parent = ROOT
    for part in relative.parts[:-1]:
        candidate = parent / part
        if candidate.exists() or candidate.is_symlink():
            parent = candidate.resolve(strict=True)
            if not inside_root(parent) or not parent.is_dir() or sensitive_path(parent.relative_to(ROOT).as_posix()):
                raise ValueError("The destination must stay inside this project.")
        elif create_parents:
            candidate.mkdir()
            parent = candidate.resolve(strict=True)
            if not inside_root(parent) or sensitive_path(parent.relative_to(ROOT).as_posix()):
                raise ValueError("The destination must stay inside this project.")
        else:
            raise ValueError("The parent folder is not available.")
    destination = parent / relative.name
    if destination.exists() or destination.is_symlink():
        resolved = destination.resolve(strict=True)
        if not inside_root(resolved) or resolved.is_dir():
            raise ValueError("The destination must be a file inside this project.")
    elif not inside_root(destination.resolve(strict=False)):
        raise ValueError("The destination must stay inside this project.")
    canonical_destination = destination.resolve(strict=False)
    if sensitive_path(canonical_destination.relative_to(ROOT).as_posix()):
        raise ValueError("Nimbus protects environment files and private credentials from edits.")
    return destination


def resolve_nofollow_target(value, create_parents=False, allow_missing=False):
    relative = Path(str(value).replace("\\", "/"))
    if relative.is_absolute() or ".." in relative.parts or not relative.parts or not relative.name:
        raise ValueError("Enter a file path inside this project.")
    current = ROOT
    for index, part in enumerate(relative.parts[:-1]):
        candidate = current / part
        if candidate.is_symlink():
            raise ValueError("Symbolic links are not allowed for reviewed file changes.")
        if candidate.exists():
            if not candidate.is_dir():
                raise ValueError("The parent path must be a regular folder.")
        elif create_parents:
            candidate.mkdir()
        elif allow_missing:
            return ROOT.joinpath(*relative.parts)
        else:
            raise FileNotFoundError("The parent folder is not available.")
        current = candidate
    destination = current / relative.name
    if destination.is_symlink():
        raise ValueError("Symbolic links are not allowed for reviewed file changes.")
    if destination.exists() and not destination.is_file():
        raise ValueError("The destination must be a regular file.")
    if not inside_root(destination.resolve(strict=False)) or sensitive_path(destination.relative_to(ROOT).as_posix()):
        raise ValueError("The destination must stay inside the project and exclude credentials.")
    return destination


def verify_reviewed_preimage(file_path, expected_exists, expected_hash=None, expected_mode=None):
    if not expected_exists:
        if file_path.exists() or file_path.is_symlink():
            raise ValueError("Conflict: the file appeared after the reviewed snapshot.")
        return None
    if not isinstance(expected_hash, str) or not re.fullmatch(r"[a-f0-9]{64}", expected_hash):
        raise ValueError("Invalid reviewed file checksum.")
    if not isinstance(expected_mode, int) or isinstance(expected_mode, bool) or expected_mode < 0 or expected_mode > 0o777:
        raise ValueError("Invalid reviewed file permissions.")
    try:
        descriptor = os.open(file_path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except OSError as error:
        raise ValueError("Conflict: the reviewed file is missing or is no longer a regular file.") from error
    try:
        before = os.fstat(descriptor)
        if not stat.S_ISREG(before.st_mode) or before.st_size > MAX_FILE_BYTES:
            raise ValueError("Conflict: the reviewed file is not a regular file or exceeds the size limit.")
        chunks = []
        total = 0
        while total <= MAX_FILE_BYTES:
            chunk = os.read(descriptor, min(65536, MAX_FILE_BYTES + 1 - total))
            if not chunk:
                break
            chunks.append(chunk)
            total += len(chunk)
        after = os.fstat(descriptor)
        if total > MAX_FILE_BYTES or (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns, before.st_ctime_ns) != (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns):
            raise ValueError("Conflict: the reviewed file changed while it was checked.")
        current_path = file_path.lstat()
        if not stat.S_ISREG(current_path.st_mode) or (current_path.st_dev, current_path.st_ino) != (before.st_dev, before.st_ino):
            raise ValueError("Conflict: the reviewed path was replaced while it was checked.")
        if hashlib.sha256(b"".join(chunks)).hexdigest() != expected_hash or stat.S_IMODE(before.st_mode) != expected_mode:
            raise ValueError("Conflict: the file changed after the reviewed snapshot.")
        return before.st_dev, before.st_ino
    finally:
        os.close(descriptor)


def verify_reviewed_path_identity(file_path, expected_identity):
    if expected_identity is None:
        if file_path.exists() or file_path.is_symlink():
            raise ValueError("Conflict: the file appeared after the reviewed snapshot.")
        return
    current_path = file_path.lstat()
    if not stat.S_ISREG(current_path.st_mode) or (current_path.st_dev, current_path.st_ino) != expected_identity:
        raise ValueError("Conflict: the reviewed path was replaced before commit.")


def ensure_directory(value):
    relative = Path(str(value).replace("\\", "/"))
    if relative.is_absolute() or ".." in relative.parts or not relative.parts:
        raise ValueError("Enter a folder path inside this project.")
    current = ROOT
    for part in relative.parts:
        candidate = current / part
        if candidate.exists() or candidate.is_symlink():
            current = candidate.resolve(strict=True)
            if not inside_root(current) or not current.is_dir() or sensitive_path(current.relative_to(ROOT).as_posix()):
                raise ValueError("The folder must stay inside this project.")
        else:
            candidate.mkdir()
            current = candidate.resolve(strict=True)
            if not inside_root(current) or sensitive_path(current.relative_to(ROOT).as_posix()):
                raise ValueError("The folder must stay inside this project.")
    return current


def glob_matches(value, pattern):
    parts = re.split(r"(\*\*/|\*\*|\*|\?)", pattern)
    expression = "".join(
        "(?:.*/)?" if part == "**/" else ".*" if part == "**" else "[^/]*" if part == "*" else "[^/]" if part == "?" else re.escape(part)
        for part in parts
    )
    return re.fullmatch(expression, value, flags=re.IGNORECASE) is not None


def remote_command(request_id, command):
    if not isinstance(command, str) or not command.strip() or len(command) > 4000 or "\x00" in command:
        raise ValueError("Command must be between 1 and 4,000 characters.")
    process = subprocess.Popen(command, shell=True, cwd=str(ROOT), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
    with COMMANDS_LOCK:
        COMMANDS[request_id] = process

    def finish():
        captured = {"stdout": bytearray(), "stderr": bytearray()}

        def drain(stream, key, limit):
            for chunk in iter(lambda: stream.read(4096), b""):
                captured[key].extend(chunk)
                if len(captured[key]) > limit:
                    del captured[key][:-limit]

        stdout_thread = threading.Thread(target=drain, args=(process.stdout, "stdout", 20000), daemon=True)
        stderr_thread = threading.Thread(target=drain, args=(process.stderr, "stderr", 8000), daemon=True)
        stdout_thread.start()
        stderr_thread.start()
        timed_out = False
        try:
            try:
                process.wait(timeout=300)
            except subprocess.TimeoutExpired:
                timed_out = True
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                    process.wait(timeout=2)
                except Exception:
                    try:
                        os.killpg(process.pid, signal.SIGKILL)
                    except Exception:
                        pass
                process.wait()
        except Exception as error:
            reply(request_id, "error", message=str(error))
        finally:
            stdout_thread.join(timeout=2)
            stderr_thread.join(timeout=2)
            stdout = captured["stdout"].decode("utf-8", errors="replace")
            stderr = captured["stderr"].decode("utf-8", errors="replace")
            if timed_out:
                stderr = (stderr + "\nNimbus stopped the command after the 5-minute limit.")[-8000:]
            if process.returncode is not None:
                reply(request_id, "command", exitCode=process.returncode, stdout=stdout, stderr=stderr)
            with COMMANDS_LOCK:
                COMMANDS.pop(request_id, None)

    threading.Thread(target=finish, daemon=True).start()


def handle(message):
    request_id = message.get("id")
    action = message.get("action")
    relative = message.get("path", "")
    try:
        if action == "cancel":
            with COMMANDS_LOCK:
                process = COMMANDS.get(request_id)
            if process and process.poll() is None:
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                except Exception:
                    try:
                        process.terminate()
                    except Exception:
                        pass
            return
        if action == "exists":
            if sensitive_path(relative):
                raise ValueError("Nimbus protects environment files and private credentials from project tools.")
            target = resolve_nofollow_target(relative, allow_missing=True)
            reply(request_id, action, path=relative, exists=target.is_file())
            return
        if action == "list":
            folder = resolve_safe_relative(relative)
            if not folder.is_dir():
                raise ValueError("This path is not a directory.")
            entries = []
            for item in folder.iterdir():
                child_relative = (Path(relative) / item.name).as_posix() if relative else item.name
                if item.name.startswith(".") or item.name in IGNORED_DIRECTORIES or sensitive_path(child_relative):
                    continue
                try:
                    resolved = item.resolve(strict=True)
                    if not inside_root(resolved) or sensitive_path(resolved.relative_to(ROOT).as_posix()):
                        continue
                    info = item.stat()
                    entries.append({
                        "name": item.name,
                        "path": child_relative,
                        "directory": resolved.is_dir(),
                        "size": info.st_size,
                        "modified": int(info.st_mtime),
                    })
                except (OSError, RuntimeError):
                    continue
            entries.sort(key=lambda item: (not item["directory"], item["name"].casefold()))
            reply(request_id, action, path=relative or "", entries=entries[:2000], truncated=len(entries) > 2000)
        elif action == "read":
            file_path = resolve_nofollow_target(relative)
            if not file_path.is_file():
                raise ValueError("This path is not a file.")
            if file_path.stat().st_size > MAX_FILE_BYTES:
                raise ValueError("Files larger than 1 MB cannot be opened in the editor.")
            raw = file_path.read_bytes()
            try:
                text = raw.decode("utf-8")
                if "\x00" in text:
                    raise UnicodeDecodeError("utf-8", raw, 0, 1, "binary content")
                reply(request_id, action, path=relative, text=text, binary=False, size=len(raw), mode=stat.S_IMODE(file_path.stat().st_mode))
            except UnicodeDecodeError:
                reply(request_id, action, path=relative, text=None, binary=True, size=len(raw))
        elif action == "write":
            if sensitive_path(relative):
                raise ValueError("Nimbus protects environment files and private credentials from edits.")
            file_path = resolve_nofollow_target(relative, create_parents=True)
            expected_exists = message.get("expectedExists")
            if expected_exists is not None and not isinstance(expected_exists, bool):
                raise ValueError("Invalid expected file state.")
            exists_now = file_path.exists()
            if expected_exists is False and exists_now:
                raise ValueError("Conflict: the file appeared after the reviewed snapshot.")
            if expected_exists is True and not exists_now:
                raise ValueError("Conflict: the file was removed after the reviewed snapshot.")
            if message.get("createOnly") and exists_now:
                raise ValueError("A file with this name already exists.")
            raw = base64.b64decode(message.get("content", ""), validate=True)
            if len(raw) > MAX_FILE_BYTES:
                raise ValueError("Files larger than 1 MB cannot be saved in the editor.")
            expected_identity = None
            if expected_exists is True:
                expected_identity = verify_reviewed_preimage(file_path, True, message.get("expectedSha256"), message.get("expectedMode"))
            mode = message.get("mode", stat.S_IMODE(file_path.stat().st_mode) if exists_now else 0o644)
            if not isinstance(mode, int) or isinstance(mode, bool) or mode < 0 or mode > 0o777:
                raise ValueError("Invalid file permissions.")
            temporary_path = None
            try:
                with tempfile.NamedTemporaryFile(dir=file_path.parent, prefix=".nimbus-", delete=False) as temporary:
                    temporary.write(raw)
                    temporary_path = Path(temporary.name)
                os.chmod(temporary_path, mode)
                if expected_exists is not None:
                    latest_identity = verify_reviewed_preimage(file_path, expected_exists, message.get("expectedSha256"), message.get("expectedMode"))
                    if expected_identity is not None and latest_identity != expected_identity:
                        raise ValueError("Conflict: the reviewed path was replaced after the snapshot.")
                    verify_reviewed_path_identity(file_path, latest_identity)
                os.replace(temporary_path, file_path)
                temporary_path = None
            finally:
                if temporary_path and temporary_path.exists():
                    temporary_path.unlink()
            reply(request_id, action, path=relative, size=len(raw), modified=int(time.time()))
        elif action == "delete":
            if sensitive_path(relative):
                raise ValueError("Nimbus protects environment files and private credentials from edits.")
            file_path = resolve_nofollow_target(relative)
            if not file_path.is_file():
                raise ValueError("The file to delete does not exist.")
            expected_exists = message.get("expectedExists")
            if expected_exists is not None:
                if expected_exists is not True:
                    raise ValueError("Invalid reviewed delete precondition.")
                expected_identity = verify_reviewed_preimage(file_path, True, message.get("expectedSha256"), message.get("expectedMode"))
                verify_reviewed_path_identity(file_path, expected_identity)
            file_path.unlink()
            reply(request_id, action, path=relative)
        elif action == "edit":
            file_path = resolve_safe_relative(relative)
            if not file_path.is_file() or file_path.stat().st_size > MAX_FILE_BYTES:
                raise ValueError("The file is missing, not a regular file, or larger than 1 MB.")
            original = file_path.read_text(encoding="utf-8")
            old_text = message.get("oldText")
            new_text = message.get("newText")
            if not isinstance(old_text, str) or not old_text or len(old_text) > 200000 or not isinstance(new_text, str) or len(new_text) > 500000:
                raise ValueError("Provide an old and new text block within the allowed size.")
            if original.count(old_text) != 1:
                raise ValueError("The exact old block must match exactly once. Read the file again and retry.")
            updated = original.replace(old_text, new_text, 1)
            if len(updated.encode("utf-8")) > MAX_FILE_BYTES:
                raise ValueError("The updated file would exceed 1 MB.")
            temporary_path = None
            try:
                with tempfile.NamedTemporaryFile(dir=file_path.parent, prefix=".nimbus-", mode="w", encoding="utf-8", delete=False) as temporary:
                    temporary.write(updated)
                    temporary_path = Path(temporary.name)
                os.chmod(temporary_path, stat.S_IMODE(file_path.stat().st_mode))
                os.replace(temporary_path, file_path)
            finally:
                if temporary_path and temporary_path.exists():
                    temporary_path.unlink()
            reply(request_id, action, path=relative, size=len(updated.encode("utf-8")))
        elif action == "find":
            start = resolve_safe_relative(message.get("folder", ""))
            if not start.is_dir():
                raise ValueError("This path is not a directory.")
            pattern = str(message.get("pattern", "")).replace("\\", "/")
            if not pattern or len(pattern) > 300 or pattern.startswith("/") or ".." in Path(pattern).parts:
                raise ValueError("Enter a file pattern inside this project.")
            matches = []
            visited = 0
            for current, directories, files in os.walk(start, followlinks=False):
                directories[:] = [name for name in directories if not name.startswith(".") and name not in IGNORED_DIRECTORIES and not sensitive_path(name)]
                for name in files:
                    visited += 1
                    if visited > 5000 or len(matches) >= 300:
                        break
                    full = Path(current) / name
                    rel = full.relative_to(start).as_posix()
                    if name.startswith(".") or sensitive_path(rel):
                        continue
                    try:
                        resolved = full.resolve(strict=True)
                        if not inside_root(resolved) or sensitive_path(resolved.relative_to(ROOT).as_posix()):
                            continue
                    except (OSError, RuntimeError, ValueError):
                        continue
                    if glob_matches(rel, pattern):
                        prefix = Path(message.get("folder", "")).as_posix()
                        matches.append(f"{prefix}/{rel}" if prefix not in ("", ".") else rel)
                if visited > 5000 or len(matches) >= 300:
                    break
            reply(request_id, action, matches=matches, truncated=visited > 5000 or len(matches) >= 300)
        elif action == "search":
            start = resolve_safe_relative(message.get("folder", ""))
            if not start.is_dir():
                raise ValueError("This path is not a directory.")
            query = message.get("query")
            if not isinstance(query, str) or not query or len(query) > 1000:
                raise ValueError("Search text must be between 1 and 1,000 characters.")
            results = []
            inspected = 0
            for current, directories, files in os.walk(start, followlinks=False):
                directories[:] = [name for name in directories if not name.startswith(".") and name not in IGNORED_DIRECTORIES and not sensitive_path(name)]
                for name in files:
                    if len(results) >= 150 or inspected >= 500:
                        break
                    full = Path(current) / name
                    rel = full.relative_to(start).as_posix()
                    if name.startswith(".") or sensitive_path(rel):
                        continue
                    inspected += 1
                    try:
                        resolved = full.resolve(strict=True)
                        if not inside_root(resolved) or sensitive_path(resolved.relative_to(ROOT).as_posix()):
                            continue
                        if resolved.stat().st_size > 256_000:
                            continue
                        for line_number, line in enumerate(resolved.read_text(encoding="utf-8").splitlines(), 1):
                            if query in line:
                                results.append(f"{rel}:{line_number}: {line.strip()[:240]}")
                                if len(results) >= 150:
                                    break
                    except (OSError, UnicodeError):
                        continue
                if len(results) >= 150 or inspected >= 500:
                    break
            reply(request_id, action, results=results, truncated=inspected >= 500 or len(results) >= 150)
        elif action == "instructions":
            found = []
            for name in ("AGENTS.md", "CLAUDE.md", "CONTRIBUTING.md"):
                try:
                    target = resolve_safe_relative(name)
                    if target.is_file() and target.stat().st_size <= 30000:
                        found.append(f"--- {name} ---\n{target.read_text(encoding='utf-8')[:16000]}")
                except FileNotFoundError:
                    continue
            reply(request_id, action, text="\n\n".join(found) or "No root project instruction files found.")
        elif action == "git":
            kind = message.get("kind")
            args = ["git", "-c", "core.quotepath=false", "status", "--short", "--branch"]
            if kind == "diff":
                if sensitive_path(relative):
                    raise ValueError("Choose a non-sensitive project file.")
                target = resolve_safe_relative(relative)
                if target == ROOT or not target.is_file():
                    raise ValueError("Choose one file inside the project.")
                args = ["git", "--no-pager", "diff", "--no-ext-diff", "--unified=3", "--", str(target.relative_to(ROOT))]
            result = subprocess.run(args, cwd=str(ROOT), capture_output=True, text=True, timeout=30, check=False)
            output = result.stdout.strip() if result.returncode == 0 else f"Git returned {result.returncode}: {(result.stderr or result.stdout).strip()}"
            reply(request_id, action, output=output or ("No diff for this file." if kind == "diff" else "Git working tree is clean."))
        elif action == "command":
            remote_command(request_id, message.get("command"))
        elif action == "mkdir":
            destination = ensure_directory(relative)
            reply(request_id, action, path=relative)
        else:
            raise ValueError("Unsupported file operation.")
    except Exception as error:
        reply(request_id, "error", message=str(error))


print(json.dumps({"action": "ready", "root": str(ROOT)}, ensure_ascii=False), flush=True)
for line in sys.stdin:
    try:
        handle(json.loads(line))
    except Exception as error:
        reply(None, "error", message=str(error))
