import { 获取数据库 } from './数据库'
import { 文本相似度 } from './本地向量'
import type { 记忆条目 } from '../../共享/类型'

interface 记忆行 {
  id: number
  content: string
  category: string
  tags: string
  importance: number
  created_at: number
  updated_at: number
  use_count: number
}

function 映射(行: 记忆行): 记忆条目 {
  return {
    id: 行.id,
    content: 行.content,
    category: 行.category,
    tags: 行.tags,
    importance: 行.importance,
    createdAt: 行.created_at,
    updatedAt: 行.updated_at,
    useCount: 行.use_count
  }
}

export function 列出记忆(): 记忆条目[] {
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 记忆表 ORDER BY importance DESC, updated_at DESC')
    .all() as 记忆行[]
  return 行.map(映射)
}

export function 新增记忆(输入: {
  content: string
  category?: string
  tags?: string
  importance?: number
}): 记忆条目 {
  const 库 = 获取数据库()
  const 时间 = Date.now()
  const 内容 = 输入.content.trim()
  const 结果 = 库
    .prepare(
      `INSERT INTO 记忆表 (content, category, tags, importance, created_at, updated_at, use_count)
       VALUES (?, ?, ?, ?, ?, ?, 0)`
    )
    .run(内容, 输入.category?.trim() || '事实', 输入.tags?.trim() || '', 输入.importance ?? 3, 时间, 时间)
  return {
    id: Number(结果.lastInsertRowid),
    content: 内容,
    category: 输入.category?.trim() || '事实',
    tags: 输入.tags?.trim() || '',
    importance: 输入.importance ?? 3,
    createdAt: 时间,
    updatedAt: 时间,
    useCount: 0
  }
}

export function 更新记忆(
  id: number,
  输入: { content?: string; category?: string; tags?: string; importance?: number }
): void {
  const 库 = 获取数据库()
  const 原 = 库.prepare('SELECT * FROM 记忆表 WHERE id = ?').get(id) as 记忆行 | undefined
  if (!原) return
  库
    .prepare('UPDATE 记忆表 SET content = ?, category = ?, tags = ?, importance = ?, updated_at = ? WHERE id = ?')
    .run(
      输入.content?.trim() ?? 原.content,
      输入.category?.trim() ?? 原.category,
      输入.tags?.trim() ?? 原.tags,
      输入.importance ?? 原.importance,
      Date.now(),
      id
    )
}

export function 删除记忆(id: number): void {
  获取数据库().prepare('DELETE FROM 记忆表 WHERE id = ?').run(id)
}

export function 按内容查找(content: string): 记忆条目 | null {
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 记忆表 WHERE content = ? LIMIT 1')
    .get(content.trim()) as 记忆行 | undefined
  return 行 ? 映射(行) : null
}

export function 标记使用(ids: number[]): void {
  if (ids.length === 0) return
  const 库 = 获取数据库()
  const 语句 = 库.prepare('UPDATE 记忆表 SET use_count = use_count + 1 WHERE id = ?')
  const 事务 = 库.transaction((列表: number[]) => {
    for (const id of 列表) 语句.run(id)
  })
  事务(ids)
}

