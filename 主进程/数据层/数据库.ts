import fs from 'node:fs'
import path from 'node:path'
import { app, safeStorage } from 'electron'
import { 数据根目录, 数据子目录 } from './数据根'
import { 分类库列表, 分类库文件 } from './分类库'

/** better-sqlite3 的连接类型 */
export type 数据库连接 = import('better-sqlite3').Database

let 单例: 数据库连接 | null = null
/** 备份恢复期间置位：此时任何代码再打开数据库都会被拒绝，避免恢复过程中被重新连上 */
let 维护中 = ''

export function 进入维护模式(原因: string): void {
  维护中 = 原因 || '维护中'
}

export function 退出维护模式(): void {
  维护中 = ''
}

/** 统一数据根目录：安装目录\设置（可在设置页更换） */
export function 数据目录(): string {
  return 数据根目录()
}

/** 默认工作目录：我的文档/小M工作区 */
export function 默认工作目录(): string {
  const dir = path.join(app.getPath('documents'), '小M工作区')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** 主数据库文件路径：数据根目录/数据/小M.db */
export function 数据库路径(): string {
  return path.join(数据子目录('数据'), '小M.db')
}

export interface 数据库文件项 {
  名称: string
  路径: string
  别名: string
  主: boolean
}

/** 主库 + 四个分类库；备份、诊断、目录切换都按这个清单处理 */
export function 数据库文件列表(): 数据库文件项[] {
  return [
    { 名称: '小M.db', 路径: 数据库路径(), 别名: 'main', 主: true },
    ...分类库列表.map((项) => ({
      名称: 项.文件,
      路径: 分类库文件(项),
      别名: 项.别名,
      主: false
    }))
  ]
}

function 加载驱动(): typeof import('better-sqlite3') {
  try {
    // 延迟 require：原生模块加载失败时给出可操作的提示，而不是让整个应用崩在黑屏里
    const 驱动 = require('better-sqlite3') as typeof import('better-sqlite3')
    return 驱动
  } catch (错误) {
    const 原因 = 错误 instanceof Error ? 错误.message : String(错误)
    throw new Error(
      '无法加载 better-sqlite3 原生模块。请在项目目录执行 “npm run rebuild”，' +
        '或安装 Visual Studio Build Tools 后重试。原始错误：' +
        原因
    )
  }
}

function 转义路径(路径: string): string {
  return 路径.replace(/'/g, "''")
}

function 表存在(连接: 数据库连接, schema: string, 表: string): boolean {
  return Boolean(
    连接.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name = ?`).get(表)
  )
}

function 列名(连接: 数据库连接, schema: string, 表: string): string[] {
  try {
    const 行 = 连接.prepare('SELECT name FROM pragma_table_info(?, ?)').all(表, schema) as Array<{ name: string }>
    return 行.map((项) => 项.name)
  } catch {
    return []
  }
}

function 补列(
  连接: 数据库连接,
  schema: string,
  表: string,
  列: string,
  定义: string
): void {
  if (!表存在(连接, schema, 表)) return
  if (列名(连接, schema, 表).includes(列)) return
  连接.exec(`ALTER TABLE ${schema}."${表}" ADD COLUMN ${列} ${定义}`)
}

/**
 * 按目标列显式复制，避免旧表后续 ADD COLUMN 的列顺序和新表不一致。
 * 用 INSERT OR REPLACE：迁移可以重入，中途被打断后下次启动只是把同一批主键再写一遍，
 * 不会因为「先清空目标表」这个动作把已经迁移好的数据抹掉。
 */
function 复制表(连接: 数据库连接, 源: string, 目标: string, 表: string, 列: string[]): void {
  if (!表存在(连接, 源, 表)) return
  const 源列 = 列名(连接, 源, 表)
  const 缺列 = 列.filter((项) => !源列.includes(项))
  if (缺列.length > 0) throw new Error(`${源}.${表} 缺少列：${缺列.join(', ')}`)
  const 列清单 = 列.map((项) => `"${项}"`).join(', ')
  连接.exec(
    `INSERT OR REPLACE INTO ${目标}."${表}" (${列清单}) SELECT ${列清单} FROM ${源}."${表}"`
  )
}

/** 删掉目标库上的全文索引触发器，避免复制过程中往旧索引里写重复 rowid 而中途失败 */
function 删索引触发器(连接: 数据库连接, schema: string, 触发器: string[]): void {
  for (const 名称 of 触发器) {
    连接.exec(`DROP TRIGGER IF EXISTS ${schema}."${名称}"`)
  }
}

/** 迁移核对：源表每一行的主键都必须在目标表里存在；返回缺失行数（0 才算成功） */
function 核对已复制(连接: 数据库连接, 源: string, 目标: string, 表: string, 键: string): number {
  if (!表存在(连接, 源, 表) || !表存在(连接, 目标, 表)) return 0
  const 结果 = 连接
    .prepare(
      `SELECT COUNT(*) AS n FROM ${源}."${表}" s
       WHERE NOT EXISTS (SELECT 1 FROM ${目标}."${表}" t WHERE t."${键}" = s."${键}")`
    )
    .get() as { n: number } | undefined
  return Number(结果?.n) || 0
}

function 删表(连接: 数据库连接, schema: string, 表: string): void {
  连接.exec(`DROP TABLE IF EXISTS ${schema}."${表}"`)
}

/** 主库只保留不属于对话/记忆/设置/密钥的业务表 */
function 建主表(连接: 数据库连接): void {
  连接.exec(`
    CREATE TABLE IF NOT EXISTS 技能安装表 (
      file TEXT PRIMARY KEY,
      installed INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 0,
      program TEXT NOT NULL DEFAULT '',
      installed_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS 本地工具安装表 (
      tool_id TEXT PRIMARY KEY,
      installed INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 0,
      program TEXT NOT NULL DEFAULT '',
      installed_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS 进化日志表 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at INTEGER NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      applied INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS 技能统计表 (
      file TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL,
      use_count INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      fail_count INTEGER NOT NULL DEFAULT 0,
      last_feedback TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS 技能版本表 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      file TEXT NOT NULL,
      name TEXT NOT NULL,
      content TEXT NOT NULL,
      总分 INTEGER NOT NULL DEFAULT 0,
      完整 INTEGER NOT NULL DEFAULT 0,
      避坑 INTEGER NOT NULL DEFAULT 0,
      简洁 INTEGER NOT NULL DEFAULT 0,
      保留 INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '手动',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 技能版本文件索引 ON 技能版本表(file, created_at);

    CREATE TABLE IF NOT EXISTS 技能进化基线表 (
      file TEXT PRIMARY KEY,
      基线成功 INTEGER NOT NULL DEFAULT 0,
      基线失败 INTEGER NOT NULL DEFAULT 0,
      进化时间 INTEGER NOT NULL,
      观察成功 INTEGER NOT NULL DEFAULT 0,
      观察失败 INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS 失败归因表 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      标签 TEXT NOT NULL,
      摘要 TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 失败归因标签索引 ON 失败归因表(标签, created_at);

    CREATE TABLE IF NOT EXISTS 任务运行表 (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL DEFAULT '',
      goal TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '运行中',
      plan_json TEXT NOT NULL DEFAULT '[]',
      summary TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      started_at INTEGER NOT NULL,
      ended_at INTEGER NOT NULL DEFAULT 0,
      steps_count INTEGER NOT NULL DEFAULT 0,
      failed_steps INTEGER NOT NULL DEFAULT 0,
      artifacts_count INTEGER NOT NULL DEFAULT 0,
      run_owner TEXT NOT NULL DEFAULT '',
      heartbeat_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS 任务运行时间索引 ON 任务运行表(started_at);
    CREATE INDEX IF NOT EXISTS 任务运行状态索引 ON 任务运行表(status, started_at);

    CREATE TABLE IF NOT EXISTS 任务步骤表 (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      tool TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '运行中',
      input_summary TEXT NOT NULL DEFAULT '',
      result_summary TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      attempt INTEGER NOT NULL DEFAULT 1,
      started_at INTEGER NOT NULL,
      ended_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS 任务步骤运行索引 ON 任务步骤表(run_id, seq);

    CREATE TABLE IF NOT EXISTS 任务产物表 (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      step_id TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT '文件',
      path TEXT NOT NULL,
      size INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 任务产物运行索引 ON 任务产物表(run_id, created_at);

    CREATE TABLE IF NOT EXISTS 智能体事件表 (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS 智能体事件运行序号索引 ON 智能体事件表(run_id, seq);
    CREATE INDEX IF NOT EXISTS 智能体事件时间索引 ON 智能体事件表(run_id, created_at);

    CREATE TABLE IF NOT EXISTS 智能体权限表 (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      step_id TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target TEXT NOT NULL DEFAULT '',
      scope TEXT NOT NULL DEFAULT 'once',
      decision TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      sandbox_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 智能体权限运行索引 ON 智能体权限表(run_id, created_at);

    CREATE TABLE IF NOT EXISTS 智能体检查点表 (
      run_id TEXT PRIMARY KEY,
      seq INTEGER NOT NULL,
      state_json TEXT NOT NULL DEFAULT '{}',
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS 炼神任务表 (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      prompt TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '',
      difficulty TEXT NOT NULL DEFAULT '入门',
      direction TEXT NOT NULL DEFAULT '',
      minutes INTEGER NOT NULL DEFAULT 10,
      status TEXT NOT NULL DEFAULT '待发布',
      scheduled_at INTEGER NOT NULL,
      published_at INTEGER NOT NULL DEFAULT 0,
      claimed_at INTEGER NOT NULL DEFAULT 0,
      conversation_id TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 炼神任务状态索引 ON 炼神任务表(status, scheduled_at);
    CREATE INDEX IF NOT EXISTS 炼神任务发布索引 ON 炼神任务表(published_at);

    CREATE TABLE IF NOT EXISTS 工具评测表 (
      id TEXT PRIMARY KEY,
      case_name TEXT NOT NULL,
      prompt TEXT NOT NULL,
      expected TEXT NOT NULL DEFAULT '',
      actual TEXT NOT NULL DEFAULT '',
      ok INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      error TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 工具评测时间索引 ON 工具评测表(created_at);


    CREATE TABLE IF NOT EXISTS 模型用量表 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at INTEGER NOT NULL,
      day TEXT NOT NULL,
      conversation_id TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT '',
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      retry_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT '成功',
      estimated INTEGER NOT NULL DEFAULT 1,
      error TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS 模型用量时间索引 ON 模型用量表(created_at);
    CREATE INDEX IF NOT EXISTS 模型用量日期索引 ON 模型用量表(day);
    CREATE INDEX IF NOT EXISTS 模型用量模型索引 ON 模型用量表(model);

    CREATE TABLE IF NOT EXISTS 模型配置表 (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT '',
      base_url TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      model_path TEXT NOT NULL DEFAULT '',
      models_path TEXT NOT NULL DEFAULT '',
      model_headers TEXT NOT NULL DEFAULT '',
      source_kind TEXT NOT NULL DEFAULT '云端',
      runner TEXT NOT NULL DEFAULT '',
      local_dir TEXT NOT NULL DEFAULT '',
      local_file TEXT NOT NULL DEFAULT '',
      purpose TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      daily_token_cap INTEGER NOT NULL DEFAULT 2000000,
      daily_request_cap INTEGER NOT NULL DEFAULT 0,
      tool_calling INTEGER NOT NULL DEFAULT 1,
      image_input INTEGER NOT NULL DEFAULT 0,
      reasoning_mode INTEGER NOT NULL DEFAULT 0,
      custom_protocol INTEGER NOT NULL DEFAULT 0,
      context_input INTEGER NOT NULL DEFAULT 0,
      context_output INTEGER NOT NULL DEFAULT 0,
      provider_preset TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_used_at INTEGER NOT NULL DEFAULT 0,
      last_test_at INTEGER NOT NULL DEFAULT 0,
      last_test_ok INTEGER,
      last_test_message TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS 供应商表 (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      base_url TEXT NOT NULL UNIQUE,
      model_path TEXT NOT NULL DEFAULT '',
      models_path TEXT NOT NULL DEFAULT '',
      model_headers TEXT NOT NULL DEFAULT '',
      provider_preset TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS 供应商凭据表 (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      is_current INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 供应商凭据索引 ON 供应商凭据表(provider_id, is_current);

    CREATE TABLE IF NOT EXISTS 网关用量表 (
      key_id TEXT NOT NULL,
      day TEXT NOT NULL,
      tokens INTEGER NOT NULL DEFAULT 0,
      requests INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0,
      last_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (key_id, day)
    );
    CREATE INDEX IF NOT EXISTS 网关用量日期索引 ON 网关用量表(day);

    CREATE TABLE IF NOT EXISTS 提醒表 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      due_at INTEGER NOT NULL,
      done INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      notified INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS 提醒到期索引 ON 提醒表(done, due_at);

    CREATE TABLE IF NOT EXISTS 知识库表 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT '',
      collection TEXT NOT NULL DEFAULT '默认',
      chunk_index INTEGER NOT NULL DEFAULT 0,
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 知识库标题索引 ON 知识库表(title);

    CREATE TABLE IF NOT EXISTS 知识集合表 (
      name TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL
    );
    INSERT OR IGNORE INTO 知识集合表 (name, created_at) VALUES ('默认', CAST(strftime('%s','now') AS INTEGER) * 1000);

    CREATE TABLE IF NOT EXISTS 知识概念表 (
      chunk_id INTEGER NOT NULL,
      concept TEXT NOT NULL,
      weight REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (chunk_id, concept)
    );
    CREATE INDEX IF NOT EXISTS 知识概念倒排索引 ON 知识概念表(concept);

    CREATE TABLE IF NOT EXISTS 定时任务表 (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL DEFAULT '',
      repeat_rule TEXT NOT NULL DEFAULT '每天',
      time_text TEXT NOT NULL DEFAULT '09:00',
      weekday INTEGER NOT NULL DEFAULT 1,
      month_day INTEGER NOT NULL DEFAULT 1,
      once_at INTEGER NOT NULL DEFAULT 0,
      capability TEXT NOT NULL DEFAULT '只读',
      enabled INTEGER NOT NULL DEFAULT 1,
      next_run INTEGER NOT NULL DEFAULT 0,
      last_run INTEGER NOT NULL DEFAULT 0,
      last_status TEXT NOT NULL DEFAULT '未运行',
      last_result TEXT NOT NULL DEFAULT '',
      conversation_id TEXT NOT NULL DEFAULT '',
      run_count INTEGER NOT NULL DEFAULT 0,
      fail_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      run_owner TEXT NOT NULL DEFAULT '',
      run_heartbeat INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS 定时任务下次运行索引 ON 定时任务表(enabled, next_run);

    CREATE TABLE IF NOT EXISTS 定时运行记录表 (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      run_at INTEGER NOT NULL,
      status TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT '自动',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL DEFAULT '',
      conversation_id TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS 定时运行记录任务索引 ON 定时运行记录表(task_id, run_at DESC);

    CREATE TABLE IF NOT EXISTS 炼神情报表 (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '',
      score INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT '新',
      fetched_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 炼神情报时间索引 ON 炼神情报表(fetched_at);
    CREATE UNIQUE INDEX IF NOT EXISTS 炼神情报链接唯一 ON 炼神情报表(url);

    CREATE TABLE IF NOT EXISTS 炼神采集合计表 (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );
  `)

  建知识库索引(连接)
  try {
    连接.exec("ALTER TABLE main.炼神任务表 ADD COLUMN intelligence_id TEXT NOT NULL DEFAULT ''")
  } catch {
    // 旧库已有该列时忽略
  }
}

function 建对话表(连接: 数据库连接): void {
  连接.exec(`
    CREATE TABLE IF NOT EXISTS duihua.会话表 (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      tags TEXT NOT NULL DEFAULT '',
      permission TEXT NOT NULL DEFAULT '标准',
      project_id TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS duihua.项目表 (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '',
      folder TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS duihua.消息表 (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      reasoning TEXT,
      tool_calls TEXT,
      tool_call_id TEXT,
      tool_name TEXT,
      attachments TEXT NOT NULL DEFAULT '[]',
      sources TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS duihua.消息会话索引 ON 消息表(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS duihua.消息时间索引 ON 消息表(created_at);
  `)
}

function 建记忆表(连接: 数据库连接): void {
  连接.exec(`
    CREATE TABLE IF NOT EXISTS jiyi.记忆表 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      content TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '事实',
      tags TEXT NOT NULL DEFAULT '',
      importance INTEGER NOT NULL DEFAULT 3,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      use_count INTEGER NOT NULL DEFAULT 0
    );
  `)
}

function 建设置表(连接: 数据库连接): void {
  连接.exec(`
    CREATE TABLE IF NOT EXISTS shezhi.设置表 (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shezhi.运行元数据表 (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
}

function 建密钥表(连接: 数据库连接): void {
  连接.exec(`
    CREATE TABLE IF NOT EXISTS miyao.密钥表 (
      键 TEXT PRIMARY KEY,
      密文 TEXT NOT NULL DEFAULT '',
      明文 TEXT NOT NULL DEFAULT '',
      更新时间 INTEGER NOT NULL
    );
  `)
}

function 建分类表(连接: 数据库连接): void {
  建对话表(连接)
  建记忆表(连接)
  建设置表(连接)
  建密钥表(连接)
}

/** 旧库补列：必须在迁移前对主库执行，之后主库里的旧表会被删除 */
function 升级旧列(连接: 数据库连接): void {
  补列(连接, 'main', '会话表', 'archived', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '会话表', 'tags', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '会话表', 'permission', "TEXT NOT NULL DEFAULT '标准'")
  补列(连接, 'main', '会话表', 'project_id', "TEXT NOT NULL DEFAULT ''")

  补列(连接, 'main', '项目表', 'folder', "TEXT NOT NULL DEFAULT ''")

  补列(连接, 'main', '消息表', 'attachments', "TEXT NOT NULL DEFAULT '[]'")
  补列(连接, 'main', '消息表', 'sources', "TEXT NOT NULL DEFAULT '[]'")

  补列(连接, 'main', '记忆表', 'use_count', 'INTEGER NOT NULL DEFAULT 0')

  补列(连接, 'main', '智能体权限表', 'sandbox_json', "TEXT NOT NULL DEFAULT '{}'")

  补列(连接, 'main', '任务运行表', 'run_owner', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '任务运行表', 'heartbeat_at', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '定时任务表', 'run_owner', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '定时任务表', 'run_heartbeat', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '知识库表', 'collection', "TEXT NOT NULL DEFAULT '默认'")
  连接.exec('CREATE INDEX IF NOT EXISTS main."知识库集合索引" ON "知识库表"(collection)')
  连接.exec(`INSERT OR IGNORE INTO main."知识集合表" (name, created_at) VALUES ('默认', ${Date.now()})`)

  补列(连接, 'main', '模型配置表', 'source_kind', "TEXT NOT NULL DEFAULT '云端'")
  补列(连接, 'main', '模型配置表', 'runner', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '模型配置表', 'local_dir', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '模型配置表', 'local_file', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '模型配置表', 'tool_calling', 'INTEGER NOT NULL DEFAULT 1')
  补列(连接, 'main', '模型配置表', 'image_input', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '模型配置表', 'reasoning_mode', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '模型配置表', 'custom_protocol', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '模型配置表', 'context_input', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '模型配置表', 'context_output', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '模型配置表', 'provider_preset', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '模型配置表', 'provider_id', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '模型配置表', 'credential_id', "TEXT NOT NULL DEFAULT ''")

  补列(连接, 'main', '技能统计表', 'success_count', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '技能统计表', 'fail_count', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '技能统计表', 'last_feedback', "TEXT NOT NULL DEFAULT ''")
}

/**
 * 清理已废弃的模型字段。
 * 「参与聚合」旧功能已从界面、API、路由里移除，但老库里还留着 aggregate 列；
 * 留着会让备份/结构检查继续看到“模型还有一个聚合开关”。SQLite 3.35+ 支持直接删列。
 */
function 清理废弃列(连接: 数据库连接): void {
  if (!表存在(连接, 'main', '模型配置表')) return
  if (!列名(连接, 'main', '模型配置表').includes('aggregate')) return
  try {
    连接.exec('ALTER TABLE main."模型配置表" DROP COLUMN aggregate')
  } catch {
    // 极旧 SQLite 不支持 DROP COLUMN 时保留列，不影响运行逻辑；下次升级会自动再试
  }
}

/** 消息索引依赖的触发器：表已存在但上次建表中途退出时，这里能补齐 */
function 确保消息触发器(连接: 数据库连接, schema: string): void {
  连接.exec(`
    CREATE TRIGGER IF NOT EXISTS ${schema}.消息检索_插入 AFTER INSERT ON 消息表 BEGIN
      INSERT INTO 消息检索(rowid, content) VALUES (new.rowid, new.content);
    END;

    CREATE TRIGGER IF NOT EXISTS ${schema}.消息检索_删除 AFTER DELETE ON 消息表 BEGIN
      DELETE FROM 消息检索 WHERE rowid = old.rowid;
    END;

    CREATE TRIGGER IF NOT EXISTS ${schema}.消息检索_更新 AFTER UPDATE OF content ON 消息表 BEGIN
      DELETE FROM 消息检索 WHERE rowid = old.rowid;
      INSERT INTO 消息检索(rowid, content) VALUES (new.rowid, new.content);
    END;
  `)
}

/** 只补缺失 rowid，不整表重建；失败写日志，不再静默吞掉 */
function 回填消息索引(连接: 数据库连接, schema: string): void {
  try {
    连接.exec(
      `INSERT INTO ${schema}.消息检索(rowid, content)
       SELECT rowid, content FROM ${schema}.消息表
       WHERE rowid NOT IN (SELECT rowid FROM ${schema}.消息检索)`
    )
  } catch (错误) {
    console.warn(`[FTS] 消息索引回填失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/** 消息全文索引：独立 FTS5 表，用消息表的隐式整数 rowid 对齐 */
function 建消息索引(连接: 数据库连接, schema: string, 强制重建 = false): void {
  const 现状 = 连接
    .prepare(`SELECT sql FROM ${schema}.sqlite_master WHERE type = 'table' AND name = '消息检索'`)
    .get() as { sql?: string } | undefined

  // 旧版本把 TEXT 主键当 rowid 用，会报 datatype mismatch，这里自动迁移
  if (现状 && String(现状.sql ?? '').includes('content=')) {
    强制重建 = true
  }

  if (现状 && !强制重建) {
    确保消息触发器(连接, schema)
    回填消息索引(连接, schema)
    return
  }

  for (const 触发器 of ['消息检索_插入', '消息检索_删除', '消息检索_更新']) {
    连接.exec(`DROP TRIGGER IF EXISTS ${schema}.${触发器}`)
  }
  连接.exec(`DROP TABLE IF EXISTS ${schema}.消息检索`)

  try {
    连接.exec(`CREATE VIRTUAL TABLE ${schema}.消息检索 USING fts5(content, tokenize='trigram')`)
  } catch {
    连接.exec(`CREATE VIRTUAL TABLE ${schema}.消息检索 USING fts5(content, tokenize='unicode61')`)
  }

  确保消息触发器(连接, schema)
  try {
    连接.exec(`INSERT INTO ${schema}.消息检索(rowid, content) SELECT rowid, content FROM ${schema}.消息表`)
  } catch (错误) {
    console.warn(`[FTS] 消息索引初始化回填失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/** 记忆索引依赖的触发器：表已存在时也补齐，不再直接返回 */
function 确保记忆触发器(连接: 数据库连接, schema: string): void {
  连接.exec(`
    CREATE TRIGGER IF NOT EXISTS ${schema}.记忆检索_插入 AFTER INSERT ON 记忆表 BEGIN
      INSERT INTO 记忆检索(rowid, content, tags) VALUES (new.id, new.content, new.tags);
    END;

    CREATE TRIGGER IF NOT EXISTS ${schema}.记忆检索_删除 AFTER DELETE ON 记忆表 BEGIN
      DELETE FROM 记忆检索 WHERE rowid = old.id;
    END;

    CREATE TRIGGER IF NOT EXISTS ${schema}.记忆检索_更新 AFTER UPDATE ON 记忆表 BEGIN
      DELETE FROM 记忆检索 WHERE rowid = old.id;
      INSERT INTO 记忆检索(rowid, content, tags) VALUES (new.id, new.content, new.tags);
    END;
  `)
}

function 回填记忆索引(连接: 数据库连接, schema: string): void {
  try {
    连接.exec(
      `INSERT INTO ${schema}.记忆检索(rowid, content, tags)
       SELECT id, content, tags FROM ${schema}.记忆表
       WHERE id NOT IN (SELECT rowid FROM ${schema}.记忆检索)`
    )
  } catch (错误) {
    console.warn(`[FTS] 记忆索引回填失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/** 记忆全文索引：独立 FTS5 表，写入正文与标签，rowid 对齐记忆表 id */
function 建记忆索引(连接: 数据库连接, schema: string, 强制重建 = false): void {
  const 现状 = 连接
    .prepare(`SELECT sql FROM ${schema}.sqlite_master WHERE type = 'table' AND name = '记忆检索'`)
    .get() as { sql?: string } | undefined
  // 早期拆库版本使用过外部内容表，和当前独立 FTS + rowid 对齐的触发器不兼容
  if (现状 && String(现状.sql ?? '').includes('content=')) {
    强制重建 = true
  }
  if (现状 && !强制重建) {
    确保记忆触发器(连接, schema)
    回填记忆索引(连接, schema)
    return
  }

  for (const 触发器 of ['记忆检索_插入', '记忆检索_删除', '记忆检索_更新']) {
    连接.exec(`DROP TRIGGER IF EXISTS ${schema}.${触发器}`)
  }
  连接.exec(`DROP TABLE IF EXISTS ${schema}.记忆检索`)

  try {
    连接.exec(`CREATE VIRTUAL TABLE ${schema}.记忆检索 USING fts5(content, tags, tokenize='trigram')`)
  } catch {
    连接.exec(`CREATE VIRTUAL TABLE ${schema}.记忆检索 USING fts5(content, tags, tokenize='unicode61')`)
  }

  确保记忆触发器(连接, schema)
  try {
    连接.exec(`INSERT INTO ${schema}.记忆检索(rowid, content, tags) SELECT id, content, tags FROM ${schema}.记忆表`)
  } catch (错误) {
    console.warn(`[FTS] 记忆索引初始化回填失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/** 知识库索引依赖的触发器：表已存在时也补齐，并回填历史知识 */
function 确保知识库触发器(连接: 数据库连接): void {
  连接.exec(`
    CREATE TRIGGER IF NOT EXISTS 知识库_插入 AFTER INSERT ON 知识库表 BEGIN
      INSERT INTO 知识库检索(rowid, content, title) VALUES (new.rowid, new.content, new.title);
    END;
    CREATE TRIGGER IF NOT EXISTS 知识库_删除 AFTER DELETE ON 知识库表 BEGIN
      DELETE FROM 知识库检索 WHERE rowid = old.rowid;
    END;
    CREATE TRIGGER IF NOT EXISTS 知识库_更新 AFTER UPDATE ON 知识库表 BEGIN
      DELETE FROM 知识库检索 WHERE rowid = old.rowid;
      INSERT INTO 知识库检索(rowid, content, title) VALUES (new.rowid, new.content, new.title);
    END;
  `)
}

function 回填知识库索引(连接: 数据库连接): void {
  try {
    连接.exec(
      `INSERT INTO 知识库检索(rowid, content, title)
       SELECT rowid, content, title FROM 知识库表
       WHERE rowid NOT IN (SELECT rowid FROM 知识库检索)`
    )
  } catch (错误) {
    console.warn(`[FTS] 知识库索引回填失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/** 知识库全文索引：独立 FTS5 表，按 rowid 对齐知识库表 */
function 建知识库索引(连接: 数据库连接): void {
  const 现状 = 连接
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = '知识库检索'")
    .get() as { sql?: string } | undefined
  if (现状 && String(现状.sql ?? '').includes('content=')) {
    // 早期外部内容表与当前 rowid 对齐触发器不兼容，自动重建一次
    连接.exec('DROP TRIGGER IF EXISTS 知识库_插入; DROP TRIGGER IF EXISTS 知识库_删除; DROP TRIGGER IF EXISTS 知识库_更新')
    连接.exec('DROP TABLE IF EXISTS 知识库检索')
  }
  if (现状 && !String(现状.sql ?? '').includes('content=')) {
    确保知识库触发器(连接)
    回填知识库索引(连接)
    return
  }
  try {
    连接.exec(`CREATE VIRTUAL TABLE 知识库检索 USING fts5(content, title, tokenize='trigram')`)
  } catch {
    连接.exec(`CREATE VIRTUAL TABLE 知识库检索 USING fts5(content, title, tokenize='unicode61')`)
  }
  确保知识库触发器(连接)
  try {
    连接.exec(`INSERT INTO 知识库检索(rowid, content, title) SELECT rowid, content, title FROM 知识库表`)
  } catch (错误) {
    console.warn(`[FTS] 知识库索引初始化回填失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

function 迁移对话(连接: 数据库连接): void {
  const 有会话 = 表存在(连接, 'main', '会话表')
  const 有项目 = 表存在(连接, 'main', '项目表')
  const 有消息 = 表存在(连接, 'main', '消息表')
  if (!有会话 && !有项目 && !有消息) return

  // 旧索引触发器会往「旧 rowid」写，复制阶段先摘掉，后面统一重建索引
  删索引触发器(连接, 'duihua', ['消息检索_插入', '消息检索_删除', '消息检索_更新'])

  if (有项目) {
    复制表(连接, 'main', 'duihua', '项目表', ['id', 'name', 'color', 'folder', 'created_at', 'updated_at'])
  }
  if (有会话) {
    复制表(连接, 'main', 'duihua', '会话表', [
      'id', 'title', 'created_at', 'updated_at', 'pinned', 'archived', 'tags', 'permission', 'project_id'
    ])
  }
  if (有消息) {
    复制表(连接, 'main', 'duihua', '消息表', [
      'id', 'conversation_id', 'role', 'content', 'reasoning', 'tool_calls', 'tool_call_id', 'tool_name', 'attachments', 'sources', 'created_at'
    ])
  }

  // 按主键逐表核对：源表里每一行都必须在目标库里找到，缺一行就停下并保留旧表
  const 缺失 =
    核对已复制(连接, 'main', 'duihua', '项目表', 'id') +
    核对已复制(连接, 'main', 'duihua', '会话表', 'id') +
    核对已复制(连接, 'main', 'duihua', '消息表', 'id')
  if (缺失 > 0) {
    throw new Error(`对话库迁移校验失败（${缺失} 行未落库），旧数据仍保留在数据/小M.db，未删除`)
  }

  建消息索引(连接, 'duihua', true)

  // 只有核对通过才删旧表；删到一半被打断时，剩下的旧表会在下次启动重新复制（幂等），不会丢数据
  for (const 表 of ['消息检索', '消息表', '会话表', '项目表']) {
    删表(连接, 'main', 表)
  }
}

function 迁移记忆(连接: 数据库连接): void {
  if (!表存在(连接, 'main', '记忆表')) return
  删索引触发器(连接, 'jiyi', ['记忆检索_插入', '记忆检索_删除', '记忆检索_更新'])
  复制表(连接, 'main', 'jiyi', '记忆表', [
    'id', 'content', 'category', 'tags', 'importance', 'created_at', 'updated_at', 'use_count'
  ])
  const 缺失 = 核对已复制(连接, 'main', 'jiyi', '记忆表', 'id')
  if (缺失 > 0) {
    throw new Error(`记忆库迁移校验失败（${缺失} 行未落库），旧数据仍保留在数据/小M.db，未删除`)
  }
  建记忆索引(连接, 'jiyi', true)
  删表(连接, 'main', '记忆检索')
  删表(连接, 'main', '记忆表')
}

function 迁移设置(连接: 数据库连接): void {
  const 有设置 = 表存在(连接, 'main', '设置表')
  const 有元数据 = 表存在(连接, 'main', '运行元数据表')
  if (!有设置 && !有元数据) return

  if (有设置) 复制表(连接, 'main', 'shezhi', '设置表', ['key', 'value'])
  if (有元数据) 复制表(连接, 'main', 'shezhi', '运行元数据表', ['key', 'value'])

  const 缺失 =
    核对已复制(连接, 'main', 'shezhi', '设置表', 'key') +
    核对已复制(连接, 'main', 'shezhi', '运行元数据表', 'key')
  if (缺失 > 0) {
    throw new Error(`设置库迁移校验失败（${缺失} 行未落库），旧数据仍保留在数据/小M.db，未删除`)
  }

  删表(连接, 'main', '设置表')
  删表(连接, 'main', '运行元数据表')
}

function 写原始密钥(连接: 数据库连接, 键: string, 密文: string, 明文: string): void {
  const 新密文 = String(密文 || '').trim()
  const 新明文 = String(明文 || '').trim()
  if (!新密文 && !新明文) return
  连接
    .prepare(
      `INSERT INTO miyao.密钥表 (键, 密文, 明文, 更新时间) VALUES (?, ?, ?, ?)
       ON CONFLICT(键) DO UPDATE SET 密文 = excluded.密文, 明文 = excluded.明文, 更新时间 = excluded.更新时间`
    )
    .run(键, 新密文, 新明文, Date.now())
}

/** 迁移旧密钥时优先走系统凭据加密；不可用时保留明文并记日志，不假装已加密 */
function 迁移密钥材料(文本: string): { 密文: string; 明文: string } {
  const 值 = String(文本 || '').trim()
  if (!值) return { 密文: '', 明文: '' }
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return { 密文: safeStorage.encryptString(值).toString('base64'), 明文: '' }
    }
  } catch (错误) {
    console.warn(`[密钥迁移] 系统凭据加密不可用：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
  console.warn('[密钥迁移] 系统凭据加密不可用，图像密钥以明文保留；建议用户重新保存以触发加密')
  return { 密文: '', 明文: 值 }
}

/** 把旧设置 JSON 与模型表里的密钥搬到 API Key 库，并从原位置删除 */
function 迁移密钥(连接: 数据库连接): void {
  const 设置行 = 连接
    .prepare("SELECT value FROM shezhi.设置表 WHERE key = 'settings'")
    .get() as { value: string } | undefined
  let 设置对象: Record<string, unknown> | null = null
  if (设置行) {
    try {
      设置对象 = JSON.parse(设置行.value) as Record<string, unknown>
    } catch {
      设置对象 = null
    }
  }

  if (设置对象) {
    写原始密钥(连接, '设置.apiKey', String(设置对象.apiKey密文 ?? ''), String(设置对象.apiKey ?? ''))
    写原始密钥(连接, '设置.searchApiKey', String(设置对象.searchApiKey密文 ?? ''), String(设置对象.searchApiKey ?? ''))
    const 图像材料 = 迁移密钥材料(String(设置对象.图像ApiKey ?? ''))
    写原始密钥(连接, '设置.图像ApiKey', 图像材料.密文, 图像材料.明文)

    let 有变化 = false
    for (const 键 of ['apiKey密文', 'apiKey', 'searchApiKey密文', 'searchApiKey', '图像ApiKey']) {
      if (键 in 设置对象) {
        delete 设置对象[键]
        有变化 = true
      }
    }
    if (有变化) {
      连接
        .prepare("UPDATE shezhi.设置表 SET value = ? WHERE key = 'settings'")
        .run(JSON.stringify(设置对象))
    }
  }

  const 模型列 = 列名(连接, 'main', '模型配置表')
  if (模型列.includes('api_key_cipher') || 模型列.includes('api_key_plain')) {
    const 行 = 连接
      .prepare(
        `SELECT id,
          ${模型列.includes('api_key_cipher') ? 'api_key_cipher' : "'' AS api_key_cipher"},
          ${模型列.includes('api_key_plain') ? 'api_key_plain' : "'' AS api_key_plain"}
         FROM main.模型配置表`
      )
      .all() as Array<{ id: string; api_key_cipher: string; api_key_plain: string }>
    for (const 项 of 行) {
      写原始密钥(连接, `模型.${项.id}`, 项.api_key_cipher, 项.api_key_plain)
    }
  }

  for (const 列 of ['api_key_cipher', 'api_key_plain']) {
    if (列名(连接, 'main', '模型配置表').includes(列)) {
      连接.exec(`ALTER TABLE main.模型配置表 DROP COLUMN ${列}`)
    }
  }
}

function 附加分类库(连接: 数据库连接): void {
  for (const 定义 of 分类库列表) {
    const 文件 = 分类库文件(定义)
    连接.exec(`ATTACH DATABASE '${转义路径(文件)}' AS ${定义.别名}`)
    连接.pragma(`${定义.别名}.journal_mode = WAL`)
  }
}

/** 初始化数据库（幂等）：附加四个分类库，先把旧主库里的对应表无损搬过去 */
export function 初始化数据库(): 数据库连接 {
  if (单例) return 单例
  const Database = 加载驱动()
  const 连接 = new Database(数据库路径())
  连接.pragma('journal_mode = WAL')
  连接.pragma('synchronous = NORMAL')
  连接.pragma('foreign_keys = ON')

  try {
    附加分类库(连接)
    建主表(连接)
    升级旧列(连接)
    清理废弃列(连接)
    建分类表(连接)
    迁移对话(连接)
    迁移记忆(连接)
    迁移设置(连接)
    迁移密钥(连接)
    建消息索引(连接, 'duihua')
    建记忆索引(连接, 'jiyi')
  } catch (错误) {
    try {
      连接.close()
    } catch {
      // 关闭失败时保留原始错误
    }
    throw 错误
  }

  单例 = 连接
  return 单例
}

/** 获取数据库连接（未初始化则自动初始化） */
export function 获取数据库(): 数据库连接 {
  if (维护中) throw new Error(`神识正在${维护中}，数据库暂时不可用，请稍后重启`)
  if (!单例) return 初始化数据库()
  return 单例
}

/** 关闭数据库连接；返回是否真正关闭成功，避免调用方误以为文件已解锁 */
export function 关闭数据库(): boolean {
  if (!单例) return true
  try {
    单例.close()
    单例 = null
    return true
  } catch {
    return false
  }
}

/** 把所有库的 WAL 落盘并截断；备份、恢复、切换数据根之前调用 */
export function 落盘全部数据库(): Array<{ busy?: number; log?: number; checkpointed?: number }> {
  const 连接 = 获取数据库()
  const 结果: Array<{ busy?: number; log?: number; checkpointed?: number }> = []
  结果.push(...(连接.pragma('wal_checkpoint(TRUNCATE)') as Array<{ busy?: number; log?: number; checkpointed?: number }>))
  for (const 定义 of 分类库列表) {
    结果.push(
      ...(连接.pragma(`${定义.别名}.wal_checkpoint(TRUNCATE)`) as Array<{
        busy?: number
        log?: number
        checkpointed?: number
      }>)
    )
  }
  return 结果
}

/**
 * 把主库与四个分类库各导出一份一致快照到目标目录（VACUUM INTO）。
 * 比直接复制 .db + -wal + -shm 可靠：不需要先检查点，也不会把半截事务拷进备份。
 */
export function 导出数据库快照(目标目录: string): Array<{ 名称: string; 路径: string }> {
  const 连接 = 获取数据库()
  fs.mkdirSync(目标目录, { recursive: true })
  const 结果: Array<{ 名称: string; 路径: string }> = []
  for (const 项 of 数据库文件列表()) {
    const 目标 = path.join(目标目录, 项.名称)
    try {
      fs.rmSync(目标, { force: true })
    } catch {
      // 残留快照文件删不掉时由 VACUUM 直接覆盖报错，交给下面统一处理
    }
    try {
      连接.exec(`VACUUM ${项.别名} INTO '${转义路径(目标)}'`)
    } catch (错误) {
      throw new Error(
        `备份 ${项.名称} 失败：${错误 instanceof Error ? 错误.message : String(错误)}。请等生成结束或重启神识后再试`
      )
    }
    结果.push({ 名称: 项.名称, 路径: 目标 })
  }
  return 结果
}