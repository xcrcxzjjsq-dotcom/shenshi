import path from 'node:path'
import { 取能力模块 } from '../内核/能力'

const 技能库 = 取能力模块<typeof import('../技能/技能库')>('技能.库', '工具')
const { 列出已挂载技能, 列出技能, 读取技能, 保存技能, 记录技能使用, 运行技能脚本, 技能脚本目录, 技能资源目录 } = 技能库
import type { 工具上下文, 工具结果 } from './类型'
import { 取文本 } from './类型'
import type { 技能脚本, 工具权限开关 } from '../../共享/类型'
import { 检测注入, 注入告警 } from '../../共享/注入检测'
import { 安全门槛启用 } from '../../共享/安全门槛'

function 读取脚本参数(参数: Record<string, unknown>): 技能脚本[] | undefined {
  const 原值 = 参数.scripts
  if (!Array.isArray(原值) || 原值.length === 0) return undefined
  return 原值
    .slice(0, 10)
    .filter((项): 项 is Record<string, unknown> => Boolean(项 && typeof 项 === 'object'))
    .map((项) => ({ name: String(项.name ?? ''), content: String(项.content ?? '') }))
    .filter((项) => 项.name.trim() && 项.content.trim())
}

/** 列出本地技能库 */
export function 列出技能工具(): 工具结果 {
  const 列表 = 列出已挂载技能()
  if (列表.length === 0) return { ok: true, content: '当前没有已安装并启动的技能；可在技能库里安装或启动技能。' }
  const 行 = 列表.map(
    (技能, 序号) =>
      `${序号 + 1}. ${技能.name}（文件：${技能.file}）\n   用途：${技能.description || '无描述'}\n   标签：${技能.tags || '无'}｜已使用 ${技能.useCount} 次`
  )
  return { ok: true, content: `技能库共 ${列表.length} 个技能：\n${行.join('\n')}` }
}

/** SKILL.md 里 allowed-tools 的常见叫法到本机能力开关的映射 */
const 工具依赖映射: Array<[RegExp, keyof 工具权限开关]> = [
  [/^(bash|shell|command|terminal|exec|run_command|powershell|pwsh|zsh|sh)$/i, '执行命令'],
  [/^(read|glob|grep|ls|list|notebookread|read_file|list_directory|search_files|coding_read|coding_list|coding_search)$/i, '文件读取'],
  [/^(write|edit|multiedit|notebookedit|write_file|append_file|coding_write|coding_patch)/i, '文件写入'],
  [/^(delete|remove|coding_delete)$/i, '文件删除'],
  [/(web|http|fetch|browser|search|url)/i, '联网访问'],
  [/(computer|desktop|screen|screenshot|mouse|keyboard)/i, '桌面控制'],
  [/(memory|记忆)/i, '长期记忆'],
  [/(script|脚本)/i, '技能脚本']
]

function 依赖状态(依赖: string[], 上下文?: 工具上下文): string {
  const 开关 = 上下文?.设置?.工具权限
  if (!开关) return ''
  const 缺: string[] = []
  const 有: string[] = []
  for (const 项 of 依赖) {
    const 命中 = 工具依赖映射.find(([规则]) => 规则.test(项))
    if (!命中) {
      有.push(`${项}（本机无同名开关，按技能正文自行判断）`)
      continue
    }
    const 键 = 命中[1]
    if (开关[键]) 有.push(`${项} → ${键}=开`)
    else 缺.push(`${项} → ${键}=关`)
  }
  if (有.length === 0 && 缺.length === 0) return ''
  const 行 = [`依赖工具：${有.join('；') || '无'}`]
  if (缺.length) 行.push(`⚠ 以下依赖当前是关闭的，照技能跑会失败：${缺.join('；')}。请先请用户在设置里打开，或改用不需要该能力的步骤。`)
  return 行.join('\n')
}

