mod config;
mod db;
mod plugins;
mod providers;
mod routing;
mod server;
mod signals;

use anyhow::{Context, Result};
use std::net::SocketAddr;
use std::path::PathBuf;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;

struct Options {
    config: Option<String>,
    data: Option<String>,
    workspace: Option<String>,
    port: Option<u16>,
}

fn parse_args() -> Options {
    let mut options = Options {
        config: None,
        data: None,
        workspace: None,
        port: None,
    };
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--config" | "-c" => options.config = args.next(),
            "--data" | "-d" => options.data = args.next(),
            "--workspace" | "-w" => options.workspace = args.next(),
            "--port" | "-p" => options.port = args.next().and_then(|p| p.parse().ok()),
            "--help" | "-h" => {
                println!("小M网关\n  --config <path>  配置文件\n  --data <path>    数据目录\n  --workspace <path> 插件工作区\n  --port <port>    监听端口");
                std::process::exit(0);
            }
            _ => {}
        }
    }
    options
}

fn gateway_root() -> PathBuf {
    let exe = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("."));
    let mut candidate = exe
        .parent()
        .unwrap_or(std::path::Path::new("."))
        .to_path_buf();
    for _ in 0..4 {
        if candidate.join("python").join("host.py").exists() {
            return candidate;
        }
        if let Some(parent) = candidate.parent() {
            candidate = parent.to_path_buf();
        } else {
            break;
        }
    }
    exe.parent()
        .unwrap_or(std::path::Path::new("."))
        .to_path_buf()
}

#[tokio::main]
async fn main() -> Result<()> {
    let options = parse_args();
    let root = gateway_root();
    let data_dir = options
        .data
        .map(PathBuf::from)
        .or_else(|| std::env::var("XM_GATEWAY_DATA").ok().map(PathBuf::from))
        .unwrap_or_else(|| root.join("数据"));
    std::fs::create_dir_all(&data_dir)?;
    let log_dir = data_dir.join("日志");
    std::fs::create_dir_all(&log_dir)?;
    let file_appender = tracing_appender::rolling::daily(&log_dir, "gateway.log");
    let (non_blocking, log_guard) = tracing_appender::non_blocking(file_appender);
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "xiaom_gateway=info,plugins=info".into()),
        )
        .with(
            tracing_subscriber::fmt::layer()
                .with_writer(non_blocking)
                .with_ansi(false),
        )
        .init();

    let config_path = config::resolve_config_path(options.config.as_deref());
    let mut cfg = config::load_or_create(&config_path)?;
    if let Some(port) = options.port {
        cfg.server.port = port;
    }
    config::save(&config_path, &cfg)?;

    let db = db::Db::open(&data_dir.join("gateway.db"))?;
    let backup_dir = if cfg.backup.directory.trim().is_empty() {
        data_dir.join("备份")
    } else {
        PathBuf::from(&cfg.backup.directory)
    };
    if cfg.backup.enabled {
        if let Ok(path) = db.backup(&backup_dir) {
            tracing::info!("启动备份完成: {}", path.display());
            db::Db::prune_backups(&backup_dir, cfg.backup.keep);
        }
    }

    let plugin_root = root.clone();
    let mut plugin_dirs = Vec::new();
    for directory in &cfg.plugins.directories {
        let path = PathBuf::from(directory);
        plugin_dirs.push(if path.is_absolute() {
            path
        } else {
            plugin_root.join(path)
        });
    }
    if plugin_dirs.is_empty() {
        plugin_dirs.push(plugin_root.join("python").join("plugins"));
    }
    let workspace = options
        .workspace
        .map(PathBuf::from)
        .or_else(|| std::env::var("XM_WORKSPACE").ok().map(PathBuf::from))
        .or_else(|| {
            if cfg.sandbox.workspace.trim().is_empty() {
                None
            } else {
                Some(PathBuf::from(&cfg.sandbox.workspace))
            }
        })
        .unwrap_or_else(|| data_dir.join("工作区"));
    std::fs::create_dir_all(&workspace)?;
    let python = plugins::find_python(&root);
    let host_script = plugins::find_host_script(&root);
    let plugin_manager = plugins::PluginManager::new(
        cfg.plugins.enabled,
        python,
        host_script,
        plugin_dirs,
        workspace,
    );

    let state = server::AppState::new(cfg, config_path, data_dir.clone(), db, plugin_manager)
        .context("初始化网关状态失败")?;
    state.start_background_tasks();

    let mut cfg = state.config();
    if cfg.server.local_only && !config::is_loopback_host(&cfg.server.host) {
        tracing::warn!(
            "local_only=true，拒绝监听非本机地址 {}，已回退到 127.0.0.1",
            cfg.server.host
        );
        cfg.server.host = "127.0.0.1".to_string();
    }
    let host = cfg.server.host.clone();
    let requested_port = cfg.server.port;
    let mut listener = None;
    for port in std::iter::once(requested_port)
        .chain(
            (requested_port.saturating_add(1)..=requested_port.saturating_add(20))
                .filter(|p| *p >= 1024),
        )
        .chain(std::iter::once(0))
    {
        let address: SocketAddr = format!("{}:{}", host, port).parse()?;
        match tokio::net::TcpListener::bind(address).await {
            Ok(bound) => {
                listener = Some(bound);
                break;
            }
            Err(err) if err.kind() == std::io::ErrorKind::AddrInUse && port != 0 => {
                tracing::warn!("端口 {} 被占用，尝试下一个端口", port);
            }
            Err(err) => return Err(err).with_context(|| format!("监听 {} 失败", address)),
        }
    }
    let listener = listener.context("没有可用端口，无法启动网关")?;
    let address = listener.local_addr()?;
    if address.port() != requested_port || address.ip().to_string() != host {
        cfg.server.port = address.port();
        state.replace_config(cfg.clone())?;
        tracing::info!(
            "网关实际监听 {}（请求端口 {} 被占用或地址已回退）",
            address,
            requested_port
        );
    }

    tracing::info!("小M网关已启动: http://{}", address);
    server::write_runtime_file(&state, &address).await;

    let app = server::router(state.clone());
    let shutdown = async move {
        let _ = tokio::signal::ctrl_c().await;
        tracing::info!("收到退出信号");
    };
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown)
        .await?;
    state.plugins.shutdown().await;
    drop(log_guard);
    Ok(())
}
