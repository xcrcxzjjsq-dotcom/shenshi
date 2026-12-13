/**
 * 任务完成前的确定性验证器。
 *
 * 不判断“答案好不好”，只判断“结论有没有证据、边界有没有被遵守”。
 * 任何必达项失败都会留下验证结果，但不直接改写任务状态；由代理循环决定如何向用户呈现。
 */
import { 取任务 } from '../数据层/任务仓库'
import fs from 'node:fs'
import type { 任务运行记录 } from '../../共享/类型'
import type {
  认知验证检查,
  认知验证结果,
  认知证据
} from '../../共享/认知'
import { 读取认知证据, 保存认知验证 } from './证据'

function 文本(值: unknown, 上限: number): string {
  return String(值 ?? '').trim().slice(0, 上限)
}

function 含任一(值: string, 词: string[]): boolean {
  const 低 = 值.toLowerCase()
  return 词.some((项) => 低.includes(项.toLowerCase()))
}

function 证据摘要(证据: 认知证据[]): string {
  return 证据
    .slice(-4)
    .map((项) => `${项.来源}：${项.摘要 || 项.引用 || '无摘要'}`)
    .join('；')
    .slice(0, 600)
}

function 像路径(值: string): boolean {
  return /[\\/]/.test(值) || /\.(docx|xlsx|pptx|pdf|txt|md|json|csv|png|jpe?g|gif|webp|zip|html?|tsx?|jsx?|py|rs|go|java|cpp|c|h|css|scss|vue|svelte|ya?ml|toml|ini|log)$/i.test(值)
}

/** 从验收标准里抽取明确的路径；没有具体路径时返回空数组，表示只要求有可读产物 */
function 提取验收路径(内容: string): string[] {
  const 候选: string[] = []
  for (const 匹配 of 内容.matchAll(/[「“"`]([^」”"`]+)[」”"`]/g)) 候选.push(匹配[1])
  for (const 匹配 of 内容.matchAll(/(?:[A-Za-z]:[\\/]|\/)[^\s，。；、）)】]+/g)) 候选.push(匹配[0])
  for (const 匹配 of 内容.matchAll(/[\w\u4e00-\u9fa5.-]+\.(?:docx|xlsx|pptx|pdf|txt|md|json|csv|png|jpe?g|gif|webp|zip|html?|tsx?|jsx?|py|rs|go|java|cpp|c|h|css|scss|vue|svelte|ya?ml|toml|ini|log)/gi)) 候选.push(匹配[0])
  const 结果: string[] = []
  const 已见 = new Set<string>()
  for (const 项 of 候选) {
    const 值 = 项.trim().replace(/[，。；、）)】]+$/, '')
    if (!值 || !像路径(值)) continue
    const 键 = process.platform === 'win32' ? 值.toLowerCase() : 值
    if (已见.has(键)) continue
    已见.add(键)
    结果.push(值)
  }
  return 结果
}

function 产物可读(路径: string): { ok: boolean; 原因?: string } {
  try {
    const 信息 = fs.statSync(路径)
    if (!信息.isFile()) return { ok: false, 原因: '不是文件' }
    if (信息.size <= 0) return { ok: false, 原因: '文件为空' }
    const 句柄 = fs.openSync(路径, 'r')
    try {
      fs.readSync(句柄, Buffer.alloc(1), 0, 1, 0)
    } finally {
      fs.closeSync(句柄)
    }
    return { ok: true }
  } catch (错误) {
    return { ok: false, 原因: 错误 instanceof Error ? 错误.message : String(错误) }
  }
}

/** 文件验收只认产物表里的真实文件：存在、非空、可读；标准里写了具体路径时还要能对上 */
function 文件验收(内容: string, 产物: { path: string }[]): { 通过: boolean; 说明: string } {
  if (产物.length === 0) return { 通过: false, 说明: '产物表为空：工具没有声明产物，或产物登记失败' }
  const 期望 = 提取验收路径(内容)
  const 候选 = 期望.length
    ? 产物.filter((产) => {
        const 路径 = String(产.path || '').toLowerCase()
        return 期望.some((项) => {
          const 目标 = 项.toLowerCase()
          return 路径 === 目标 || 路径.endsWith(目标) || 目标.endsWith(路径)
        })
      })
    : 产物
  if (候选.length === 0) return { 通过: false, 说明: `产物中找不到验收要求的路径：${期望.join('、')}`.slice(0, 400) }
  const 失败: string[] = []
  for (const 产 of 候选) {
    const 读 = 产物可读(产.path)
    if (读.ok) return { 通过: true, 说明: `已验证产物真实存在且可读：${产.path}` }
    失败.push(`${产.path}（${读.原因 || '不可读'}）`)
  }
  return { 通过: false, 说明: `验收要求的产物不可读：${失败.slice(0, 3).join('；')}`.slice(0, 400) }
}

