import os
import shlex
import subprocess
from pathlib import Path

ROOT = None


def setup(workspace: Path):
    global ROOT
    ROOT = workspace.resolve()
    ROOT.mkdir(parents=True, exist_ok=True)


def run(args, context):
    if not context.get("approved"):
        raise PermissionError("shell.run 需要审批")
    if ROOT is None:
        raise RuntimeError("工作区未初始化")
    command = str(args.get("command", "")).strip()
    if not command:
        raise ValueError("command 不能为空")
    timeout = int(args.get("timeout_secs", 30))
    timeout = max(1, min(timeout, 120))
    argv = shlex.split(command, posix=bool(os.name != "nt"))
    if os.name == "nt":
        # Windows 的 posix=False 会保留外层引号，直接传给 CreateProcess 会找不到文件。
        argv = [
            token[1:-1].replace('""', '"')
            if len(token) >= 2 and token.startswith('"') and token.endswith('"')
            else token
            for token in argv
        ]
    if not argv:
        raise ValueError("命令无法解析")
    env = {
        "PATH": os.environ.get("PATH", ""),
        "SYSTEMROOT": os.environ.get("SYSTEMROOT", ""),
        "TEMP": os.environ.get("TEMP", ""),
        "TMP": os.environ.get("TMP", ""),
        "PYTHONIOENCODING": "utf-8",
        "XM_WORKSPACE": str(ROOT),
    }
    completed = subprocess.run(
        argv,
        cwd=str(ROOT),
        env=env,
        capture_output=True,
        timeout=timeout,
        shell=False,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    limit = 256 * 1024
    stdout = (completed.stdout or "")[:limit]
    stderr = (completed.stderr or "")[:limit]
    return {
        "argv": argv,
        "returncode": completed.returncode,
        "stdout": stdout,
        "stderr": stderr,
        "truncated": len(completed.stdout or "") > limit or len(completed.stderr or "") > limit,
    }


TOOLS = {"shell.run": run}
