import base64
import json
import os
import stat
import sys
import tempfile
import time
from pathlib import Path


ROOT = Path(os.path.expanduser(sys.argv[1])).resolve(strict=True)
MAX_FILE_BYTES = 1_048_576


def inside_root(path):
    return path == ROOT or ROOT in path.parents


def resolve_relative(value):
    value = value or "."
    candidate = Path(value)
    if candidate.is_absolute() or ".." in candidate.parts:
        raise ValueError("The path must stay inside this project.")
    resolved = (ROOT / candidate).resolve(strict=True)
    if not inside_root(resolved):
        raise ValueError("The path must stay inside this project.")
    return resolved


def reply(request_id, action, **fields):
    print(json.dumps({"id": request_id, "action": action, **fields}, ensure_ascii=False), flush=True)


def handle(message):
    request_id = message.get("id")
    action = message.get("action")
    relative = message.get("path", "")
    try:
        if action == "list":
            folder = resolve_relative(relative)
            if not folder.is_dir():
                raise ValueError("This path is not a directory.")
            entries = []
            for item in folder.iterdir():
                try:
                    resolved = item.resolve(strict=True)
                    if not inside_root(resolved):
                        continue
                    info = item.stat()
                    entries.append({
                        "name": item.name,
                        "path": (Path(relative) / item.name).as_posix() if relative else item.name,
                        "directory": resolved.is_dir(),
                        "size": info.st_size,
                        "modified": int(info.st_mtime),
                    })
                except (OSError, RuntimeError):
                    continue
            entries.sort(key=lambda item: (not item["directory"], item["name"].casefold()))
            reply(request_id, action, path=relative or "", entries=entries[:2000], truncated=len(entries) > 2000)
        elif action == "read":
            file_path = resolve_relative(relative)
            if not file_path.is_file():
                raise ValueError("This path is not a file.")
            if file_path.stat().st_size > MAX_FILE_BYTES:
                raise ValueError("Files larger than 1 MB cannot be opened in the editor.")
            raw = file_path.read_bytes()
            try:
                text = raw.decode("utf-8")
                if "\x00" in text:
                    raise UnicodeDecodeError("utf-8", raw, 0, 1, "binary content")
                reply(request_id, action, path=relative, text=text, binary=False, size=len(raw))
            except UnicodeDecodeError:
                reply(request_id, action, path=relative, text=None, binary=True, size=len(raw))
        elif action == "write":
            relative_file = Path(relative)
            if relative_file.is_absolute() or ".." in relative_file.parts or not relative_file.name:
                raise ValueError("Enter a file path inside this project.")
            parent = resolve_relative(relative_file.parent.as_posix())
            file_path = parent / relative_file.name
            if not inside_root(file_path.resolve(strict=False)) or file_path.is_dir():
                raise ValueError("The parent folder is not available.")
            if message.get("createOnly") and file_path.exists():
                raise ValueError("A file with this name already exists.")
            raw = base64.b64decode(message.get("content", ""), validate=True)
            if len(raw) > MAX_FILE_BYTES:
                raise ValueError("Files larger than 1 MB cannot be saved in the editor.")
            mode = stat.S_IMODE(file_path.stat().st_mode) if file_path.exists() else 0o644
            with tempfile.NamedTemporaryFile(dir=parent, prefix=".nimbus-", delete=False) as temporary:
                temporary.write(raw)
                temporary_path = Path(temporary.name)
            os.chmod(temporary_path, mode)
            os.replace(temporary_path, file_path)
            reply(request_id, action, path=relative, size=len(raw), modified=int(time.time()))
        elif action == "mkdir":
            folder = Path(relative)
            if folder.is_absolute() or ".." in folder.parts or not folder.name:
                raise ValueError("Enter a folder name inside this project.")
            parent = resolve_relative(folder.parent.as_posix())
            destination = parent / folder.name
            if not inside_root(destination.resolve(strict=False)):
                raise ValueError("The path must stay inside this project.")
            destination.mkdir()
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
