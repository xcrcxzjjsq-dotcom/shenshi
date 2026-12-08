/**
 * 技能运行器：按 DAG 分层执行「工具 / 模型 / 分支」节点。
 *
 * - 工具节点仍走统一 执行工具 入口，写任务步骤与工具审计；
 * - 同一 DAG 层的独立只读工具并行执行，写/执行/模型/分支保持顺序；
 * - 模型节点只做一次非流式调用，提示词支持 {{输入}}/{{上一步}}/{{步骤-id}}；
 * - 分支节点判断依赖结果，未命中时跳过其下游，不把整条任务判失败；
 * - 影子模式只执行只读工具，写/执行/网络节点不产生影子流量。
 */
import type { 认知技能, 认知技能运行结果, 认知技能步骤 } from '../../共享/认知'
import type { 工具上下文, 工具产物 } from '../工具/类型'
import { 执行工具 } from '../工具/注册'
import { 一次性对话, 流式对话 } from '../模型/客户端'
import { 读取设置 } from '../数据层/设置仓库'
import { 开始任务, 开始步骤, 结束步骤, 结束任务, 记录工具产物 } from '../数据层/任务仓库'
import { 增加技能运行, 增加技能影子, 取技能, 列出技能 } from './仓库'
import { 取步骤类型, 分支命中, 替换模板, 校验技能图 } from './技能图'

async function 限时<T>(任务: Promise<T>, 毫秒: number, 标签: string): Promise<T> {
  if (!Number.isFinite(毫秒) || 毫秒 <= 0) return 任务
  return new Promise<T>((解决, 拒绝) => {
    const 计时 = setTimeout(() => 拒绝(new Error(`${标签}超时（${毫秒}ms）`)), 毫秒)
    任务.then(
      (值) => {
        clearTimeout(计时)
        解决(值)
      },
      (错误) => {
        clearTimeout(计时)
        拒绝(错误)
      }
    )
  })
}

async function 执行节点(
  步骤: 认知技能步骤,
  输入: string,
  上一步: string,
  结果表: Record<string, string>,
  上下文: 工具上下文,
  影子: boolean
): Promise<{ ok: boolean; 内容: string; 跳过下游?: boolean; 产物?: 工具产物[]; 参数文本?: string }> {
  const 类型 = 取步骤类型(步骤)
  if (类型 === '分支') {
    const 命中 = 分支命中(步骤, 结果表)
    return {
      ok: true,
      内容: 命中 ? '分支条件命中' : '分支条件未命中，跳过下游',
      跳过下游: !命中
    }
  }
  if (类型 === '模型') {
    if (影子) return { ok: true, 内容: '模型节点：影子模式跳过调用' }
    const 提示 = 替换模板(String(步骤.提示 || ''), 输入, 上一步, 结果表).trim()
    if (!提示) return { ok: false, 内容: '模型节点没有提示词' }
    let 文本 = ''
    if (步骤.模型) {
      // 指定模型时走流式入口；事件只取正文，忽略思考与工具事件。
      for await (const 事件 of 流式对话(
        上下文.设置,
        [{ role: 'user', content: 提示 }],
        [],
        undefined,
        undefined,
        { 记录用量: true, 模型id: 步骤.模型, 空闲超时毫秒: 120_000 }
      )) {
        if (事件.type === 'content') 文本 += 事件.text
      }
    } else {
      文本 = await 一次性对话(
        上下文.设置,
        [{ role: 'user', content: 提示 }],
        { temperature: 0.2, maxTokens: 1200, 用途: '通用', 记录用量: true }
      )
    }
    if (!String(文本 || '').trim()) return { ok: false, 内容: '模型节点没有返回正文' }
    return { ok: true, 内容: String(文本 || '').slice(0, 4000) }
  }

  const 实际参数 = 替换模板(步骤.参数, 输入, 上一步, 结果表)
  const 重试数 = Number(步骤.重试)
  const 尝试 = 步骤.副作用 === '只读' ? Math.max(1, Math.min(3, Number.isFinite(重试数) ? 重试数 + 1 : 1)) : 1
  let 最后 = ''
  for (let 次 = 0; 次 < 尝试; 次 += 1) {
    try {
      const 结果 = await 限时(
        执行工具(步骤.工具, 实际参数, 上下文),
        Number(步骤.超时毫秒) || 120_000,
        `工具 ${步骤.工具}`
      )
      if (结果.ok) {
        return {
          ok: true,
          内容: 结果.content,
          产物: 结果.artifacts,
          参数文本: 实际参数
        }
      }
      最后 = 结果.content
    } catch (错误) {
      最后 = 错误 instanceof Error ? 错误.message : String(错误)
    }
  }
  return { ok: false, 内容: 最后.slice(0, 1200) }
}

