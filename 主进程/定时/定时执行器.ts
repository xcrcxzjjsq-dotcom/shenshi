import { 取能力, 取能力模块 } from '../内核/能力'


import type { 消息负载 } from '../模型中枢/传输'

const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '定时')
const { 一次性对话 } = 模型客户端
import { 运行对话, 停止生成 } from '../模型/代理循环'
import { 工具定义, 获取可用工具定义, 是只读工具 } from '../工具/注册'
import { 发送分类通知 } from '../系统通知'
import type { 定时任务, 定时调度观测 } from '../../共享/类型'
import { 取定时任务, 尝试标记运行中, 完成定时运行, 取到期任务, 续定时任务租约, 定时租约续期间隔, 记录定时运行 } from './定时仓库'
import { 同步单条后台任务 } from './Windows计划任务'

const 消息仓库 = 取能力模块<typeof import('../数据层/消息仓库')>('数据层.消息仓库', '定时')
const { 追加消息, 列出消息 } = 消息仓库
const 会话仓库 = 取能力模块<typeof import('../数据层/会话仓库')>('数据层.会话仓库', '定时')
const { 新建会话 } = 会话仓库

// 设置能力经内核派发，调用方 '定时'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '定时')

const 调度观测: 定时调度观测 = {
  已启动: false,
  运行中: false,
  扫描次数: 0,
  最近扫描: 0,
  下次扫描: 0,
  最近错误: '',
  最近任务: '',
  最近结果: '',
  最近到期数: 0
}

export function 读取定时调度观测(): 定时调度观测 {
  return { ...调度观测 }
}

/** 定时任务默认只聊天、只读；只有任务显式选择「工作区工具」才允许写当前工作区 */
function 标题(任务: 定时任务): string {
  return `定时 · ${任务.标题}`.slice(0, 60)
}

function 通知(任务: 定时任务, ok: boolean, 摘要: string): void {
  try {
    发送分类通知('信息', ok ? `定时任务完成：${任务.标题}` : `定时任务失败：${任务.标题}`, 摘要.slice(0, 300))
  } catch {
    // 通知不可用不影响任务结果
  }
}

function 最后回答(会话id: string): string {
  const 消息 = 列出消息(会话id)
  const 最后 = [...消息].reverse().find((项) => 项.role === 'assistant' && String(项.content || '').trim())
  return String(最后?.content || '').trim()
}

async function 直接对话(任务: 定时任务): Promise<{ ok: boolean; 摘要: string; 会话id: string }> {
  const 会话 = 新建会话(标题(任务))
  追加消息({
    conversationId: 会话.id,
    role: 'user',
    content: `〔定时任务 ${任务.标题}〕\n${任务.提示词}`
  })
  const 设置 = 读取设置()
  const 消息: 消息负载[] = [
    {
      role: 'system',
      content:
        '你是神识的定时执行器。直接完成用户交代的定时任务，给出可执行、可阅读的结果；' +
        '不知道的事实要说明不知道，不要编造。当前没有可用工具，不要声称已经操作文件或网页。'
    },
    { role: 'user', content: 任务.提示词 }
  ]
  const 文本 = await 一次性对话(设置, 消息, { maxTokens: 4096, 超时毫秒: 180_000 })
  追加消息({ conversationId: 会话.id, role: 'assistant', content: 文本 || '（模型没有返回内容）' })
  return { ok: Boolean(文本.trim()), 摘要: 文本.trim() || '模型没有返回内容', 会话id: 会话.id }
}

/** 定时任务显式开启「工作区工具」时才放行的写入类工具；删除、命令、桌面、MCP、自改造一律不给 */
const 工作区写入工具 = new Set([
  'write_file',
  'append_file',
  'coding_write',
  'coding_patch',
  'coding_patch_many',
  'create_directory',
  'copy_file',
  'move_file'
])

function 内置只读白名单(): string[] {
  const 内置 = new Set(工具定义.map((项) => 项.function.name))
  return 获取可用工具定义()
    .map((项) => 项.function.name)
    .filter((名称) => 内置.has(名称) && 是只读工具(名称))
}

function 无人值守工具白名单(能力: 定时任务['能力']): string[] {
  const 只读 = 内置只读白名单()
  if (能力 !== '工作区工具') return 只读
  return 获取可用工具定义()
    .map((项) => 项.function.name)
    .filter((名称) => 只读.includes(名称) || 工作区写入工具.has(名称))
}