/** 检索记忆：FTS5 优先（中文≥3字有效），LIKE 兜底，按重要度与新鲜度排序 */
export function 检索记忆(关键词: string, 限制 = 8): 记忆条目[] {
  const 库 = 获取数据库()
  const 词 = 关键词.trim()
  if (!词) {
    return (库.prepare('SELECT * FROM 记忆表 ORDER BY importance DESC, updated_at DESC LIMIT ?').all(限制) as 记忆行[]).map(
      映射
    )
  }

  const 结果集 = new Map<number, 记忆条目>()

  if (词.length >= 3) {
    try {
      const 转义 = '"' + 词.replace(/"/g, '""') + '"'
      const 命中 = 库
        .prepare('SELECT rowid AS id FROM 记忆检索 WHERE 记忆检索 MATCH ? LIMIT ?')
        .all(转义, 限制 * 3) as { id: number }[]
      for (const { id } of 命中) {
        const 行 = 库.prepare('SELECT * FROM 记忆表 WHERE id = ?').get(id) as 记忆行 | undefined
        if (行) 结果集.set(行.id, 映射(行))
      }
    } catch {
      // FTS 语法异常时忽略
    }
  }

  // LIKE 里 % 和 _ 是通配符；用户输入必须当字面量，否则搜 "%" 会把全部记忆都匹配出来（与 会话仓库.ts 搜索一致）
  const LIKE词 = (文本: string): string => 文本.replace(/[\\%_]/g, (字符) => `\\${字符}`)
  const 模糊 = 库
    .prepare(
      `SELECT * FROM 记忆表
       WHERE content LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\'
       ORDER BY importance DESC, updated_at DESC LIMIT ?`
    )
    .all(`%${LIKE词(词)}%`, `%${LIKE词(词)}%`, `%${LIKE词(词)}%`, 限制 * 2) as 记忆行[]
  for (const 行 of 模糊) 结果集.set(行.id, 映射(行))

  // 关键词按空格拆分再各查一次，提升中文短语命中率
  for (const 片段 of 词.split(/\s+/).filter((s) => s.length >= 2)) {
    const 追加 = 库
      .prepare(`SELECT * FROM 记忆表 WHERE content LIKE ? ESCAPE '\\' ORDER BY importance DESC LIMIT ?`)
      .all(`%${LIKE词(片段)}%`, 限制) as 记忆行[]
    for (const 行 of 追加) 结果集.set(行.id, 映射(行))
  }

  const 列表 = Array.from(结果集.values())
  列表.sort((a, b) => {
    if (b.importance !== a.importance) return b.importance - a.importance
    return b.updatedAt - a.updatedAt
  })
  return 列表.slice(0, 限制)
}

/** 高重要度记忆，作为每轮对话的基础上下文 */
export function 重要记忆(限制 = 6): 记忆条目[] {
  const 行 = 获取数据库()
    .prepare('SELECT * FROM 记忆表 WHERE importance >= 3 ORDER BY importance DESC, updated_at DESC LIMIT ?')
    .all(限制) as 记忆行[]
  return 行.map(映射)
}

/** 把一段文本切成中英文双字片段，用于无分词场景下的相关性打分 */
function 双字片段(文本: string): Set<string> {
  const 集 = new Set<string>()
  const 清理 = String(文本 || '')
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9]+/g, ' ')
  for (const 段 of 清理.split(/\s+/)) {
    if (段.length < 2) continue
    if (段.length === 2) {
      集.add(段)
      continue
    }
    for (let i = 0; i + 2 <= 段.length; i += 1) 集.add(段.slice(i, i + 2))
  }
  return 集
}

/** 中文高频虚词片段，参与打分只会带来噪声 */
const 停用片段 = new Set([
  '帮我', '怎么', '这个', '那个', '可以', '什么', '需要', '一下', '如何', '为什',
  '不是', '我们', '你们', '他们', '我的', '你的', '现在', '然后', '就是', '还是',
  '一个', '没有', '已经', '因为', '所以', '如果', '但是', '请帮', '帮我', '看看'
])

export interface 记忆召回解释项 {
  条目: 记忆条目
  得分: number
  命中片段: string[]
  理由: string
}

/**
 * 按相关度挑记忆并给出可读解释：FTS5 命中 + 双字片段共享 + 重要度 + 使用次数 + 新鲜度融合打分。
 * 不依赖分词与外部向量：FTS5 负责字面/短语命中，双字片段负责中文近义词面召回。
 */