export async function 运行技能(id: string, 输入 = ''): Promise<认知技能运行结果> {
  return 运行内部(id, 输入, false)
}

/** 只读影子：不改变技能状态，只积累影子样本；含写/执行/网络步骤时明确跳过执行。 */
export async function 运行技能影子(id: string, 输入 = ''): Promise<认知技能运行结果> {
  return 运行内部(id, 输入, true)
}

async function 运行内部(id: string, 输入: string, 影子: boolean): Promise<认知技能运行结果> {
  const 技能 = 取技能(id)
  if (!技能) throw new Error('技能不存在')
  if (!影子 && 技能.状态 !== '生效') throw new Error('只有「生效」状态的技能可以运行')
  if (影子 && 技能.状态 === '停用') throw new Error('停用技能不能做影子验证')
  if (!技能.可执行) throw new Error('该技能包含当前不可用的工具或参数，不能自动执行')
  if (技能.步骤.length === 0) throw new Error('技能没有可执行步骤')
  const 图 = 校验技能图(技能.步骤)
  if (!图.ok) throw new Error(`技能 DAG 不合法：${图.错误.join('；')}`)

  if (影子) {
    const 有副作用 = 技能.步骤.some((步骤) => {
      const 类型 = 取步骤类型(步骤)
      return 类型 === '工具' && 步骤.副作用 !== '只读'
    })
    if (有副作用) {
      return {
        ok: true,
        message: '包含写/执行/网络步骤，未执行影子流量；保留人工影子门',
        影子: true
      }
    }
  }

  const 设置 = 读取设置()
  const 任务 = 开始任务({
    conversationId: 影子 ? '认知影子' : '认知技能',
    goal: `${影子 ? '影子验证' : '运行'}技能：${技能.名称}`,
    model: '',
    source: 影子 ? '技能影子' : '技能',
    orchestrationId: 技能.id
  })
  const 上下文: 工具上下文 = {
    conversationId: 影子 ? '认知影子' : '认知技能',
    runId: 任务.id,
    设置,
    工作目录: 技能.工作目录 || 设置.workingDir || process.cwd(),
    权限: '高权限',
    请求确认: async () => true
  }
  const 结果表: Record<string, string> = {}
  const 状态 = new Map<string, 'pending' | 'ok' | 'failed' | 'skipped'>()
  const 跳过 = new Set<string>()
  for (const 步骤 of 技能.步骤) 状态.set(步骤.id, 'pending')
  const 下游 = new Map<string, string[]>()
  for (const 步骤 of 技能.步骤) {
    下游.set(步骤.id, [])
  }
  for (const 步骤 of 技能.步骤) {
    for (const 依赖 of 步骤.依赖 || []) {
      if (下游.has(依赖)) 下游.get(依赖)?.push(步骤.id)
    }
  }
  const 开始 = Date.now()
  let 执行数 = 0

  try {
    for (const 层 of 图.层) {
      const 层步骤 = 层
        .map((id值) => 技能.步骤.find((项) => 项.id === id值))
        .filter((项): 项 is 认知技能步骤 => Boolean(项))
      const 可并行 =
        层步骤.length > 1 &&
        层步骤.every((项) => {
          if (取步骤类型(项) !== '工具' || 项.副作用 !== '只读') return false
          return (项.依赖 || []).every((依赖id) => 状态.get(依赖id) === 'ok')
        })
      if (可并行) {
        // 同一 DAG 层内的独立只读工具真正并行；写/执行/模型/分支仍按原顺序走。
        const 批次 = 层步骤.map((步骤) => {
          const 记录 = 开始步骤({
            runId: 任务.id,
            seq: 执行数 + 1,
            title: 步骤.名称,
            tool: 步骤.工具,
            input: 步骤.参数 || '{}'
          })
          执行数 += 1
          const 依赖 = 步骤.依赖 || []
          const 上一步 = 依赖.length ? String(结果表[依赖[依赖.length - 1]] || '') : ''
          return { 步骤, 记录, 上一步 }
        })
        const 结果们 = await Promise.all(
          批次.map(async (项) => {
            try {
              return await 执行节点(项.步骤, 输入, 项.上一步, 结果表, 上下文, 影子)
            } catch (错误) {
              return { ok: false, 内容: 错误 instanceof Error ? 错误.message : String(错误) }
            }
          })
        )
        let 失败项: { 步骤: 认知技能步骤; 记录: { id: string }; 内容: string } | null = null
        for (let 序 = 0; 序 < 批次.length; 序 += 1) {
          const { 步骤, 记录 } = 批次[序]
          const 结果 = 结果们[序]
          if (!结果.ok) {
            结束步骤({ id: 记录.id, ok: false, error: 结果.内容 })
            状态.set(步骤.id, 'failed')
            失败项 = { 步骤, 记录, 内容: 结果.内容 }
            continue
          }
          记录工具产物({
            runId: 任务.id,
            stepId: 记录.id,
            工具: 步骤.工具,
            参数文本: 结果.参数文本 || 步骤.参数 || '{}',
            结果: { ok: true, content: 结果.内容, artifacts: 结果.产物 },
            工作目录: 上下文.工作目录,
            编码根: 上下文.编码根
          })
          结束步骤({ id: 记录.id, ok: true, result: 结果.内容.slice(0, 1200) })
          结果表[步骤.id] = 结果.内容
          状态.set(步骤.id, 'ok')
        }
        if (失败项) {
          结束任务(任务.id, '失败', `技能「${技能.名称}」在步骤「${失败项.步骤.名称}」失败：${失败项.内容.slice(0, 500)}`)
          if (影子) 增加技能影子(技能.id, false)
          else 增加技能运行(技能.id, false)
          return {
            ok: false,
            message: `技能执行失败：${失败项.内容.slice(0, 500)}`,
            runId: 任务.id,
            影子
          }
        }
        continue
      }
      for (const id值 of 层) {
        const 步骤 = 技能.步骤.find((项) => 项.id === id值)
        if (!步骤) continue
        const 依赖 = 步骤.依赖 || []
        if (依赖.some((项) => 状态.get(项) === 'failed')) {
          状态.set(步骤.id, 'skipped')
          continue
        }
        if (依赖.some((项) => 跳过.has(项))) {
          状态.set(步骤.id, 'skipped')
          跳过.add(步骤.id)
          for (const 下游id of 下游.get(步骤.id) || []) 跳过.add(下游id)
          continue
        }
        const 记录 = 开始步骤({
          runId: 任务.id,
          seq: 执行数 + 1,
          title: 步骤.名称,
          tool: 取步骤类型(步骤) === '工具' ? 步骤.工具 : 取步骤类型(步骤),
          input: 步骤.参数 || '{}'
        })
        执行数 += 1
        const 上一步 = 依赖.length ? String(结果表[依赖[依赖.length - 1]] || '') : ''
        let 结果: { ok: boolean; 内容: string; 跳过下游?: boolean; 产物?: 工具产物[]; 参数文本?: string }
        try {
          结果 = await 执行节点(步骤, 输入, 上一步, 结果表, 上下文, 影子)
        } catch (错误) {
          结果 = { ok: false, 内容: 错误 instanceof Error ? 错误.message : String(错误) }
        }
        if (!结果.ok) {
          结束步骤({ id: 记录.id, ok: false, error: 结果.内容 })
          状态.set(步骤.id, 'failed')
          结束任务(任务.id, '失败', `技能「${技能.名称}」在步骤「${步骤.名称}」失败：${结果.内容.slice(0, 500)}`)
          if (影子) 增加技能影子(技能.id, false)
          else 增加技能运行(技能.id, false)
          return {
            ok: false,
            message: `技能执行失败：${结果.内容.slice(0, 500)}`,
            runId: 任务.id,
            影子
          }
        }
        记录工具产物({
          runId: 任务.id,
          stepId: 记录.id,
          工具: 步骤.工具,
          参数文本: 结果.参数文本 || 步骤.参数 || '{}',
          结果: { ok: true, content: 结果.内容, artifacts: 结果.产物 },
          工作目录: 上下文.工作目录,
          编码根: 上下文.编码根
        })
        结束步骤({ id: 记录.id, ok: true, result: 结果.内容.slice(0, 1200) })
        结果表[步骤.id] = 结果.内容
        状态.set(步骤.id, 'ok')
        if (结果.跳过下游) {
          跳过.add(步骤.id)
          for (const 下游id of 下游.get(步骤.id) || []) 跳过.add(下游id)
        }
      }
    }
    const 跳过数 = Array.from(状态.values()).filter((值) => 值 === 'skipped').length
    结束任务(
      任务.id,
      '成功',
      `技能「${技能.名称}」${影子 ? '影子验证' : '执行'}成功，${执行数} 步${跳过数 ? `，跳过 ${跳过数} 步` : ''}，耗时 ${Math.round((Date.now() - 开始) / 1000)} 秒`
    )
    if (影子) 增加技能影子(技能.id, true)
    else 增加技能运行(技能.id, true)
    return {
      ok: true,
      message: `技能「${技能.名称}」${影子 ? '影子验证' : '执行'}成功${跳过数 ? `，分支跳过 ${跳过数} 步` : ''}`,
      runId: 任务.id,
      影子
    }
  } catch (错误) {
    const 文本 = 错误 instanceof Error ? 错误.message : String(错误)
    结束任务(任务.id, '失败', `技能执行异常：${文本.slice(0, 500)}`)
    if (影子) 增加技能影子(技能.id, false)
    else 增加技能运行(技能.id, false)
    return { ok: false, message: `技能执行异常：${文本}`, runId: 任务.id, 影子 }
  }
}