async function 代理执行(任务: 定时任务): Promise<{ ok: boolean; 摘要: string; 会话id: string }> {
  const 会话 = 新建会话(标题(任务))
  const 允许工作区写入 = 任务.能力 === '工作区工具'
  let 运行错误 = ''
  const 超时 = setTimeout(() => {
    try {
      停止生成(会话.id)
    } catch {
      // 会话已结束时忽略
    }
  }, 20 * 60_000)
  try {
    await 运行对话(
      { conversationId: 会话.id, text: `〔定时任务 ${任务.标题}〕\n${任务.提示词}`, attachments: [] },
      {
        工具白名单: 无人值守工具白名单(任务.能力),
        执行场景: '定时任务',
        允许工作区写入,
        错误回调: (信息) => {
          运行错误 = 信息
        }
      }
    )
  } finally {
    clearTimeout(超时)
  }
  const 文本 = 最后回答(会话.id)
  if (!文本.trim() && 运行错误) return { ok: false, 摘要: 运行错误, 会话id: 会话.id }
  return { ok: Boolean(文本.trim()), 摘要: 文本 || '模型没有返回内容', 会话id: 会话.id }
}

/**
 * 执行一条定时任务。
 * - 手动=true 时不推进计划，只记录这次结果；用于“立即运行”按钮。
 * - 自动执行完成后把下一条 Windows 计划任务刷新到新的下次时间。
 */
export async function 执行定时任务(
  id: string,
  选项: { 手动?: boolean; 来源?: '前台' | '后台' } = {}
): Promise<{ ok: boolean; message: string; 会话id: string }> {
  const 任务 = 取定时任务(id)
  if (!任务) return { ok: false, message: '定时任务不存在', 会话id: '' }
  const 开始 = Date.now()
  调度观测.最近任务 = 任务.标题
  调度观测.最近结果 = ''
  // 不先看 last_status：租约失效的“运行中”也要允许原子接管；活跃租约会拒绝重复触发。
  if (!尝试标记运行中(任务.id)) {
    return { ok: false, message: '这条任务正在另一处执行，已跳过重复触发', 会话id: 任务.会话id }
  }
  // 长任务执行期间持续续租；前台/常驻看到活跃租约就不会把它误判为遗留。
  const 租约续期 = setInterval(() => {
    try {
      续定时任务租约(任务.id)
    } catch {
      // 租约续期失败不阻断任务
    }
  }, 定时租约续期间隔)
  let 结果: { ok: boolean; 摘要: string; 会话id: string }
  try {
    结果 = 任务.能力 === '对话' ? await 直接对话(任务) : await 代理执行(任务)
  } catch (错误) {
    结果 = {
      ok: false,
      摘要: `执行失败：${错误 instanceof Error ? 错误.message : String(错误)}`,
      会话id: ''
    }
  } finally {
    clearInterval(租约续期)
  }
  const 完成 = 完成定时运行(任务.id, {
    ok: 结果.ok,
    说明: 结果.摘要,
    会话id: 结果.会话id,
    手动: 选项.手动
  })
  记录定时运行(任务.id, {
    状态: 结果.ok ? '成功' : '失败',
    来源: 选项.手动 ? '手动' : '自动',
    耗时毫秒: Date.now() - 开始,
    摘要: 结果.摘要,
    会话id: 结果.会话id
  })
  // 成功或失败都刷新计划；失败不能让一次任务永久停摆
  if (!选项.手动 && 完成) {
    try {
      await 同步单条后台任务(完成.id)
    } catch {
      // Windows 计划任务刷新失败不改变本次执行结果，界面会在下次保存时再试
    }
  }
  通知(任务, 结果.ok, 结果.摘要)
  调度观测.最近结果 = `${结果.ok ? '成功' : '失败'}：${结果.摘要}`.slice(0, 300)
  return {
    ok: 结果.ok,
    message: 结果.ok ? `已完成：${结果.摘要.slice(0, 160)}` : 结果.摘要,
    会话id: 结果.会话id
  }
}

/** 前台调度：每 30 秒检查一次到点任务；串行执行，避免多个任务同时抢模型 */
export function 启动定时调度(): () => void {
  let 运行 = false
  let 停止 = false
  调度观测.已启动 = true
  const 扫描 = async (): Promise<void> => {
    if (运行 || 停止) return
    运行 = true
    调度观测.运行中 = true
    调度观测.最近扫描 = Date.now()
    try {
      const 到期 = 取到期任务()
      调度观测.最近到期数 = 到期.length
      for (const 任务 of 到期) {
        if (停止) break
        await 执行定时任务(任务.id, { 来源: '前台' })
      }
      调度观测.最近错误 = ''
    } catch (错误) {
      // 单轮异常不能让调度器退出；把原因留在观测里
      调度观测.最近错误 = String(错误 instanceof Error ? 错误.message : 错误).slice(0, 300)
    } finally {
      运行 = false
      调度观测.运行中 = false
      调度观测.扫描次数 += 1
      调度观测.下次扫描 = 停止 ? 0 : Date.now() + 30_000
    }
  }
  const 定时器 = setInterval(() => void 扫描(), 30_000)
  setTimeout(() => void 扫描(), 1_500)
  return () => {
    停止 = true
    调度观测.已启动 = false
    调度观测.运行中 = false
    调度观测.下次扫描 = 0
    clearInterval(定时器)
  }
}
