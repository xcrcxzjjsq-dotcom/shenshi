import { 获取数据库, type 数据库连接 } from './数据库'
import { 文本相似度 } from './本地向量'
import { 概念倒排项, 概念向量, 查询概念键, 向量余弦 } from './概念向量'

export interface 知识片段 {
  id: number
  title: string
  source: string
  content: string
  score: number
}

export interface 知识文档摘要 {
  title: string
  source: string
  collection: string
  块数: number
  字数: number
}

export interface 知识集合摘要 {
  name: string
  文档数: number
  块数: number
}

const 概念标记 = '__none__'

function 连接(): 数据库连接 {
  return 获取数据库()
}

/** 把长文按约 800 字切块，尽量在段落/句号边界断开 */
function 切块(全文: string, 每块 = 800): string[] {
  const 文本 = String(全文 || '').trim()
  if (!文本) return []
  const 块: string[] = []
  let 起始 = 0
  while (起始 < 文本.length) {
    let 终点 = Math.min(起始 + 每块, 文本.length)
    // 不在句子中间硬切：在窗口内找最后一个换行或句号
    if (终点 < 文本.length) {
      const 窗口 = 文本.slice(起始, 终点)
      const 换行 = 窗口.lastIndexOf('\n')
      const 句号 = Math.max(窗口.lastIndexOf('。'), 窗口.lastIndexOf('！'), 窗口.lastIndexOf('？'))
      const 断点 = Math.max(换行, 句号)
      if (断点 > 每块 * 0.4) 终点 = 起始 + 断点 + 1
    }
    块.push(文本.slice(起始, 终点).trim())
    起始 = 终点
  }
  return 块.filter((段) => 段.length > 0)
}

function 写入概念索引(库: 数据库连接, chunkId: number, 内容: string): void {
  const 插入 = 库.prepare('INSERT OR REPLACE INTO 知识概念表 (chunk_id, concept, weight) VALUES (?, ?, ?)')
  for (const 项 of 概念倒排项(内容)) 插入.run(chunkId, 项.concept, 项.weight)
}

