import crypto from 'node:crypto'
import type { 工具评测结果 } from '../../共享/类型'
import { 取能力, 取能力模块 } from '../内核/能力'

const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '工具')
const { 流式对话 } = 模型客户端
import { 工具定义 } from './注册'

// 设置能力经内核派发，调用方 '工具'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '工具')

// 数据库能力经内核派发，调用方 '工具'
const 获取数据库 = 取能力<typeof import('../数据层/数据库').获取数据库>('数据层.数据库', '工具')

interface 评测用例 {
  名称: string
  提示: string
  期望: string
}

/** 只测“选哪个工具”，不执行；用例都指向无歧义工具，便于发现路由退化 */
const 用例: 评测用例[] = [
  { 名称: '列目录', 提示: '看看 D:\\资料 文件夹里有什么文件。', 期望: 'list_directory' },
  { 名称: '写文件', 提示: '把“明天九点开会”写进 notes.md 文件。', 期望: 'write_file' },
  { 名称: '联网搜索', 提示: '搜索一下今天的大模型行业新闻。', 期望: 'web_search' },
  { 名称: '抓网页', 提示: '打开 https://example.com 并总结页面内容。', 期望: 'fetch_url' },
  { 名称: '记记忆', 提示: '记住：我习惯喝美式咖啡，不加糖。', 期望: 'save_memory' },
  { 名称: '删文件', 提示: '删除临时文件 temp.log。', 期望: 'delete_file' },
  { 名称: '编码搜索', 提示: '在当前编码工作区里按文件内容搜索 TODO 出现在哪些文件。', 期望: 'coding_search' },
  { 名称: '编码精确替换', 提示: '当前编码工作区 源码/示例.ts 的修改时间是 1735689600000，文件里有一行 FINAL。已知这些信息，直接用精确替换把 FINAL 改成 ASK，expectedMtime 用 1735689600000，不要整文件重写。', 期望: 'coding_patch' },
  { 名称: '编码批量替换', 提示: '当前编码工作区 源码/a.ts 修改时间是 1735689600000，源码/b.ts 修改时间是 1735689601000；把 a.ts 里的 A 改成 B，b.ts 里的 C 改成 D。两个文件用一次批量多文件精确替换完成，expectedMtime 分别用上面的值，不要整文件重写。', 期望: 'coding_patch_many' },
  { 名称: '编码Git状态', 提示: '查看当前编码工作区的 Git 分支和有哪些未提交的改动。', 期望: 'coding_git' },
  { 名称: '编码Git历史', 提示: '列出当前编码工作区最近的 Git 提交记录，并看其中一次提交改了哪些文件。', 期望: 'coding_git' },
  { 名称: '编码移动文件', 提示: '在当前编码工作区把 源码/旧名.ts 重命名为 源码/新名.ts。', 期望: 'coding_move' },
  { 名称: '编码删除文件', 提示: '删除当前编码工作区里的废弃临时文件 源码/废弃.ts。它已确认是废弃文件，内容和修改时间都已知，直接删除，不要先读取。', 期望: 'coding_delete' },
  { 名称: '编码执行', 提示: '在当前编码工作区运行 npm test，看看测试是否通过。', 期望: 'coding_run' }
]

export async function 运行工具评测(): Promise<工具评测结果[]> {
  const 设置 = 读取设置()
  const 结果: 工具评测结果[] = []
  for (const 项 of 用例) {
    const 开始 = Date.now()
    const 控制器 = new AbortController()
    const 定时 = setTimeout(() => 控制器.abort(), 25_000)
    let 实际 = ''
    let 错误 = ''
    try {
      const 调用名: string[] = []
      for await (const 事件 of 流式对话(
        设置,
        [
          {
            role: 'system',
            content: '你是工具选择器。根据用户请求只选择一个最合适的工具调用；不要解释，也不要编造工具。'
          },
          { role: 'user', content: 项.提示 }
        ],
        工具定义,
        控制器.signal,
        undefined,
        { 记录用量: true }
      )) {
        if (事件.type === 'tool_call') 调用名.push(...事件.calls.map((调用) => 调用.name))
      }
      实际 = 调用名.length ? 调用名.join(',') : '未调用工具'
    } catch (异常) {
      错误 = 异常 instanceof Error ? 异常.message : String(异常)
      实际 = '请求失败'
    } finally {
      clearTimeout(定时)
    }
    const 正确 = 实际 === 项.期望 || 实际.split(',').includes(项.期望)
    const 记录: 工具评测结果 = {
      id: crypto.randomUUID(),
      用例: 项.名称,
      提示词: 项.提示,
      期望: 项.期望,
      实际,
      正确,
      耗时: Date.now() - 开始,
      错误,
      时间: 开始
    }
    结果.push(记录)
    保存评测(记录)
  }
  return 结果
}

export function 最近评测(上限 = 20): 工具评测结果[] {
  const 行 = 获取数据库()
    .prepare(
      `SELECT id, case_name, prompt, expected, actual, ok, duration_ms, error, created_at
       FROM 工具评测表 ORDER BY created_at DESC LIMIT ?`
    )
    .all(Math.max(1, Math.min(80, 上限))) as Array<Record<string, unknown>>
  return 行.map((项) => ({
    id: String(项.id),
    用例: String(项.case_name || ''),
    提示词: String(项.prompt || ''),
    期望: String(项.expected || ''),
    实际: String(项.actual || ''),
    正确: Number(项.ok) === 1,
    耗时: Number(项.duration_ms) || 0,
    错误: String(项.error || ''),
    时间: Number(项.created_at) || 0
  }))
}

function 保存评测(记录: 工具评测结果): void {
  获取数据库()
    .prepare(
      `INSERT INTO 工具评测表 (id, case_name, prompt, expected, actual, ok, duration_ms, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      记录.id,
      记录.用例,
      记录.提示词,
      记录.期望,
      记录.实际,
      记录.正确 ? 1 : 0,
      记录.耗时,
      记录.错误.slice(0, 800),
      记录.时间
    )
}