export function 验证任务(input: {
  runId: string
  回答: string
  任务?: 任务运行记录 | null
}): 认知验证结果 {
  const runId = 文本(input.runId, 120)
  const 回答 = 文本(input.回答, 20_000)
  const 任务 = input.任务 ?? (runId ? 取任务(runId) : null)
  const 全部证据 = runId ? 读取认知证据(runId, 300) : []
  // 回答本身不是外部证据，不计入工具/产物证据数
  const 证据 = 全部证据.filter((项) => 项.类型 !== '回答')
  const 检查: 认知验证检查[] = []

  const 添加 = (名称: string, 通过: boolean, 必达: boolean, 说明: string, 证据id?: string) => {
    检查.push({ 名称, 通过, 必达, 说明: 文本(说明, 500), 证据id })
  }

  添加('有可交付回答', 回答.length >= 8, true, 回答.length >= 8 ? `回答 ${回答.length} 字` : '回答为空或过短')

  const 合同 = 任务?.contract || null
  const 步骤 = 任务?.steps || []
  const 产物 = 任务?.artifacts || []
  const 工具步骤 = 步骤.filter((项) => 文本(项.tool, 80))
  const 失败步骤 = 步骤.filter(
    (项) => ['失败', '已失败', 'error'].includes(文本(项.status, 20)) && !项.拒绝
  )
  const 被拒步骤 = 步骤.filter((项) => 项.拒绝)
  const 计划未完成 = (任务?.plan || []).filter((项) => 项.状态 === 'pending' || 项.状态 === 'in_progress')

  if (任务) {
    添加(
      '工具步骤无失败',
      失败步骤.length === 0,
      true,
      失败步骤.length === 0 ? `工具步骤 ${工具步骤.length} 个，无失败` : `有 ${失败步骤.length} 个失败步骤`
    )
    if (被拒步骤.length > 0) {
      添加(
        '被拒绝步骤单独记账',
        true,
        false,
        `${被拒步骤.length} 个步骤被沙箱或用户拒绝，未执行；不计入工具失败`
      )
    }
    添加(
      '计划已收束',
      计划未完成.length === 0,
      true,
      计划未完成.length === 0 ? '计划项全部完成' : `仍有 ${计划未完成.length} 个计划项未完成`
    )
    if (工具步骤.length > 0) {
      const 成功证据 = 证据.filter((项) => 项.成功)
      if (成功证据.length > 0) {
        添加(
          '工具结果有证据',
          true,
          true,
          成功证据.length > 0
            ? `证据 ${成功证据.length} 条：${证据摘要(成功证据)}`
            : '执行了工具但没有留下可追溯结果'
        )
      } else if (被拒步骤.length > 0 && 被拒步骤.length >= 工具步骤.length) {
        // 全部工具步骤都被沙箱/用户拒绝：没有执行动作，也没有成功证据。
        // 这不能算“工具失败”，但必须留下提示项，不能把未执行伪装成已验证。
        添加('工具结果有证据', false, false, '工具步骤均被拒绝，没有执行成功证据')
      } else {
        添加('工具结果有证据', false, true, '执行了工具但没有留下可追溯结果')
      }
    }
    if (产物.length > 0) {
      添加(
        '产物已登记',
        true,
        true,
        `登记产物 ${产物.length} 个：${产物.slice(0, 3).map((项) => 项.path).join('；')}`.slice(0, 500)
      )
    }
  }

  const 验收 = 合同?.验收标准 || []
  for (const 项 of 验收.slice(0, 12)) {
    const 内容 = 文本(项.内容, 300)
    const 全 = `${内容}\n${回答}\n${步骤.map((步) => `${步.title} ${步.tool} ${步.input} ${步.result}`).join('\n')}\n${证据摘要(证据)}`
    let 通过 = false
    let 文件说明 = ''
    if (项.类型 === '文件') {
      const 检 = 文件验收(内容, 产物)
      通过 = 检.通过
      文件说明 = 检.说明
    } else if (项.类型 === '测试') {
      通过 = 含任一(全, ['test', '测试', 'spec', '回归', '通过'])
    } else if (项.类型 === '命令') {
      通过 = 含任一(全, ['命令', 'command', '执行', '退出码', 'exit'])
    } else if (项.类型 === '页面') {
      const 页面步骤 = 步骤.some((步) =>
        含任一(`${步.title} ${步.tool} ${步.result}`, ['页面', '网页', '浏览器', 'browser', 'fetch_url', 'web_fetch', '截图'])
      )
      通过 =
        证据.some((证) => 证.类型 === '页面') ||
        (页面步骤 && 证据.some((证) => 证.成功)) ||
        含任一(全, ['页面', 'http://', 'https://', '截图'])
    } else if (项.类型 === '用户确认') {
      // 没有真实确认记录时不能假装通过
      通过 = 含任一(全, ['用户确认', '已确认', '确认通过'])
    } else {
      通过 = 回答.length >= 8
    }
    添加(
      `验收：${项.类型}`,
      通过,
      项.必达,
      文件说明 ? `${内容 || `合同要求 ${项.类型}`}（${文件说明}）` : 内容 || `合同要求 ${项.类型}`
    )
  }

  // 没有合同但有工具时，至少要求证据链闭合
  if (!合同 && 工具步骤.length > 0 && 证据.length === 0) {
    添加('证据链闭合', false, true, '有工具步骤但没有证据记录')
  }

  const 必达失败 = 检查.filter((项) => 项.必达 && !项.通过)
  const 非必达失败 = 检查.filter((项) => !项.必达 && !项.通过)
  const 通过 = 必达失败.length === 0
  const 分数 = Math.max(
    0,
    Math.min(100, 100 - 必达失败.length * 24 - 非必达失败.length * 6)
  )
  const 说明 = 通过
    ? 非必达失败.length > 0
      ? `必达项通过；${非必达失败.length} 个提示项未通过：${非必达失败.map((项) => 项.名称).join('、')}`
      : '全部检查通过'
    : `未通过：${必达失败.map((项) => `${项.名称}（${项.说明}）`).join('；')}`

  const 结果: 认知验证结果 = {
    runId,
    通过,
    分数,
    检查,
    证据数: 证据.length,
    说明,
    创建时间: Date.now()
  }
  if (runId) 保存认知验证(结果)
  return 结果
}

/** 给用户看的短提示；不把内部检查全量倒进正文。 */
export function 验证提示(结果: 认知验证结果): string {
  if (结果.通过) return ''
  return `验证提示：${结果.说明}`
}
