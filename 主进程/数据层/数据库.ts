import fs from 'node:fs'
import path from 'node:path'
import { app, safeStorage } from 'electron'
import { 数据库路径 } from '../基础/路径'
import { 分类库列表, 分类库文件 } from './分类库'
import { 待执行架构版本 } from '../../共享/数据库迁移计划'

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

// 数据目录 / 默认工作目录 / 数据库路径 已迁到 基础/路径：
// 它们是全项目路径约定，不是数据层私有的读写能力。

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

/** 主库只保留不属于对话/设置/密钥的业务表 */
function 建主表(连接: 数据库连接): void {
  连接.exec(`
    CREATE TABLE IF NOT EXISTS schema_version (
      scope TEXT PRIMARY KEY,
      version INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schema_migrations (
      scope TEXT NOT NULL,
      version INTEGER NOT NULL,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL,
      PRIMARY KEY (scope, version)
    );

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

    CREATE TABLE IF NOT EXISTS 任务运行表 (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL DEFAULT '',
      goal TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '运行中',
      plan_json TEXT NOT NULL DEFAULT '[]',
      summary TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '对话',
      orchestration_id TEXT NOT NULL DEFAULT '',
      contract_json TEXT NOT NULL DEFAULT '{}',
      preflight_json TEXT NOT NULL DEFAULT '{}',
      started_at INTEGER NOT NULL,
      ended_at INTEGER NOT NULL DEFAULT 0,
      steps_count INTEGER NOT NULL DEFAULT 0,
      failed_steps INTEGER NOT NULL DEFAULT 0,
      artifacts_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS 任务运行时间索引 ON 任务运行表(started_at);
    CREATE INDEX IF NOT EXISTS 任务运行状态索引 ON 任务运行表(status, started_at);

    CREATE TABLE IF NOT EXISTS 任务步骤表 (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      tool TEXT NOT NULL DEFAULT '',
      call_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '运行中',
      refused INTEGER NOT NULL DEFAULT 0,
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

    CREATE TABLE IF NOT EXISTS 任务变更审阅表 (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL DEFAULT '',
      path TEXT NOT NULL DEFAULT '',
      retained_blocks INTEGER NOT NULL DEFAULT 0,
      rejected_blocks TEXT NOT NULL DEFAULT '[]',
      applied_at INTEGER NOT NULL,
      redone INTEGER NOT NULL DEFAULT 0,
      redone_at INTEGER NOT NULL DEFAULT 0,
      file_deleted INTEGER NOT NULL DEFAULT 0,
      after_content TEXT NOT NULL DEFAULT '',
      original_after_hash TEXT NOT NULL DEFAULT '',
      post_reject_hash TEXT NOT NULL DEFAULT '',
      baseline_dir TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS 任务变更审阅会话索引 ON 任务变更审阅表(conversation_id, applied_at DESC);
    CREATE INDEX IF NOT EXISTS 任务变更审阅时间索引 ON 任务变更审阅表(applied_at);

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

    CREATE TABLE IF NOT EXISTS 任务域任务表 (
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
    CREATE INDEX IF NOT EXISTS 任务域任务状态索引 ON 任务域任务表(status, scheduled_at);
    CREATE INDEX IF NOT EXISTS 任务域任务发布索引 ON 任务域任务表(published_at);

    CREATE TABLE IF NOT EXISTS 工具评测表 (
      id TEXT PRIMARY KEY,
      case_name TEXT NOT NULL,
      prompt TEXT NOT NULL,
      expected TEXT NOT NULL DEFAULT '',
      actual TEXT NOT NULL DEFAULT '',
      ok INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      error TEXT NOT NULL DEFAULT '',
      batch_id TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '手动',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 工具评测时间索引 ON 工具评测表(created_at);


    CREATE TABLE IF NOT EXISTS 模型用量表 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at INTEGER NOT NULL,
      day TEXT NOT NULL,
      conversation_id TEXT NOT NULL DEFAULT '',
      run_id TEXT NOT NULL DEFAULT '',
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

    -- 语义向量：每个 chunk 一条，BLOB 为 Float32Array 的原始字节；模型标识用于区分不同嵌入模型
    CREATE TABLE IF NOT EXISTS 知识向量表 (
      chunk_id INTEGER PRIMARY KEY,
      vector BLOB NOT NULL,
      dim INTEGER NOT NULL DEFAULT 0,
      model TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS 知识向量模型索引 ON 知识向量表(model);

    -- 文档级元数据：摘要、标签、类型、来源大小与内容哈希，供列表和增量索引使用
    CREATE TABLE IF NOT EXISTS 知识元数据表 (
      title TEXT PRIMARY KEY,
      source TEXT NOT NULL DEFAULT '',
      摘要 TEXT NOT NULL DEFAULT '',
      摘要来源 TEXT NOT NULL DEFAULT '',
      标签 TEXT NOT NULL DEFAULT '[]',
      文档类型 TEXT NOT NULL DEFAULT 'other',
      页数 INTEGER NOT NULL DEFAULT 0,
      文件大小 INTEGER NOT NULL DEFAULT 0,
      内容哈希 TEXT NOT NULL DEFAULT '',
      嵌入模型 TEXT NOT NULL DEFAULT '',
      导入时间 INTEGER NOT NULL DEFAULT 0,
      更新时间 INTEGER NOT NULL DEFAULT 0
    );

    -- 外部知识库连接器：Obsidian、Notion、本地文件夹、RSS；配置按 JSON 保存
    CREATE TABLE IF NOT EXISTS 知识连接器表 (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      config TEXT NOT NULL DEFAULT '{}',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_sync INTEGER NOT NULL DEFAULT 0,
      last_count INTEGER NOT NULL DEFAULT 0,
      last_status TEXT NOT NULL DEFAULT '等待',
      last_error TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS 知识连接器启用索引 ON 知识连接器表(enabled, type);

    CREATE TABLE IF NOT EXISTS 定时任务表 (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL DEFAULT '',
      repeat_rule TEXT NOT NULL DEFAULT '每天',
      time_text TEXT NOT NULL DEFAULT '09:00',
      weekday INTEGER NOT NULL DEFAULT 1,
      month_day INTEGER NOT NULL DEFAULT 1,
      once_at INTEGER NOT NULL DEFAULT 0,
      capability TEXT NOT NULL DEFAULT '只读工具',
      enabled INTEGER NOT NULL DEFAULT 1,
      next_run INTEGER NOT NULL DEFAULT 0,
      last_run INTEGER NOT NULL DEFAULT 0,
      last_status TEXT NOT NULL DEFAULT '未运行',
      last_result TEXT NOT NULL DEFAULT '',
      conversation_id TEXT NOT NULL DEFAULT '',
      run_count INTEGER NOT NULL DEFAULT 0,
      fail_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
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

    CREATE TABLE IF NOT EXISTS 任务域情报表 (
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
    CREATE INDEX IF NOT EXISTS 任务域情报时间索引 ON 任务域情报表(fetched_at);
    CREATE UNIQUE INDEX IF NOT EXISTS 任务域情报链接唯一 ON 任务域情报表(url);

    CREATE TABLE IF NOT EXISTS 任务域采集合计表 (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );
    -- 认知 OS：证据、验证、上下文收据、长期记忆。全部走 schema_version 版本迁移。
    CREATE TABLE IF NOT EXISTS 认知证据表 (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      step_id TEXT NOT NULL DEFAULT '',
      call_id TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT '工具',
      source TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      ref TEXT NOT NULL DEFAULT '',
      hash TEXT NOT NULL DEFAULT '',
      ok INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 认知证据运行索引 ON 认知证据表(run_id, created_at);
    CREATE INDEX IF NOT EXISTS 认知证据步骤索引 ON 认知证据表(step_id);

    CREATE TABLE IF NOT EXISTS 认知验证表 (
      run_id TEXT PRIMARY KEY,
      passed INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0,
      checks_json TEXT NOT NULL DEFAULT '[]',
      evidence_count INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 认知验证时间索引 ON 认知验证表(created_at);

    CREATE TABLE IF NOT EXISTS 上下文收据表 (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      step INTEGER NOT NULL DEFAULT 0,
      step_id TEXT NOT NULL DEFAULT '',
      segments_json TEXT NOT NULL DEFAULT '[]',
      message_count INTEGER NOT NULL DEFAULT 0,
      omitted_count INTEGER NOT NULL DEFAULT 0,
      chars INTEGER NOT NULL DEFAULT 0,
      tokens INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS 上下文收据运行索引 ON 上下文收据表(run_id, step, created_at);

    CREATE TABLE IF NOT EXISTS 认知记忆表 (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL DEFAULT '项目',
      kind TEXT NOT NULL DEFAULT '事实',
      title TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      source_run_id TEXT NOT NULL DEFAULT '',
      source_message_id TEXT NOT NULL DEFAULT '',
      evidence_id TEXT NOT NULL DEFAULT '',
      confidence REAL NOT NULL DEFAULT 0.5,
      importance INTEGER NOT NULL DEFAULT 50,
      tags_json TEXT NOT NULL DEFAULT '[]',
      hash TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_used INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL DEFAULT 0,
      disabled INTEGER NOT NULL DEFAULT 0,
      hits INTEGER NOT NULL DEFAULT 0
    );
    CREATE UNIQUE INDEX IF NOT EXISTS 认知记忆哈希索引 ON 认知记忆表(hash);
    CREATE INDEX IF NOT EXISTS 认知记忆检索索引 ON 认知记忆表(disabled, scope, importance, updated_at);
  `)

  建知识库索引(连接)
  try {
    连接.exec("ALTER TABLE main.任务域任务表 ADD COLUMN intelligence_id TEXT NOT NULL DEFAULT ''")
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
      project_id TEXT NOT NULL DEFAULT '',
      branch_json TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS duihua.项目表 (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT '',
      index_on INTEGER NOT NULL DEFAULT 0,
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
      run_id TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS duihua.消息会话索引 ON 消息表(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS duihua.消息时间索引 ON 消息表(created_at);
    CREATE INDEX IF NOT EXISTS duihua.会话更新时间索引 ON 会话表(archived, pinned, updated_at DESC);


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
  补列(连接, 'main', '项目表', 'icon', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '项目表', 'index_on', 'INTEGER NOT NULL DEFAULT 0')

  补列(连接, 'main', '消息表', 'attachments', "TEXT NOT NULL DEFAULT '[]'")
  补列(连接, 'main', '消息表', 'sources', "TEXT NOT NULL DEFAULT '[]'")
  补列(连接, 'main', '消息表', 'run_id', "TEXT NOT NULL DEFAULT ''")

  补列(连接, 'main', '任务步骤表', 'call_id', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '任务步骤表', 'refused', 'INTEGER NOT NULL DEFAULT 0')

  补列(连接, 'main', '模型用量表', 'run_id', "TEXT NOT NULL DEFAULT ''")
  连接.exec('CREATE INDEX IF NOT EXISTS main."模型用量运行索引" ON "模型用量表"(run_id)')

  补列(连接, 'main', '工具评测表', 'batch_id', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '工具评测表', 'model', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '工具评测表', 'source', "TEXT NOT NULL DEFAULT '手动'")
  连接.exec('CREATE INDEX IF NOT EXISTS main."工具评测批次索引" ON "工具评测表"(batch_id, created_at)')

  补列(连接, 'main', '智能体权限表', 'sandbox_json', "TEXT NOT NULL DEFAULT '{}'")

  补列(连接, 'main', '任务运行表', 'source', "TEXT NOT NULL DEFAULT '对话'")
  补列(连接, 'main', '任务运行表', 'orchestration_id', "TEXT NOT NULL DEFAULT ''")
  补列(连接, 'main', '任务运行表', 'contract_json', "TEXT NOT NULL DEFAULT '{}'")
  补列(连接, 'main', '任务运行表', 'preflight_json', "TEXT NOT NULL DEFAULT '{}'")

  补列(连接, 'main', '知识库表', 'collection', "TEXT NOT NULL DEFAULT '默认'")
  连接.exec('CREATE INDEX IF NOT EXISTS main."知识库集合索引" ON "知识库表"(collection)')
  连接.exec(`INSERT OR IGNORE INTO main."知识集合表" (name, created_at) VALUES ('默认', ${Date.now()})`)
  补列(连接, 'main', '知识元数据表', '摘要来源', "TEXT NOT NULL DEFAULT ''")

  补列(连接, 'main', '技能统计表', 'success_count', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '技能统计表', 'fail_count', 'INTEGER NOT NULL DEFAULT 0')
  补列(连接, 'main', '技能统计表', 'last_feedback', "TEXT NOT NULL DEFAULT ''")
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
    CREATE TRIGGER IF NOT EXISTS 知识库_删除向量 AFTER DELETE ON 知识库表 BEGIN
      DELETE FROM 知识向量表 WHERE chunk_id = old.rowid;
      DELETE FROM 知识元数据表
      WHERE title = old.title
        AND NOT EXISTS (SELECT 1 FROM 知识库表 WHERE title = old.title);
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

  // 旧模型表只存在于升级前的数据库；新中枢不再创建它，存在时顺带把旧密钥搬进密钥库
  if (!表存在(连接, 'main', '模型配置表')) return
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

/** 当前代码期望的数据库架构版本；升级时按版本号逐级执行迁移 */
export const 当前架构版本 = 8

function 迁移对话索引(连接: 数据库连接): void {
  try {
    连接.exec('CREATE INDEX IF NOT EXISTS idx_消息_会话时间 ON duihua.消息表(conversation_id, created_at)')
  } catch (错误) {
    // 旧库没有消息表时留给后续建表处理；不阻断启动
    console.warn(`[数据库] v8 对话索引迁移跳过：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

interface 数据库迁移步骤 {
  版本: number
  名称: string
  执行: (连接: 数据库连接) => void
}

/** 每个版本只跑自己的步骤；新库从 0 开始逐级补齐，旧库只跑落后版本 */
const 数据库迁移步骤表: 数据库迁移步骤[] = [
  {
    版本: 7,
    名称: '旧对话/设置/密钥/权限归一',
    执行: (连接) => {
      // v7 是旧库搬家的唯一入口：旧主表缺列先补齐，分类库早期缺列也在这里补齐，
      // 后续启动只读 schema_migrations，不再每次启动做幂等补列。
      升级旧列(连接)
      补列(连接, 'duihua', '项目表', 'icon', "TEXT NOT NULL DEFAULT ''")
      补列(连接, 'duihua', '项目表', 'index_on', 'INTEGER NOT NULL DEFAULT 0')
      补列(连接, 'duihua', '消息表', 'run_id', "TEXT NOT NULL DEFAULT ''")
      补列(连接, 'duihua', '会话表', 'tags', "TEXT NOT NULL DEFAULT ''")
      补列(连接, 'duihua', '会话表', 'project_id', "TEXT NOT NULL DEFAULT ''")
      补列(连接, 'duihua', '会话表', 'branch_json', "TEXT NOT NULL DEFAULT ''")
      迁移对话(连接)
      迁移设置(连接)
      迁移密钥(连接)
      迁移旧权限(连接)
    }
  },
  {
    版本: 8,
    名称: '对话消息会话时间索引',
    执行: 迁移对话索引
  }
]

function 执行版本迁移(连接: 数据库连接, 旧版本: number): number {
  let 当前 = Math.max(0, Math.floor(旧版本))
  const 待跑 = new Set(待执行架构版本(旧版本, 数据库迁移步骤表.map((步骤) => 步骤.版本)))
  for (const 步骤 of 数据库迁移步骤表) {
    if (!待跑.has(步骤.版本)) continue
    const 跑 = 连接.transaction(() => {
      步骤.执行(连接)
      写架构版本(连接, 'main', 步骤.版本)
      连接
        .prepare(
          'INSERT INTO schema_migrations (scope, version, name, applied_at) VALUES (?, ?, ?, ?) ON CONFLICT(scope, version) DO UPDATE SET name = excluded.name, applied_at = excluded.applied_at'
        )
        .run('main', 步骤.版本, 步骤.名称, Date.now())
    })
    跑()
    当前 = 步骤.版本
    console.warn(`[数据库] 已执行 v${步骤.版本} ${步骤.名称}`)
  }
  return 当前
}

function 写架构版本(连接: 数据库连接, 库: string, 版本: number): void {
  连接
    .prepare('INSERT INTO schema_version (scope, version, updated_at) VALUES (?, ?, ?) ON CONFLICT(scope) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at')
    .run(库, Math.max(0, Math.floor(版本)), Date.now())
}

/** 读取各库架构版本，供设置 → 数据页显示和升级排查 */
export function 读取架构版本(): Array<{ 库: string; 版本: number; 更新时间: number }> {
  try {
    const 行 = 获取数据库()
      .prepare('SELECT scope, version, updated_at FROM schema_version ORDER BY scope')
      .all() as Array<{ scope: string; version: number; updated_at: number }>
    return 行.map((项) => ({ 库: 项.scope, 版本: Number(项.version) || 0, 更新时间: Number(项.updated_at) || 0 }))
  } catch {
    return []
  }
}

/** 读各库已记录的架构版本；没有版本表时按全新库（0）处理 */
function 读架构版本(连接: 数据库连接): Map<string, number> {
  const 旧版本 = new Map<string, number>()
  try {
    const 行 = 连接.prepare('SELECT scope, version FROM schema_version').all() as Array<{ scope: string; version: number }>
    for (const 项 of 行) 旧版本.set(String(项.scope), Number(项.version) || 0)
  } catch {
    // 第一次启动没有版本表，按全新库处理
  }
  return 旧版本
}

function 记录架构版本(连接: 数据库连接, 旧版本: Map<string, number>): void {
  写架构版本(连接, 'main', 当前架构版本)
  for (const 定义 of 分类库列表) 写架构版本(连接, 定义.别名, 当前架构版本)
  for (const [库, 版本] of 旧版本) {
    if (版本 > 0 && 版本 < 当前架构版本) {
      console.warn(`[数据库] ${库} 架构从 v${版本} 升级到 v${当前架构版本}`)
    }
  }
}

/** 旧四档权限与任务级权限档已经由行为规则沙箱取代；迁移数据并尽量删除无用列 */
function 迁移旧权限(连接: 数据库连接): void {
  try {
    连接.prepare("UPDATE duihua.会话表 SET permission = '' WHERE permission <> ''").run()
  } catch {
    // 旧库没有该列时忽略
  }
  try {
    连接.prepare("UPDATE 定时任务表 SET capability = '只读工具' WHERE capability IN ('', '只读', '高权限', 'ROOT', '全部')").run()
  } catch {
    // 表尚未创建时忽略
  }
  for (const [库, 表, 列] of [
    ['duihua', '会话表', 'permission'],
    ['main', '定时任务表', 'ai_tier']
  ] as const) {
    try {
      连接.exec(`ALTER TABLE ${库}.${表} DROP COLUMN ${列}`)
    } catch {
      // SQLite 旧版本或列不存在时保留，只是不再读写
    }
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
  // 后台定时任务、连接器同步和前台对话会并发写；给 SQLite 一个忙等窗口，避免直接 SQLITE_BUSY
  连接.pragma('busy_timeout = 5000')

  try {
    附加分类库(连接)
    建主表(连接)
    建分类表(连接)
    // schema_version 真正驱动迁移：逐版本执行，每个版本单独提交并写迁移日志
    // 旧主表补列也只属于 v7，不在每次启动时执行。
    const 旧架构版本 = 读架构版本(连接)
    执行版本迁移(连接, 旧架构版本.get('main') ?? 0)
    建消息索引(连接, 'duihua')
    记录架构版本(连接, 旧架构版本)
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