/** 添加一篇文档，返回切块数量；同名先清旧块再写入 */
export function 添加文档(标题: string, 来源: string, 全文: string, 集合 = '默认'): number {
  const 库 = 连接()
  const 规范标题 = 标题.trim() || '未命名文档'
  const 规范集合 = 集合.trim() || '默认'
  const 时间 = Date.now()
  const 旧块 = 库.prepare('SELECT id FROM 知识库表 WHERE title = ?').all(规范标题) as { id: number }[]
  const 删概念 = 库.prepare('DELETE FROM 知识概念表 WHERE chunk_id = ?')
  const 删除旧 = 库.prepare('DELETE FROM 知识库表 WHERE title = ?')
  const 插入 = 库.prepare(
    'INSERT INTO 知识库表 (title, source, collection, chunk_index, content, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
  const 事务 = 库.transaction(() => {
    库.prepare('INSERT OR IGNORE INTO 知识集合表 (name, created_at) VALUES (?, ?)').run(规范集合, 时间)
    for (const 项 of 旧块) 删概念.run(项.id)
    删除旧.run(规范标题)
    const 块 = 切块(全文)
    块.forEach((内容, 索引) => {
      const 结果 = 插入.run(规范标题, 来源.trim(), 规范集合, 索引, 内容, 时间)
      const chunkId = Number(结果.lastInsertRowid)
      写入概念索引(库, chunkId, `${规范标题}\n${内容}`)
    })
    return 块.length
  })
  return 事务()
}

export function 列文档(): 知识文档摘要[] {
  const 行 = 连接()
    .prepare(
      `SELECT title, MAX(collection) AS collection, MAX(source) AS source,
              COUNT(*) AS 块数, SUM(LENGTH(content)) AS 字数
       FROM 知识库表 GROUP BY title ORDER BY collection, title`
    )
    .all() as Array<{ title: string; source: string; collection: string; 块数: number; 字数: number }>
  return 行.map((项) => ({
    title: 项.title,
    source: 项.source,
    collection: 项.collection || '默认',
    块数: Number(项.块数),
    字数: Number(项.字数)
  }))
}

export function 列集合(): 知识集合摘要[] {
  const 库 = 连接()
  const 集合 = 库.prepare('SELECT name FROM 知识集合表 ORDER BY rowid').all() as { name: string }[]
  const 统计 = 库
    .prepare('SELECT collection, COUNT(DISTINCT title) AS 文档数, COUNT(*) AS 块数 FROM 知识库表 GROUP BY collection')
    .all() as Array<{ collection: string; 文档数: number; 块数: number }>
  const 表 = new Map(统计.map((项) => [项.collection, 项]))
  return 集合.map((项) => {
    const 数 = 表.get(项.name)
    return { name: 项.name, 文档数: Number(数?.文档数 || 0), 块数: Number(数?.块数 || 0) }
  })
}

export function 新建集合(名称: string): 知识集合摘要 {
  const 规范 = String(名称 || '').trim().slice(0, 80)
  if (!规范) throw new Error('集合名称不能为空')
  const 库 = 连接()
  const 已存在 = 库.prepare('SELECT name FROM 知识集合表 WHERE name = ?').get(规范)
  if (已存在) throw new Error('集合已存在')
  库.prepare('INSERT INTO 知识集合表 (name, created_at) VALUES (?, ?)').run(规范, Date.now())
  return { name: 规范, 文档数: 0, 块数: 0 }
}

export function 设文档集合(标题: string, 集合: string): number {  const 规范标题 = String(标题 || '').trim()
  const 规范集合 = String(集合 || '').trim() || '默认'
  if (!规范标题) throw new Error('文档标题不能为空')
  const 库 = 连接()
  const 事务 = 库.transaction(() => {
    库.prepare('INSERT OR IGNORE INTO 知识集合表 (name, created_at) VALUES (?, ?)').run(规范集合, Date.now())
    return 库.prepare('UPDATE 知识库表 SET collection = ? WHERE title = ?').run(规范集合, 规范标题).changes
  })
  return 事务()
}

export function 删除集合(名称: string): number {
  const 规范 = String(名称 || '').trim()
  if (!规范) throw new Error('集合名称不能为空')
  if (规范 === '默认') throw new Error('默认集合不能删除')
  const 库 = 连接()
  const 事务 = 库.transaction(() => {
    const 移动 = 库.prepare("UPDATE 知识库表 SET collection = '默认' WHERE collection = ?").run(规范).changes
    库.prepare('DELETE FROM 知识集合表 WHERE name = ?').run(规范)
    return 移动
  })
  return 事务()
}

export function 删除文档(标题: string): void {
  const 库 = 连接()
  const 事务 = 库.transaction(() => {
    const 块 = 库.prepare('SELECT id FROM 知识库表 WHERE title = ?').all(标题) as { id: number }[]
    const 删概念 = 库.prepare('DELETE FROM 知识概念表 WHERE chunk_id = ?')
    for (const 项 of 块) 删概念.run(项.id)
    库.prepare('DELETE FROM 知识库表 WHERE title = ?').run(标题)
  })
  事务()
}

export function 清空知识库(): void {
  const 库 = 连接()
  const 事务 = 库.transaction(() => {
    库.prepare('DELETE FROM 知识概念表').run()
    库.prepare('DELETE FROM 知识库表').run()
    库.prepare("DELETE FROM 知识集合表 WHERE name != '默认'").run()
  })
  事务()
}

/** 给旧版本留下的文档补概念索引；一次最多 200 块，避免启动时长时间卡住 */
export function 回填概念索引(): number {
  const 库 = 连接()
  let 总数 = 0
  while (true) {
    const 缺失 = 库
      .prepare(
        `SELECT kb.id, kb.content
         FROM 知识库表 kb
         LEFT JOIN 知识概念表 kc ON kc.chunk_id = kb.id
         WHERE kc.chunk_id IS NULL
         LIMIT 200`
      )
      .all() as { id: number; content: string }[]
    if (缺失.length === 0) break
    const 事务 = 库.transaction(() => {
      for (const 项 of 缺失) 写入概念索引(库, 项.id, 项.content)
    })
    事务()
    总数 += 缺失.length
    if (缺失.length < 200) break
  }
  return 总数
}

/** 按当前全文重建全部概念索引：先清空旧索引，再逐块重写，返回写入的块数 */
export function 重建概念索引(): number {
  const 库 = 连接()
  const 全部 = 库.prepare('SELECT id, content FROM 知识库表').all() as { id: number; content: string }[]
  const 事务 = 库.transaction(() => {
    库.prepare('DELETE FROM 知识概念表').run()
    for (const 项 of 全部) 写入概念索引(库, 项.id, 项.content)
  })
  事务()
  return 全部.length
}

let 已确保概念索引 = false

function 确保概念索引(): void {
  if (已确保概念索引) return
  已确保概念索引 = true
  try {
    回填概念索引()
  } catch {
    // 索引失败时检索仍可退回 FTS/LIKE，不阻断对话
  }
}

/** 常用近义词组：查询命中任一词时扩展为 OR，作为 FTS 的补充召回 */
const 同义词组: string[][] = [
  ['总结', '摘要', '提炼', '概括', '归纳'],
  ['删除', '移除', '去掉', '清除'],
  ['创建', '新建', '新增', '建立', '添加'],
  ['搜索', '查找', '检索', '查询'],
  ['错误', '报错', '失败', '异常', '故障', '问题'],
  ['文件', '文档', '资料', '文章'],
  ['备份', '存档', '留存'],
  ['翻译', '英译', '汉译', '转译'],
  ['计划', '规划', '待办', '安排'],
  ['修改', '编辑', '改写', '调整'],
  ['对比', '比较', '对照'],
  ['解释', '说明', '讲解', '分析']
]

/** 把查询拆成有意义的 token（连续汉字/英文单词/数字），用于同义词扩展 */
function 拆分查询(查询: string): string[] {
  const 匹配 = 查询.match(/[一-龥]+|[a-zA-Z0-9]+/g) ?? []
  return 匹配.map((项) => 项.trim()).filter(Boolean)
}

/** 为每个 token 补全同义词，拼成 FTS5 OR 表达式；词加双引号避免语法问题 */
function 构造Match(查询: string): string {
  const tokens = 拆分查询(查询)
  const 扩展 = new Set<string>()
  for (const token of tokens) {
    扩展.add(token)
    for (const 组 of 同义词组) {
      if (组.some((词) => token.includes(词) || 词.includes(token))) {
        for (const 词 of 组) 扩展.add(词)
      }
    }
  }
  return Array.from(扩展)
    .map((词) => `"${词.replace(/"/g, '""')}"`)
    .join(' OR ')
}

interface 集合限定 {
  集合们: Set<string>
  ids: Set<number>
}

/** 解析对话召回限定；未指定、空数组或“全部”返回 null，不限定集合 */
function 解析集合限定(集合?: string | string[]): 集合限定 | null {
  const 原始 = Array.isArray(集合) ? 集合 : [集合]
  const 规范们 = Array.from(new Set(原始.map((项) => String(项 || '').trim()).filter(Boolean)))
  if (规范们.length === 0 || 规范们.includes('全部')) return null
  const 库 = 连接()
  const 行 = 库
    .prepare(`SELECT id FROM 知识库表 WHERE collection IN (${规范们.map(() => '?').join(',')})`)
    .all(...规范们) as { id: number }[]
  return { 集合们: new Set(规范们), ids: new Set(行.map((项) => Number(项.id))) }
}

/** 读取一批块并合并 FTS / 概念倒排候选 */
function 候选块(
  查询: string,
  上限: number,
  限定: 集合限定 | null = null
): Map<number, { fts: boolean; like: boolean }> {
  const 库 = 连接()
  const 候选 = new Map<number, { fts: boolean; like: boolean }>()
  const 加入 = (id: number, 来源: 'fts' | 'like') => {
    if (限定 && !限定.ids.has(Number(id))) return
    const 旧 = 候选.get(id) || { fts: false, like: false }
    旧[来源] = true
    候选.set(id, 旧)
  }
  const 倍数 = 限定 ? 12 : 4

  const fts查询 = (match: string, 条数: number) => {
    const 命中 = 限定
      ? (库
          .prepare(
            `SELECT 知识库检索.rowid AS id
             FROM 知识库检索 JOIN 知识库表 b ON b.id = 知识库检索.rowid
             WHERE 知识库检索 MATCH ? AND b.collection IN (${Array.from(限定.集合们).map(() => '?').join(',')})
             ORDER BY bm25(知识库检索) LIMIT ?`
          )
          .all(match, ...Array.from(限定.集合们), 条数) as { id: number }[])
      : (库
          .prepare('SELECT rowid AS id FROM 知识库检索 WHERE 知识库检索 MATCH ? ORDER BY bm25(知识库检索) LIMIT ?')
          .all(match, 条数) as { id: number }[])
    for (const { id } of 命中) 加入(Number(id), 'fts')
  }

  const match = 构造Match(查询)
  if (match) {
    try {
      fts查询(match, 上限 * 倍数)
    } catch {
      try {
        fts查询('"' + 查询.replace(/"/g, '""') + '"', 上限 * 倍数)
      } catch {
        // FTS 语法异常时交给 LIKE 和概念索引
      }
    }
  }

  try {
    const 模糊 = 限定
      ? (库
          .prepare(`SELECT id FROM 知识库表 WHERE (content LIKE ? OR title LIKE ?) AND collection IN (${Array.from(限定.集合们).map(() => '?').join(',')}) LIMIT ?`)
          .all(`%${查询}%`, `%${查询}%`, ...Array.from(限定.集合们), 上限 * 倍数) as { id: number }[])
      : (库
          .prepare('SELECT id FROM 知识库表 WHERE content LIKE ? OR title LIKE ? LIMIT ?')
          .all(`%${查询}%`, `%${查询}%`, 上限 * 倍数) as { id: number }[])
    for (const { id } of 模糊) 加入(Number(id), 'like')
  } catch {
    // 忽略
  }

  const 概念 = 查询概念键(查询)
  if (概念.length > 0) {
    try {
      const 占位 = 概念.map(() => '?').join(',')
      const 命中 = 库
        .prepare(
          `SELECT chunk_id AS id, SUM(weight) AS 分
           FROM 知识概念表
           WHERE concept IN (${占位}) AND concept <> ?
           GROUP BY chunk_id
           ORDER BY 分 DESC
           LIMIT ?`
        )
        .all(...概念, 概念标记, 上限 * 倍数 * 2) as { id: number; 分: number }[]
      for (const { id } of 命中) 加入(Number(id), 'like')
    } catch {
      // 忽略
    }
  }

  // 小资料库直接补全候选，避免词典没覆盖到的改写完全漏掉；限定集合时只补该集合
  if (候选.size < 上限 * 2) {
    try {
      const 总量 = 限定 ? 限定.ids.size : Number((库.prepare('SELECT COUNT(*) AS n FROM 知识库表').get() as { n: number } | undefined)?.n || 0)
      if (总量 <= 2000) {
        const 全部 = 限定
          ? (库
              .prepare(`SELECT id FROM 知识库表 WHERE collection IN (${Array.from(限定.集合们).map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 2000`)
              .all(...Array.from(限定.集合们)) as { id: number }[])
          : (库.prepare('SELECT id FROM 知识库表 ORDER BY created_at DESC LIMIT 2000').all() as { id: number }[])
        for (const { id } of 全部) 加入(Number(id), 'like')
      }
    } catch {
      // 忽略
    }
  }

  return 候选
}

/** 混合检索：概念语义向量 + 字符相似 + FTS 命中 + 标题/来源加权；集合参数只限定召回范围 */
export function 检索知识库(查询: string, 上限 = 4, 集合?: string | string[]): 知识片段[] {
  const 词 = String(查询 || '').trim()
  if (!词) return []
  const 条数 = Math.max(1, Math.min(50, Math.floor(上限 || 4)))
  const 限定 = 解析集合限定(集合)
  if (限定 && 限定.ids.size === 0) return []
  确保概念索引()
  const 库 = 连接()
  const 候选 = 候选块(词, 条数, 限定)
  if (候选.size === 0) return []

  const 查询向量 = 概念向量(词)
  const 结果: Array<{ 片段: 知识片段; 得分: number }> = []

  for (const id of 候选.keys()) {
    const 行 = 库.prepare('SELECT id, title, source, collection, content FROM 知识库表 WHERE id = ?').get(id) as
      | { id: number; title: string; source: string; collection: string; content: string }
      | undefined
    if (!行) continue
    if (限定 && !限定.ids.has(行.id)) continue

    const 全文 = `${行.title}\n${行.source}\n${行.content}`
    const 语义 = 向量余弦(查询向量, 概念向量(全文))
    const 标题语义 = 向量余弦(查询向量, 概念向量(行.title))
    const 字面 = 文本相似度(词, 全文)
    const 标题命中 = 行.title.toLowerCase().includes(词.toLowerCase()) ? 1 : 0
    const 来源命中 = 行.source && 行.source.toLowerCase().includes(词.toLowerCase()) ? 1 : 0
    const fts命中 = 候选.get(id)?.fts ? 1 : 0
    const 得分 = 语义 * 0.55 + 标题语义 * 0.15 + 字面 * 0.2 + fts命中 * 0.08 + 标题命中 * 0.12 + 来源命中 * 0.05
    if (得分 < 0.08) continue
    结果.push({
      片段: { id: 行.id, title: 行.title, source: 行.source, content: 行.content, score: Number(得分.toFixed(4)) },
      得分
    })
  }

  return 结果
    .sort((甲, 乙) => 乙.得分 - 甲.得分)
    .slice(0, 条数)
    .map((项) => 项.片段)
}
