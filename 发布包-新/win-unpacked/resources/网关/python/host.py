#!/usr/bin/env python3
"""小M 网关 Python 插件宿主。

协议：stdin/stdout 上的逐行 JSON-RPC 2.0。
职责仅限插件发现、声明校验、工具注册与执行；路由、鉴权、审批、SSE
和数据面全部在 Rust 内核中完成。
"""
import argparse
import importlib.util
import json
import os
import re
import sys
import time
import traceback
from pathlib import Path

ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")
TOOL_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$")
RISKS = {"low", "medium", "high"}


class PluginError(Exception):
    def __init__(self, code: int, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def validate_manifest(path: Path, root: Path) -> dict:
    try:
        manifest = json.loads(path.read_text(encoding="utf-8-sig"))
    except Exception as exc:
        raise PluginError(-32001, f"插件清单无法解析: {path}: {exc}")
    if not isinstance(manifest, dict):
        raise PluginError(-32001, f"插件清单必须是对象: {path}")
    plugin_id = str(manifest.get("id", ""))
    if not ID_RE.match(plugin_id):
        raise PluginError(-32002, f"插件 id 非法: {plugin_id!r}")
    entry = str(manifest.get("entry", ""))
    if not entry or ".." in entry or "/" in entry.replace("\\", "/"):
        raise PluginError(-32003, f"插件入口必须是单文件: {entry!r}")
    entry_path = (root / entry).resolve()
    if root.resolve() not in entry_path.parents and entry_path != root.resolve():
        raise PluginError(-32003, "插件入口路径越界")
    if not entry_path.is_file():
        raise PluginError(-32004, f"插件入口不存在: {entry}")
    tools = manifest.get("tools", [])
    if not isinstance(tools, list) or not tools:
        raise PluginError(-32005, f"插件 {plugin_id} 未声明 tools")
    seen = set()
    for tool in tools:
        name = str(tool.get("name", ""))
        if not TOOL_RE.match(name):
            raise PluginError(-32006, f"工具名非法: {name!r}")
        if name in seen:
            raise PluginError(-32007, f"工具重复声明: {name}")
        seen.add(name)
        risk = tool.get("risk", "low")
        if risk not in RISKS:
            raise PluginError(-32008, f"工具风险级别非法: {name} -> {risk}")
        schema = tool.get("input_schema")
        if not isinstance(schema, dict) or schema.get("type") != "object":
            raise PluginError(-32009, f"工具 {name} 的 input_schema 必须是 object")
    permissions = manifest.get("permissions", [])
    if not isinstance(permissions, list):
        raise PluginError(-32010, "permissions 必须是数组")
    manifest["_root"] = str(root.resolve())
    manifest["_entry_path"] = str(entry_path)
    return manifest


def import_plugin(manifest: dict, generation: int, workspace: Path):
    plugin_id = manifest["id"]
    module_name = f"xm_plugin_{plugin_id.replace('-', '_')}_{generation}"
    spec = importlib.util.spec_from_file_location(module_name, manifest["_entry_path"])
    if spec is None or spec.loader is None:
        raise PluginError(-32011, f"无法加载插件模块: {plugin_id}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    try:
        spec.loader.exec_module(module)
        if hasattr(module, "setup"):
            module.setup(workspace)
        registry = getattr(module, "TOOLS", None)
        if not isinstance(registry, dict):
            raise PluginError(-32012, f"插件 {plugin_id} 必须导出 TOOLS 字典")
        declared = {tool["name"] for tool in manifest["tools"]}
        missing = declared - set(registry)
        extra = set(registry) - declared
        if missing:
            raise PluginError(-32013, f"插件 {plugin_id} 缺少工具实现: {sorted(missing)}")
        if extra:
            raise PluginError(-32014, f"插件 {plugin_id} 注册了未声明工具: {sorted(extra)}")
    except Exception:
        sys.modules.pop(module_name, None)
        raise
    result = []
    for tool in manifest["tools"]:
        result.append({
            "name": tool["name"],
            "description": tool.get("description", ""),
            "risk": tool.get("risk", "low"),
            "input_schema": tool.get("input_schema", {"type": "object"}),
            "plugin_id": plugin_id,
            "plugin_name": manifest.get("name", plugin_id),
            "permissions": manifest.get("permissions", []),
        })
    return result, module


class Host:
    def __init__(self, directories: list[Path], workspace: Path):
        self.directories = directories
        self.workspace = workspace.resolve()
        self.workspace.mkdir(parents=True, exist_ok=True)
        self.plugins = {}
        self.modules = {}
        self.tools = {}
        self.errors = []
        self.generation = 0
        self.reload()

    def discover(self):
        self.generation += 1
        # 只保留本次加载的模块，避免旧 generation 留在 sys.modules 里被误调用。
        for name in [n for n in sys.modules if n.startswith("xm_plugin_")]:
            sys.modules.pop(name, None)
        self.modules = {}
        plugins = {}
        errors = []
        for directory in self.directories:
            if not directory.is_dir():
                continue
            for manifest_path in sorted(directory.glob("*/plugin.json")):
                root = manifest_path.parent
                try:
                    manifest = validate_manifest(manifest_path, root)
                except PluginError as exc:
                    errors.append({"path": str(manifest_path), "error": exc.message})
                    continue
                plugin_id = manifest["id"]
                if plugin_id in plugins:
                    # 先扫描的目录优先级更高，同 ID 直接覆盖低优先级版本。
                    continue
                plugins[plugin_id] = manifest
        self.plugins = plugins
        self.tools = {}
        loaded_errors = []
        for plugin_id, manifest in plugins.items():
            try:
                tools, module = import_plugin(manifest, self.generation, self.workspace)
                self.modules[plugin_id] = module
                for tool in tools:
                    if tool["name"] in self.tools:
                        errors.append({
                            "path": manifest["_root"],
                            "error": f"工具冲突: {tool['name']} 已被 {self.tools[tool['name']]['plugin_id']} 注册",
                        })
                        continue
                    self.tools[tool["name"]] = tool
            except Exception as exc:
                self.modules.pop(plugin_id, None)
                loaded_errors.append({
                    "path": manifest.get("_root", plugin_id),
                    "error": f"{type(exc).__name__}: {exc}",
                    "trace": traceback.format_exc(limit=3),
                })
                self.plugins.pop(plugin_id, None)
        self.errors = errors + loaded_errors

    def snapshot(self):
        """只返回当前已加载状态，不重新扫描或重新 import 插件。"""
        return {
            "plugins": [
                {
                    "id": p["id"],
                    "name": p.get("name", p["id"]),
                    "version": p.get("version", ""),
                    "description": p.get("description", ""),
                    "root": p["_root"],
                    "permissions": p.get("permissions", []),
                    "tools": [t["name"] for t in p["tools"]],
                }
                for p in self.plugins.values()
            ],
            "tools": list(self.tools.values()),
            "errors": self.errors,
            "workspace": str(self.workspace),
            "generation": self.generation,
        }

    def reload(self):
        self.discover()
        return self.snapshot()

    def call(self, tool_name: str, arguments: dict, context: dict):
        tool = self.tools.get(tool_name)
        if not tool:
            raise PluginError(-32020, f"未知工具: {tool_name}")
        if not isinstance(arguments, dict):
            raise PluginError(-32021, "arguments 必须是对象")
        plugin = self.plugins[tool["plugin_id"]]
        module = self.modules.get(tool["plugin_id"])
        if module is None:
            raise PluginError(-32022, f"插件模块未加载: {tool['plugin_id']}")
        fn = getattr(module, "TOOLS", {}).get(tool_name)
        if fn is None:
            raise PluginError(-32023, f"工具实现丢失: {tool_name}")
        required = tool.get("input_schema", {}).get("required", [])
        for key in required:
            if key not in arguments:
                raise PluginError(-32024, f"缺少参数: {key}")
        started = time.time()
        try:
            result = fn(arguments, context or {})
        except Exception as exc:
            raise PluginError(-32025, f"{type(exc).__name__}: {exc}")
        return {
            "tool": tool_name,
            "plugin": tool["plugin_id"],
            "result": result,
            "duration_ms": int((time.time() - started) * 1000),
            "approved": bool((context or {}).get("approved")),
        }


def response(payload):
    sys.stdout.write(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dirs", required=True, help="分号分隔的插件目录，优先级从高到低")
    parser.add_argument("--workspace", required=True)
    args = parser.parse_args()
    directories = [Path(p).resolve() for p in args.dirs.split(";") if p.strip()]
    host = Host(directories, Path(args.workspace))
    response({"jsonrpc": "2.0", "method": "ready", "params": {"pid": os.getpid(), "tools": len(host.tools)}})
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        request_id = None
        try:
            request = json.loads(line)
            request_id = request.get("id")
            method = request.get("method")
            params = request.get("params") or {}
            if method == "ping":
                result = {"ok": True, "pid": os.getpid(), "tools": len(host.tools), "generation": host.generation}
            elif method == "plugins/list":
                result = host.snapshot()
            elif method == "plugins/reload":
                result = host.reload()
            elif method == "tools/call":
                result = host.call(params.get("tool", ""), params.get("arguments", {}), params.get("context", {}))
            elif method == "shutdown":
                response({"jsonrpc": "2.0", "id": request_id, "result": {"ok": True}})
                break
            else:
                raise PluginError(-32601, f"未知方法: {method}")
            response({"jsonrpc": "2.0", "id": request_id, "result": result})
        except PluginError as exc:
            response({"jsonrpc": "2.0", "id": request_id, "error": {"code": exc.code, "message": exc.message}})
        except Exception as exc:
            response({
                "jsonrpc": "2.0",
                "id": request_id,
                "error": {"code": -32603, "message": f"{type(exc).__name__}: {exc}"},
            })


if __name__ == "__main__":
    main()
