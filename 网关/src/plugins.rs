use anyhow::{anyhow, Context, Result};
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;
use tokio::time::{timeout, Duration};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ToolInfo {
    pub name: String,
    pub description: String,
    pub risk: String,
    pub input_schema: Value,
    pub plugin_id: String,
    pub plugin_name: String,
    pub permissions: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PluginInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub root: String,
    pub permissions: Vec<String>,
    pub tools: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PluginSnapshot {
    pub plugins: Vec<PluginInfo>,
    pub tools: Vec<ToolInfo>,
    pub errors: Vec<Value>,
    pub workspace: String,
    pub generation: u64,
}

struct HostProcess {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    next_id: u64,
    generation: u64,
}

pub struct PluginManager {
    enabled: bool,
    python: PathBuf,
    script: PathBuf,
    directories: Vec<PathBuf>,
    workspace: PathBuf,
    host: Mutex<Option<HostProcess>>,
    tools: RwLock<Vec<ToolInfo>>,
    last_error: RwLock<String>,
}

impl PluginManager {
    pub fn new(
        enabled: bool,
        python: PathBuf,
        script: PathBuf,
        directories: Vec<PathBuf>,
        workspace: PathBuf,
    ) -> Self {
        Self {
            enabled,
            python,
            script,
            directories,
            workspace,
            host: Mutex::new(None),
            tools: RwLock::new(Vec::new()),
            last_error: RwLock::new(String::new()),
        }
    }

    pub fn enabled(&self) -> bool {
        self.enabled
    }

    pub fn tools(&self) -> Vec<ToolInfo> {
        self.tools.read().clone()
    }

    pub fn tool(&self, name: &str) -> Option<ToolInfo> {
        self.tools.read().iter().find(|t| t.name == name).cloned()
    }

    pub fn last_error(&self) -> String {
        self.last_error.read().clone()
    }

    pub fn workspace(&self) -> &Path {
        &self.workspace
    }

    pub async fn ensure_started(&self) -> Result<()> {
        if !self.enabled {
            return Err(anyhow!("Python 插件层未启用"));
        }
        let mut guard = self.host.lock().await;
        if let Some(process) = guard.as_mut() {
            match process.child.try_wait() {
                Ok(None) => return Ok(()),
                Ok(Some(_)) | Err(_) => {
                    guard.take();
                }
            }
        }
        if !self.python.exists() {
            return Err(anyhow!("Python 解释器不存在: {}", self.python.display()));
        }
        if !self.script.exists() {
            return Err(anyhow!("插件宿主脚本不存在: {}", self.script.display()));
        }
        let dirs = self
            .directories
            .iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join(";");
        let mut command = Command::new(&self.python);
        command
            .arg(&self.script)
            .arg("--dirs")
            .arg(&dirs)
            .arg("--workspace")
            .arg(&self.workspace)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("PYTHONIOENCODING", "utf-8")
            .env("XM_WORKSPACE", &self.workspace);
        #[cfg(windows)]
        {
            command.creation_flags(0x08000000);
        }
        let mut child = command.spawn().with_context(|| {
            format!(
                "启动 Python 插件宿主失败: {} {}",
                self.python.display(),
                self.script.display()
            )
        })?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| anyhow!("插件宿主 stdin 不可用"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| anyhow!("插件宿主 stdout 不可用"))?;
        let stderr = child.stderr.take();
        if let Some(stderr) = stderr {
            tokio::spawn(async move {
                let mut reader = BufReader::new(stderr);
                let mut line = String::new();
                while reader.read_line(&mut line).await.unwrap_or(0) > 0 {
                    tracing::warn!(target: "plugins", "{}", line.trim_end());
                    line.clear();
                }
            });
        }
        let process = HostProcess {
            child,
            stdin,
            stdout: BufReader::new(stdout),
            next_id: 1,
            generation: 0,
        };
        *guard = Some(process);
        drop(guard);
        let ready = self.request_locked("ping", json!({})).await;
        match ready {
            Ok(value) => {
                let generation = value
                    .get("generation")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                let mut guard = self.host.lock().await;
                if let Some(process) = guard.as_mut() {
                    process.generation = generation;
                }
                drop(guard);
                *self.last_error.write() = String::new();
                let snapshot_value = self.request_locked("plugins/reload", json!({})).await?;
                let snapshot: PluginSnapshot = serde_json::from_value(snapshot_value)?;
                *self.tools.write() = snapshot.tools.clone();
                Ok(())
            }
            Err(err) => {
                *self.last_error.write() = err.to_string();
                let mut guard = self.host.lock().await;
                if let Some(mut process) = guard.take() {
                    let _ = process.child.kill().await;
                }
                Err(err)
            }
        }
    }

    async fn request_locked(&self, method: &str, params: Value) -> Result<Value> {
        let mut guard = self.host.lock().await;
        let process = guard.as_mut().ok_or_else(|| anyhow!("插件宿主未启动"))?;
        let id = process.next_id;
        process.next_id += 1;
        let request = json!({"jsonrpc":"2.0","id":id,"method":method,"params":params});
        let line = serde_json::to_string(&request)?;
        process.stdin.write_all(line.as_bytes()).await?;
        process.stdin.write_all(b"\n").await?;
        process.stdin.flush().await?;
        loop {
            let mut response_line = String::new();
            let read = timeout(
                Duration::from_secs(60),
                process.stdout.read_line(&mut response_line),
            )
            .await;
            let bytes = match read {
                Ok(Ok(bytes)) => bytes,
                Ok(Err(err)) => return Err(anyhow!("读取插件宿主响应失败: {err}")),
                Err(_) => return Err(anyhow!("插件宿主响应超时")),
            };
            if bytes == 0 {
                return Err(anyhow!("插件宿主已退出"));
            }
            let response: Value = serde_json::from_str(response_line.trim())
                .with_context(|| format!("插件宿主返回非 JSON: {}", response_line.trim()))?;
            if response.get("method").and_then(|v| v.as_str()) == Some("ready") {
                continue;
            }
            if response.get("id").and_then(|v| v.as_u64()) != Some(id) {
                continue;
            }
            if let Some(error) = response.get("error") {
                return Err(anyhow!(
                    "{}",
                    error
                        .get("message")
                        .and_then(|v| v.as_str())
                        .unwrap_or("插件调用失败")
                ));
            }
            return Ok(response.get("result").cloned().unwrap_or(Value::Null));
        }
    }

    pub async fn request(&self, method: &str, params: Value) -> Result<Value> {
        if !self.enabled {
            return Err(anyhow!("Python 插件层未启用"));
        }
        self.ensure_started().await?;
        match self.request_locked(method, params).await {
            Ok(value) => Ok(value),
            Err(err) => {
                // 宿主可能已崩溃或管道已断开；清掉坏进程，下一次请求会自动重启。
                self.stop_host().await;
                Err(err)
            }
        }
    }

    async fn stop_host(&self) {
        let mut guard = self.host.lock().await;
        if let Some(mut process) = guard.take() {
            let _ = process.child.kill().await;
        }
    }

    pub async fn refresh(&self) -> Result<PluginSnapshot> {
        let value = self.request("plugins/reload", json!({})).await?;
        let snapshot: PluginSnapshot = serde_json::from_value(value)?;
        *self.tools.write() = snapshot.tools.clone();
        Ok(snapshot)
    }

    pub async fn call_tool(
        &self,
        tool_name: &str,
        arguments: Value,
        approved: bool,
        request_id: &str,
    ) -> Result<Value> {
        let info = self
            .tool(tool_name)
            .ok_or_else(|| anyhow!("未知工具: {tool_name}"))?;
        if info.risk == "high" && !approved {
            return Err(anyhow!("APPROVAL_REQUIRED:{}", info.name));
        }
        self.request(
            "tools/call",
            json!({
                "tool": tool_name,
                "arguments": arguments,
                "context": {
                    "approved": approved,
                    "request_id": request_id,
                    "workspace": self.workspace.to_string_lossy()
                }
            }),
        )
        .await
    }

    pub async fn shutdown(&self) {
        let mut guard = self.host.lock().await;
        if let Some(mut process) = guard.take() {
            let _ = process.child.kill().await;
        }
    }
}

pub fn find_python(root: &Path) -> PathBuf {
    if let Ok(path) = std::env::var("XM_PYTHON") {
        if !path.trim().is_empty() {
            return PathBuf::from(path);
        }
    }
    let bundled = root.join("python").join("python.exe");
    if bundled.exists() {
        return bundled;
    }
    let bundled_unix = root.join("python").join("bin").join("python3");
    if bundled_unix.exists() {
        return bundled_unix;
    }
    PathBuf::from("python")
}

pub fn find_host_script(root: &Path) -> PathBuf {
    if let Ok(path) = std::env::var("XM_PLUGIN_HOST") {
        if !path.trim().is_empty() {
            return PathBuf::from(path);
        }
    }
    let packaged = root.join("python").join("host.py");
    if packaged.exists() {
        return packaged;
    }
    let dev = root.join("网关").join("python").join("host.py");
    if dev.exists() {
        return dev;
    }
    packaged
}
