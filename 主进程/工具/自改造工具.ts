import { 取文本 } from './类型'
import type { 工具上下文, 工具结果 } from './类型'
import { 取能力, 取能力模块 } from '../内核/能力'
import { 安全门槛启用 } from '../../共享/安全门槛'

const 自改造版本库 = 取能力模块<typeof import('../自改造/版本库')>('自改造.版本库', '工具')
const {
  开始改造,
  取活动版本,
  结束改造,
  列出改造版本,
  回滚改造版本,
  校验改造版本,
  源码根目录,
  源码不可用原因,
  允许路径列表
} = 自改造版本库

// 设置能力经内核派发，调用方 '工具'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '工具')

function 检查高权限(ctx: 工具上下文): string {
  // 安全门槛已清除：不再要求高权限会话。
  if (!安全门槛启用) return ''
  if ((ctx.权限 ?? '标准') !== '高权限') {
    return '⛔ 自我改造需要「高权限」会话。请先在对话窗口右上角把 AI 权限切换为「高权限」。'
  }
  return ''
}

/** 开始一次源码改造：先快照，再允许 write_file 写白名单内的源码 */
export async function 开始改造工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 权限问题 = 检查高权限(ctx)
  if (权限问题) return { ok: false, content: 权限问题 }

  const 设置 = 读取设置()
  if (安全门槛启用 && !设置.工具权限.自我改造) {
    return { ok: false, content: '⛔ 「自我改造源码」能力已关闭，不能创建源码快照。可在 设置 → 安全 → 工具能力 中打开。' }
  }
  const 不可用 = 源码不可用原因(设置)
  if (不可用) return { ok: false, content: `⛔ ${不可用}` }

  const 已活动 = 取活动版本(ctx.conversationId)
  if (已活动) {
    return {
      ok: true,
      content: `ℹ️ 当前会话已有改造版本 ${已活动}。请直接 write_file 写源码，完成后调用 validate_self_modification。`
    }
  }

  const 原因 = 取文本(参数, 'reason') || 'AI 主动改造神识源码'
  if (安全门槛启用 && 设置.selfModifyRequireApproval) {
    const 同意 = await ctx.请求确认({
      title: '开始 AI 自我改造',
      detail:
        `源码目录：${源码根目录(设置)}\n` +
        `允许路径：\n${允许路径列表(设置).join('\n')}\n\n` +
        `原因：${原因}\n\n` +
        '神识 会先为白名单内的源码创建完整快照，再允许 AI 写入。',
      risk: 'AI 将能够修改神识自身源码。改动会先进入版本库，校验失败可自动回滚，但源码仍可能被写入错误内容。',
      kind: 'other'
    })
    if (!同意) return { ok: false, content: '⛔ 用户拒绝开始自我改造' }
  }

  const 版本 = 开始改造(ctx.conversationId, 原因)
  return {
    ok: true,
    content:
      `✅ 已创建改造版本 ${版本.id}，快照 ${版本.files.length} 个源码文件。\n` +
      `源码目录：${源码根目录(设置)}\n` +
      '现在可以用 write_file 写相对源码根的路径（例如 主进程/工具/注册.ts）。\n' +
      '改完后必须调用 validate_self_modification；校验失败且开启自动回滚时会恢复快照。'
  }
}

/** 校验：运行 npm run typecheck 与 npm run build，失败按设置自动回滚 */
export async function 校验改造工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 权限问题 = 检查高权限(ctx)
  if (权限问题) return { ok: false, content: 权限问题 }
  const 指定 = 取文本(参数, 'version')
  const id = 指定 || 取活动版本(ctx.conversationId)
  if (!id) return { ok: false, content: '❌ 当前会话没有进行中的改造版本，请先调用 begin_self_modification' }

  const 结果 = await 校验改造版本(id)
  结束改造(ctx.conversationId)
  return {
    ok: 结果.ok,
    content: `${结果.ok ? '✅ 校验通过' : '❌ 校验失败'}（版本 ${id}）\n\n${结果.message}`
  }
}

/** 回滚到指定版本；不传版本时回滚当前会话的活动版本 */
export async function 回滚改造工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 权限问题 = 检查高权限(ctx)
  if (权限问题) return { ok: false, content: 权限问题 }
  const 指定 = 取文本(参数, 'version')
  const id = 指定 || 取活动版本(ctx.conversationId)
  if (!id) return { ok: false, content: '❌ 没有可回滚的版本；请传 version，或先开始一次改造' }
  const 结果 = 回滚改造版本(id)
  结束改造(ctx.conversationId)
  return { ok: 结果.ok, content: `${结果.ok ? '✅' : '❌'} ${结果.message}` }
}

export function 列出版本工具(): 工具结果 {
  const 列表 = 列出改造版本()
  if (列表.length === 0) return { ok: true, content: '当前没有改造版本' }
  const 文本 = 列表
    .map(
      (版本) =>
        `- ${版本.id}｜${版本.status}｜${版本.files.length} 文件｜${版本.reason}` +
        (版本.message ? `\n  校验：${版本.message.split('\n')[0]}` : '')
    )
    .join('\n')
  return { ok: true, content: `共 ${列表.length} 个改造版本：\n${文本}` }
}