export function 解释记忆召回(关键词: string, 限制 = 6): 记忆召回解释项[] {
  const 词 = String(关键词 || '').trim()
  if (!词) return []

  const 提问片段 = 双字片段(词)
  const 库 = 获取数据库()
  const now = Date.now()

  // FTS5 先取一批候选命中，标记来源
  const fts命中 = new Set<number>()
  if (词.length >= 3) {
    try {
      const 转义 = '"' + 词.replace(/"/g, '""') + '"'
      const 命中 = 库
        .prepare('SELECT rowid AS id FROM 记忆检索 WHERE 记忆检索 MATCH ? LIMIT 60')
        .all(转义) as { id: number }[]
      for (const { id } of 命中) fts命中.add(id)
    } catch {
      // FTS 语法异常时忽略，退回纯片段打分
    }
  }

  const 全部 = 库.prepare('SELECT * FROM 记忆表 ORDER BY importance DESC, updated_at DESC LIMIT 500').all() as 记忆行[]
  const 打分: 记忆召回解释项[] = []

  for (const 行 of 全部) {
    const 记忆片段 = 双字片段(`${行.content} ${行.tags}`)
    const 命中: string[] = []
    for (const 片段 of 提问片段) {
      if (停用片段.has(片段)) continue
      if (记忆片段.has(片段)) 命中.push(片段)
    }
    const 片段命中 = 命中.length
    const 是Fts = fts命中.has(行.id)
    // 本地 n-gram 稀疏相似度兜底：字面邻近但 FTS/片段未命中的也能召回
    const 相似 = 文本相似度(词, `${行.content} ${行.tags}`)
    if (!是Fts && 片段命中 < 2 && 相似 < 0.35) continue
    const 新鲜度 = 1 / (1 + (now - 行.updated_at) / (30 * 24 * 3600 * 1000))
    const 得分 =
      片段命中 * 2 + (是Fts ? 3 : 0) + 行.importance * 1.5 + Math.log10(行.use_count + 1) + 新鲜度 + 相似 * 3
    const 理由 = [
      是Fts ? '短语命中' : '',
      片段命中 ? `共享片段 ${片段命中} 个` : '',
      `相似度 ${相似.toFixed(2)}`,
      `重要度 ${行.importance}`,
      `已用 ${行.use_count} 次`
    ]
      .filter(Boolean)
      .join(' · ')
    打分.push({ 条目: 映射(行), 得分, 命中片段: 命中.slice(0, 6), 理由 })
  }

  打分.sort((甲, 乙) => 乙.得分 - 甲.得分)
  return 打分.slice(0, 限制)
}

export function 相关记忆(关键词: string, 限制 = 6): 记忆条目[] {
  return 解释记忆召回(关键词, 限制).map((项) => 项.条目)
}

export function 记忆条数(): number {
  const 结果 = 获取数据库().prepare('SELECT COUNT(*) AS n FROM 记忆表').get() as { n: number }
  return 结果.n
}

/**
 * 清理完全重复的长期记忆（忽略空白差异），保留重要度、使用次数、更新时间最高的一条。
 * 不做语义合并，避免误删用户事实；返回删除条数与剩余条数。
 */
export function 清理冗余记忆(): { 删除: number; 剩余: number } {
  const 库 = 获取数据库()
  const 行 = 库.prepare('SELECT * FROM 记忆表').all() as 记忆行[]
  const 分组 = new Map<string, 记忆行[]>()
  for (const 项 of 行) {
    const 键 = 项.content.replace(/\s+/g, ' ').trim().toLowerCase()
    const 列表 = 分组.get(键) || []
    列表.push(项)
    分组.set(键, 列表)
  }

  const 删除id: number[] = []
  for (const 列表 of 分组.values()) {
    if (列表.length <= 1) continue
    列表.sort((甲, 乙) => {
      if (乙.importance !== 甲.importance) return 乙.importance - 甲.importance
      if (乙.use_count !== 甲.use_count) return 乙.use_count - 甲.use_count
      return 乙.updated_at - 甲.updated_at
    })
    for (const 项 of 列表.slice(1)) 删除id.push(项.id)
  }

  if (删除id.length > 0) {
    const 语句 = 库.prepare('DELETE FROM 记忆表 WHERE id = ?')
    const 事务 = 库.transaction((ids: number[]) => {
      for (const id of ids) 语句.run(id)
    })
    事务(删除id)
  }

  return { 删除: 删除id.length, 剩余: 行.length - 删除id.length }
}