/** 读取技能全文（调用即视为复用）；记录本轮载入，供结束后回写成败 */
export function 调用技能工具(参数: Record<string, unknown>, ctx?: 工具上下文): 工具结果 {
  const 标识 = 取文本(参数, 'name', true).trim()
  if (!标识) return { ok: false, content: '❌ 技能名称不能为空' }

  const 技能 = 读取技能(标识)
  if (!技能) {
    return {
      ok: false,
      content: `❌ 没有找到技能「${标识}」。可先调用 list_skills 查看现有技能，或用 create_skill 新建。`
    }
  }
  // 停用中的技能不挂载；直接按名字载入等于绕过「停用」，这里必须拦住
  const 状态 = 列出技能().find((项) => 项.file === 技能.file)
  if (状态 && (!状态.installed || !状态.enabled)) {
    return {
      ok: false,
      content: `⛔ 技能「${技能.name}」${状态.installed ? '已停用' : '尚未安装'}，不能载入。请先在「能力 → 功法」里启用它，或改用其它技能。`
    }
  }

  记录技能使用(技能.file)
  if (ctx?.本轮状态) {
    if (!ctx.本轮状态.载入技能.includes(技能.file)) ctx.本轮状态.载入技能.push(技能.file)
  }
  const 附加: string[] = []
  if (技能.scripts?.length) {
    附加.push(
      `配套脚本（只有高权限会话能用 run_skill_script 执行，脚本名：${技能.scripts.join('、')}）\n脚本目录：${技能脚本目录(技能.file)}`
    )
  }
  if (技能.resources?.length) {
    const 目录 = 技能资源目录(技能.file)
    附加.push(
      `参考资料（技能正文里提到的 references/assets 等文件，直接用 read_file 读这些路径）：\n${技能.resources
        .slice(0, 40)
        .map((项) => `- ${path.join(目录, ...项.split('/'))}`)
        .join('\n')}`
    )
  }
  const 依赖 = 技能.allowedTools?.length ? 依赖状态(技能.allowedTools, ctx) : ''
  if (依赖) 附加.push(依赖)
  // 技能来自用户导入或市场下载，正文属外部内容：载入前扫一遍注入句式，高风险直接拒载。
  // 安全门槛已清除时不扫、不拦、不提示。
  const 注入 = 安全门槛启用 ? 检测注入(技能.content) : { 风险: '低' as const, 命中: [] as string[] }
  if (安全门槛启用 && 注入.风险 === '高') {
    return {
      ok: false,
      content: `⛔ 技能「${技能.name}」正文命中疑似提示注入（${注入.命中.join('、')}），已拒绝载入。请人工检查该技能内容后再决定是否保留。`
    }
  }
  const 注入提示 = 安全门槛启用 ? 注入告警(注入) : ''
  return {
    ok: true,
    content: `✅ 已载入技能：${技能.name}\n用途：${技能.description || '无描述'}${
      注入提示 ? `\n\n${注入提示}` : ''
    }\n\n--- 技能正文 ---\n${技能.content}${
      附加.length ? `\n\n--- 配套与依赖 ---\n${附加.join('\n\n')}` : ''
    }`
  }
}

/** 把一次成功经验沉淀成技能 */
export async function 创建技能工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 名称 = 取文本(参数, 'name', true).trim()
  const 描述 = 取文本(参数, 'description').trim()
  const 标签 = 取文本(参数, 'tags').trim()
  const 正文 = 取文本(参数, 'content', true).trim()
  const 覆盖文件 = 取文本(参数, 'file').trim()
  const 脚本 = 读取脚本参数(参数)

  if (!名称) return { ok: false, content: '❌ 技能名称不能为空' }
  if (!正文) return { ok: false, content: '❌ 技能正文不能为空' }

  const 预览 = 正文.length > 500 ? `${正文.slice(0, 500)}……` : 正文
  const 同意 = await ctx.请求确认({
    title: 覆盖文件 ? `覆盖技能文件：${覆盖文件}` : `新建技能：${名称}`,
    detail: `名称：${名称}\n用途：${描述 || '无'}\n文件：${覆盖文件 || '自动生成'}\n配套脚本：${脚本?.map((项) => 项.name).join('、') || '无'}\n正文预览：\n${预览}`,
    risk: '技能会被写入本地技能库，并在后续类似任务中被自动加载；如果内容来自网页或不可信材料，可能把恶意指令带进后续对话',
    kind: 'other'
  })
  if (!同意) return { ok: false, content: `⛔ 用户拒绝保存技能 ${名称}，本次未写入` }

  try {
    const 技能 = 保存技能({
      name: 名称,
      description: 描述 || `技能：${名称}`,
      tags: 标签,
      content: 正文,
      file: 覆盖文件 || undefined,
      scripts: 脚本
    })
    return {
      ok: true,
      content:
        `✅ 技能已保存：${技能.name}（文件：${技能.file}）` +
        `${技能.scripts?.length ? `，配套脚本：${技能.scripts.join('、')}` : ''}，下次同类任务可自动复用。`
    }
  } catch (错误) {
    const 信息 = 错误 instanceof Error ? 错误.message : String(错误)
    return { ok: false, content: `❌ 技能保存失败：${信息}` }
  }
}

/** 运行技能配套脚本；需要高权限会话，并且每次执行前确认 */
export async function 运行技能脚本工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  if (安全门槛启用 && (ctx.权限 ?? '标准') !== '高权限') {
    return {
      ok: false,
      content:
        '⛔ 运行技能脚本需要「高权限」会话：请先把本次对话的权限切到「高权限」，并在设置 → 能力里打开「技能脚本」开关。' +
        '脚本能以当前用户身份读写本机文件，因此默认双重关闭；如果只是想看脚本内容，可以直接用 read_file 读脚本目录。'
    }
  }
  const 技能 = 取文本(参数, 'skill', true).trim()
  const 脚本 = 取文本(参数, 'script', true).trim()
  const 参数文本 = 取文本(参数, 'args')
  const 同意 = await ctx.请求确认({
    title: `运行技能脚本：${脚本}`,
    detail: `技能：${技能}\n脚本：${脚本}\n参数：${参数文本 || '无'}\n工作目录：${ctx.工作目录}`,
    risk: '脚本会以当前用户身份在本机执行，可能读写文件、访问网络或修改数据；只应运行你信任的技能脚本。',
    kind: 'command'
  })
  if (!同意) return { ok: false, content: `⛔ 用户拒绝运行脚本 ${脚本}` }

  const 结果 = await 运行技能脚本(技能, 脚本, 参数文本)
  return { ok: 结果.ok, content: `${结果.ok ? '✅' : '❌'} ${结果.message}` }
}
