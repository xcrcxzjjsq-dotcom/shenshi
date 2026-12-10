import { 检查绝对禁止, 评估命令风险, 是系统配置查询 } from './安全'
import { 系统信息工具 } from './系统信息'
import type { 工具上下文, 工具结果 } from './类型'
import type { 智能体命令沙箱 } from '../../共享/智能体'
import { 取数字, 取文本 } from './类型'
import { 取能力, 取能力模块 } from '../内核/能力'

const 审计链 = 取能力模块<typeof import('../数据层/审计链')>('数据层.审计链', '工具')
const { 追加审计 } = 审计链


// 设置能力经内核派发，调用方 '工具'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '工具')

// 沙箱能力：运行期经内核派发，调用方名与沙箱清单的「允许调用方」对齐。
// typeof import 只用来拿签名，编译后不留任何运行时依赖。
const 运行沙箱命令 = 取能力<typeof import('../沙箱/进程沙箱').运行沙箱命令>('沙箱.运行命令', '工具')

const 输出上限 = 20000
const 缓冲上限字节 = 输出上限 * 4

/** 只对需要联网的常见包管理/抓取命令放开出口，其余命令仍在无网沙箱里跑 */
function 命令需要联网(命令: string): boolean {
  return /\b(npm|pnpm|yarn|npx|git|pip|pip3|curl|wget|Invoke-WebRequest|iwr|go|cargo|dotnet)\b/i.test(命令)
}

function 截断(文本: string, 上限 = 输出上限): string {
  if (文本.length <= 上限) return 文本
  return 文本.slice(0, 上限) + `\n……（输出过长，已截断，原始长度 ${文本.length} 字符）`
}

/**
 * 命令输出解码：中文 Windows 的 cmd / 部分 PowerShell 输出是 GBK（代码页 936），
 * 直接按 UTF-8 解码会满屏“������”，模型还会据此误判“目录名乱码”。
 * 先按 UTF-8 解，出现替换字符再按 GB18030 解一次。
 */
function 解码命令输出(缓冲: Buffer): string {
  const utf8 = 缓冲.toString('utf-8')
  if (!utf8.includes('\uFFFD')) return utf8
  try {
    const gb = new TextDecoder('gb18030').decode(缓冲)
    if (gb && !gb.includes('\uFFFD')) return gb
  } catch {
    // 运行环境不支持 gb18030 时保持 UTF-8 结果
  }
  return utf8
}

/** AppContainer 路径：启动器负责 Job/ACL/超时，这里只做输出格式化与中文错误收敛。 */
async function 运行沙箱命令包装(
  命令: string,
  超时毫秒: number,
  工作目录: string,
  允许互联网: boolean,
  安装目录: string,
  输出字符上限 = 输出上限,
  缓冲字节上限 = 缓冲上限字节,
  signal?: AbortSignal
): Promise<工具结果> {
  const 开始 = Date.now()
  const 结果 = await 运行沙箱命令(命令, 工作目录, 超时毫秒, 允许互联网, 安装目录, 缓冲字节上限, signal)
  const 耗时 = ((Date.now() - 开始) / 1000).toFixed(1)
  const 沙箱事实 = (
    退出码: number | null,
    超时: boolean,
    强制终止: boolean
  ): 智能体命令沙箱 => ({
    命令,
    是否沙箱: true,
    AppContainer: 'XiaoM.Sandbox',
    退出码,
    超时,
    强制终止
  })
  if (结果.启动失败) return { ok: false, sandbox: 沙箱事实(null, false, false), content: 结果.启动失败 }
  if (结果.中止) {
    return {
      ok: false,
      sandbox: 沙箱事实(null, true, true),
      content: `❌ 命令已被用户停止，AppContainer Job 已终止（耗时 ${耗时}s）\n命令：${命令}`
    }
  }

  const 标准输出 = 结果.标准输出.length ? 解码命令输出(结果.标准输出) : ''
  const 标准错误 = 结果.标准错误.length ? 解码命令输出(结果.标准错误) : ''
  const 输出段 = [
    标准输出.trim() ? `标准输出：\n${截断(标准输出.trim(), 输出字符上限)}` : '标准输出：（空）',
    标准错误.trim() ? `标准错误：\n${截断(标准错误.trim(), 输出字符上限)}` : ''
  ]
    .filter(Boolean)
    .join('\n\n')

  if (结果.超时 || 结果.代码 === 124) {
    return {
      ok: false,
      sandbox: 沙箱事实(typeof 结果.代码 === 'number' ? 结果.代码 : null, true, true),
      content: `❌ 命令执行超时（${超时毫秒 / 1000}s），AppContainer Job 已终止\n耗时：${耗时}s\n\n${输出段}`
    }
  }

  const 成功 = 结果.代码 === 0
  return {
    ok: 成功,
    sandbox: 沙箱事实(typeof 结果.代码 === 'number' ? 结果.代码 : null, false, false),
    content: `${成功 ? '✅' : '❌'} 命令执行${成功 ? '成功' : '失败'}（退出码 ${结果.代码 ?? '未知'}，耗时 ${耗时}s）\n命令：${命令}\n\n${输出段}`
  }
}

/** 以工作目录为起点执行 shell 命令；必须经 AppContainer/Job 沙箱，启动器缺失时失败关闭 */
export async function 执行命令(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 命令 = 取文本(参数, 'command', true).trim()
  if (!命令) return { ok: false, content: '❌ 命令不能为空' }
  const 硬 = 检查绝对禁止(命令)
  if (硬) return { ok: false, content: `⛔ 命令被硬拒绝：${硬}` }
  // WMI/CIM 在 AppContainer 内通常拿不到权限；电脑配置类只读查询直接用固定工具，避免失败后反复重试
  if (是系统配置查询(命令)) {
    const 结果 = await 系统信息工具({}, ctx)
    return {
      ...结果,
      content: `${结果.content}\n\n（原命令是只读系统配置查询，已由“系统检测”工具一次完成，未启动 shell）`
    }
  }
  const 安装目录 = String(ctx.安装目录 || '').trim()
  if (!安装目录) {
    return { ok: false, content: '⛔ 执行沙箱未就绪：缺少安装目录，命令未执行。请从完整安装包或源码目录启动。' }
  }
  if (ctx.signal?.aborted) return { ok: false, content: '⛔ 命令已被用户停止，未执行' }
  const 超时毫秒 = Math.max(1000, 取数字(参数, 'timeoutMs', 10 * 60 * 1000))
  const 缓冲字节上限 = 64 * 1024 * 1024
  const 输出字符上限 = Math.max(2000, Math.floor(缓冲字节上限 / 4))
  const 风险 = 评估命令风险(命令)
  if (风险.原因.length) {
    追加审计({
      类型: '规则判定',
      主体: ctx.conversationId || '系统',
      动作: '执行命令-风险提示',
      目标: 命令.slice(0, 400),
      结果: 风险.等级,
      摘要: { 原因: 风险.原因 }
    })
  }
  return 运行沙箱命令包装(
    命令,
    超时毫秒,
    ctx.工作目录,
    命令需要联网(命令),
    安装目录,
    输出字符上限,
    缓冲字节上限,
    ctx.signal
  )
}

