import os
from pathlib import Path

ROOT = None


def setup(workspace: Path):
    global ROOT
    ROOT = workspace.resolve()


def _inside(relative: str) -> Path:
    if ROOT is None:
        raise RuntimeError("工作区未初始化")
    raw = (relative or ".").strip()
    candidate = Path(raw)
    if not candidate.is_absolute():
        candidate = ROOT / candidate
    resolved = candidate.resolve()
    if resolved != ROOT and ROOT not in resolved.parents:
        raise PermissionError("路径越界，只允许访问小M工作区")
    return resolved


def read(args, context):
    path = _inside(args.get("path", ""))
    if not path.is_file():
        raise FileNotFoundError(str(path))
    if path.stat().st_size > 8 * 1024 * 1024:
        raise ValueError("文件超过 8MB，请使用分段读取")
    return {"path": str(path), "content": path.read_text(encoding="utf-8")}


def write(args, context):
    if not context.get("approved"):
        raise PermissionError("filesystem.write 需要审批")
    path = _inside(args.get("path", ""))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(args.get("content", ""), encoding="utf-8")
    return {"path": str(path), "bytes": path.stat().st_size}


def list_dir(args, context):
    path = _inside(args.get("path", "."))
    if not path.is_dir():
        raise NotADirectoryError(str(path))
    items = []
    for entry in sorted(path.iterdir(), key=lambda p: p.name.lower())[:200]:
        items.append({
            "name": entry.name,
            "type": "dir" if entry.is_dir() else "file",
            "size": entry.stat().st_size if entry.is_file() else 0,
        })
    return {"path": str(path), "items": items}


TOOLS = {
    "filesystem.read": read,
    "filesystem.write": write,
    "filesystem.list": list_dir,
}