function 词集(文本: string): Set<string> {
  return new Set(
    String(文本 || '')
      .toLowerCase()
      .split(/[^a-z0-9\u4e00-\u9fa5]+/)
      .map((项) => 项.trim())
      .filter((项) => 项.length >= 2)
  )
}

/**
 * 自动影子流量：成功任务结束后，给匹配的「影子」技能补只读样本。
 * 只跑全部为只读工具的技能，最多补 3 个样本，不改变技能状态。
 */
export async function 跑匹配影子技能(目标: string): Promise<number> {
  const 目标词 = 词集(目标)
  if (目标词.size === 0) return 0
  let 跑数 = 0
  for (const 技能 of 列出技能(80)) {
    if (技能.状态 !== '影子' || !技能.可执行) continue
    const 样本 = 技能.统计.影子样本数 || 0
    if (样本 >= 3) continue
    const 触发词 = 词集(技能.触发.join(' '))
    const 命中 = Array.from(目标词).some((词) => 触发词.has(词))
    if (!命中) continue
    const 含副作用 = 技能.步骤.some((步骤) => {
      const 类型 = 取步骤类型(步骤)
      return 类型 === '工具' && 步骤.副作用 !== '只读'
    })
    if (含副作用) continue
    await 运行技能影子(技能.id, 目标)
    跑数 += 1
  }
  return 跑数
}

