import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import fs from 'node:fs'
import { 读取编码概览, 读取编码文件 } from './工作区'
import { 解析受限路径, 规范化路径 } from '../工具/安全'
import type {
  编码Git状态,
  编码Git变更,
  编码Git差异,
  编码Git提交,
  编码Git历史,
  编码Git提交文件,
  编码Git提交详情,
  编码Git分支,
  编码Git分支列表,
  编码Git提交结果,
  操作结果
} from '../../共享/类型'

const 执行Git = promisify(execFile)
const 最大差异字符 = 120000
const 最大输出字节 = 4 * 1024 * 1024
const 超时毫秒 = 15000

/** 找 Git 可执行文件：优先环境变量，其次 PATH 中的 git，再查 Windows 常见安装位置 */
function 查找Git(): string {
  const 指定 = String(process.env.GIT_EXE ?? '').trim()
  if (指定) return 指定
  const 候选 = [
    path.join(String(process.env.ProgramFiles ?? ''), 'Git', 'cmd', 'git.exe'),
    path.join(String(process.env['ProgramFiles(x86)'] ?? ''), 'Git', 'cmd', 'git.exe'),
    path.join(String(process.env.LOCALAPPDATA ?? ''), 'Programs', 'Git', 'cmd', 'git.exe')
  ].filter(Boolean)
  for (const 项 of 候选) {
    try {
      if (fs.existsSync(项)) return 项
    } catch {
      // 继续尝试下一个路径
    }
  }
  return 'git'
}

const Git可执行 = 查找Git()

interface Git结果 {
  ok: boolean
  out: string
  err: string
  code: number | null
}

async function 运行Git(根: string, 参数: string[]): Promise<Git结果> {
  try {
    const { stdout, stderr } = await 执行Git(Git可执行, ['-c', 'core.quotePath=false', ...参数], {
      cwd: 根,
      encoding: 'utf8',
      timeout: 超时毫秒,
      maxBuffer: 最大输出字节,
      windowsHide: true
    })
    return { ok: true, out: String(stdout ?? ''), err: String(stderr ?? ''), code: 0 }
  } catch (错误) {
    const 细节 = 错误 as NodeJS.ErrnoException & { stdout?: string; stderr?: string; killed?: boolean; code?: number | string }
    if (细节.code === 'ENOENT') throw new Error('未找到 git 命令，请先安装 Git for Windows 并加入 PATH')
    if (细节.killed) throw new Error(`Git 命令超过 ${Math.round(超时毫秒 / 1000)} 秒未返回，已停止`)
    if (细节.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      throw new Error('Git 输出超过 4 MB，已停止；请缩小查看范围或改用 coding_run 查看摘要')
    }
    return {
      ok: false,
      out: String(细节.stdout ?? ''),
      err: String(细节.stderr ?? 细节.message ?? ''),
      code: typeof 细节.code === 'number' ? 细节.code : null
    }
  }
}

function 同一路径(甲: string, 乙: string): boolean {
  return path.resolve(甲).toLowerCase() === path.resolve(乙).toLowerCase()
}

async function 取Git根(): Promise<{ 工作区: string; 仓库: string; 分支: string; 上游: string; 领先: number; 落后: number }> {
  const 概览 = 读取编码概览()
  if (!概览.已选择) throw new Error('尚未选择编码工作区。请先在侧栏「编码 / 本机文件夹编辑」里选择一个本地 Git 仓库根目录')
  const 工作区 = 概览.根目录
  const 检查 = await 运行Git(工作区, ['rev-parse', '--is-inside-work-tree'])
  if (!检查.ok || 检查.out.trim() !== 'true') {
    throw new Error('当前编码工作区不在 Git 仓库内；请选择仓库根目录后再查看 Git 状态')
  }
  const 根结果 = await 运行Git(工作区, ['rev-parse', '--show-toplevel'])
  if (!根结果.ok) throw new Error(根结果.err.trim() || '无法定位 Git 仓库根目录')
  const 仓库 = 规范化路径(根结果.out.trim())
  if (!同一路径(工作区, 仓库)) {
    throw new Error(`当前编码工作区是仓库的子目录，Git 仓库根在 ${仓库}；请把编码工作区切换为仓库根目录，避免读取工作区外路径`)
  }
  const 分支结果 = await 运行Git(工作区, ['symbolic-ref', '--short', 'HEAD'])
  const 分支 = 分支结果.ok ? 分支结果.out.trim() : 'HEAD（分离）'
  const 上游结果 = await 运行Git(工作区, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'])
  const 上游 = 上游结果.ok ? 上游结果.out.trim() : ''
  let 领先 = 0
  let 落后 = 0
  if (上游) {
    const 计数 = await 运行Git(工作区, ['rev-list', '--left-right', '--count', '@{u}...HEAD'])
    if (计数.ok) {
      const 段 = 计数.out.trim().split(/\s+/).map((项) => Number(项))
      if (段.length >= 2 && Number.isFinite(段[0]) && Number.isFinite(段[1])) {
        落后 = 段[0]
        领先 = 段[1]
      }
    }
  }
  return { 工作区, 仓库, 分支, 上游, 领先, 落后 }
}

function 状态文字(暂存: string, 工作区: string): string {
  if (暂存 === '?' && 工作区 === '?') return '未跟踪'
  if (暂存 === '!' && 工作区 === '!') return '已忽略'
  const 说明 = (代码: string): string => {
    if (代码 === 'M') return '修改'
    if (代码 === 'A') return '新增'
    if (代码 === 'D') return '删除'
    if (代码 === 'R') return '重命名'
    if (代码 === 'C') return '复制'
    if (代码 === 'U') return '冲突'
    if (代码 === 'T') return '类型变更'
    return ''
  }
  const 段: string[] = []
  if (暂存 !== ' ' && 暂存 !== '?') 段.push(`暂存${说明(暂存) || 暂存}`)
  if (工作区 !== ' ' && 工作区 !== '?') 段.push(`工作区${说明(工作区) || 工作区}`)
  return 段.join(' / ') || '变更'
}

export async function 读取编码Git状态(): Promise<编码Git状态> {
  const 根 = await 取Git根()
  const 状态 = await 运行Git(根.工作区, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])
  if (!状态.ok) throw new Error(状态.err.trim() || '读取 Git 状态失败')
  const 令牌 = 状态.out.split('\0')
  const 变更: 编码Git变更[] = []
  for (let i = 0; i < 令牌.length; i += 1) {
    const 项 = 令牌[i]
    if (!项 || 项.length < 4) continue
    const 暂存 = 项[0] || ' '
    const 工作区 = 项[1] || ' '
    const 相对路径 = 项.slice(3).replace(/\\/g, '/')
    let 原路径 = ''
    if (暂存 === 'R' || 暂存 === 'C' || 工作区 === 'R' || 工作区 === 'C') {
      const 下一项 = 令牌[i + 1]
      if (下一项) {
        原路径 = 下一项.replace(/\\/g, '/')
        i += 1
      }
    }
    if (!相对路径) continue
    变更.push({
      相对路径,
      原路径,
      暂存,
      工作区,
      状态: 状态文字(暂存, 工作区)
    })
  }
  return {
    是否仓库: true,
    根目录: 根.工作区,
    仓库根: 根.仓库,
    分支: 根.分支,
    上游: 根.上游,
    领先: 根.领先,
    落后: 根.落后,
    变更,
    修改数: 变更.filter((项) => 项.状态 !== '未跟踪' && 项.状态 !== '已忽略').length,
    未跟踪数: 变更.filter((项) => 项.状态 === '未跟踪').length,
    刷新时间: Date.now()
  }
}

function 未跟踪差异(相对路径: string): 编码Git差异 {
  try {
    const 文件 = 读取编码文件(相对路径)
    const 行 = 文件.内容.split(/\r?\n/)
    const 保留 = 行.slice(0, 2000)
    const 内容 = 保留.map((项) => `+ ${项}`).join('\n')
    const 截断 = 行.length > 保留.length
    return {
      相对路径: 文件.相对路径,
      内容: `未跟踪文件，没有 Git 基线；以下按新增内容预览：\n\n${内容}${截断 ? '\n+ …（文件超过 2000 行，已截断）' : ''}`,
      是否截断: 截断,
      错误: ''
    }
  } catch (错误) {
    return {
      相对路径,
      内容: '',
      是否截断: false,
      错误: `未跟踪文件无法预览：${错误 instanceof Error ? 错误.message : String(错误)}`
    }
  }
}

export async function 读取编码Git差异(相对路径输入: string): Promise<编码Git差异> {
  const 根 = await 取Git根()
  const 相对路径 = String(相对路径输入 || '').trim().replace(/\\/g, '/')
  if (!相对路径) throw new Error('文件路径不能为空')
  const 绝对 = 解析受限路径(相对路径, 根.工作区)
  if (!fs.existsSync(绝对)) {
    const 状态 = await 读取编码Git状态()
    const 项 = 状态.变更.find((变更) => 变更.相对路径 === 相对路径)
    if (!项) throw new Error('文件不在 Git 变更列表中')
  }
  const 差异 = await 运行Git(根.工作区, ['diff', 'HEAD', '--unified=3', '--', 相对路径])
  if (!差异.ok) {
    return { 相对路径, 内容: '', 是否截断: false, 错误: 差异.err.trim() || '读取 Git 差异失败' }
  }
  const 内容 = 差异.out
  if (内容.trim()) {
    const 截断 = 内容.length > 最大差异字符
    return {
      相对路径,
      内容: 截断 ? `${内容.slice(0, 最大差异字符)}\n\n……（差异超过 ${最大差异字符} 字符，已截断）` : 内容,
      是否截断: 截断,
      错误: ''
    }
  }
  const 状态 = await 读取编码Git状态()
  const 项 = 状态.变更.find((变更) => 变更.相对路径 === 相对路径)
  if (!项) throw new Error('文件没有可读取的 Git 差异')
  if (项.暂存 === '?' && 项.工作区 === '?') return 未跟踪差异(相对路径)
  if (项.状态 === '已忽略') {
    return { 相对路径, 内容: '', 是否截断: false, 错误: '这是被 .gitignore 忽略的文件，没有 Git 差异' }
  }
  return {
    相对路径,
    内容: '文件在 Git 中没有文本差异，可能只是权限、时间或空变更',
    是否截断: false,
    错误: ''
  }
}

const 提交字段分隔 = '\u001f'
const 提交记录分隔 = '\u001e'
const 历史最多条数 = 60
const 提交格式 = '%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%s%x1e'

function 解析提交记录(文本: string): 编码Git提交[] {
  const 提交: 编码Git提交[] = []
  for (const 记录 of 文本.split(提交记录分隔)) {
    const 项 = 记录.replace(/^\s+/, '').split(提交字段分隔)
    if (项.length < 6 || !项[0]) continue
    提交.push({
      哈希: 项[0].trim(),
      短哈希: 项[1].trim(),
      作者: 项[2].trim(),
      邮箱: 项[3].trim(),
      时间: 项[4].trim(),
      标题: 项.slice(5).join(提交字段分隔).replace(/\s+$/, '')
    })
  }
  return 提交
}

function 没有提交(错误: string): boolean {
  return /does not have any commits|unknown revision|bad revision|ambiguous argument 'HEAD'/i.test(错误)
}

/** 读取当前分支最近 60 次提交，只读；不会 checkout 或修改仓库 */
export async function 读取编码Git历史(): Promise<编码Git历史> {
  const 根 = await 取Git根()
  const 结果 = await 运行Git(根.工作区, ['log', '-n', String(历史最多条数), `--pretty=format:${提交格式}`])
  if (!结果.ok) {
    if (没有提交(结果.err)) return { 分支: 根.分支, 提交: [], 错误: '仓库还没有任何提交' }
    throw new Error(结果.err.trim() || '读取 Git 提交历史失败')
  }
  return { 分支: 根.分支, 提交: 解析提交记录(结果.out), 错误: '' }
}

/** 读取单次提交的文件统计和逐行差异，只读 */
export async function 读取编码Git提交详情(哈希输入: string): Promise<编码Git提交详情> {
  const 根 = await 取Git根()
  const 哈希 = String(哈希输入 ?? '').trim().toLowerCase()
  if (!/^[0-9a-f]{7,40}$/.test(哈希)) throw new Error('提交哈希格式不正确')
  const 元结果 = await 运行Git(根.工作区, ['show', '-s', `--format=${提交格式}`, 哈希, '--'])
  if (!元结果.ok) throw new Error(元结果.err.trim() || '读取提交信息失败')
  const 元 = 解析提交记录(元结果.out)[0]
  if (!元) throw new Error('没有找到对应的提交')
  const 统计结果 = await 运行Git(根.工作区, ['show', '--numstat', '--format=', 哈希, '--'])
  const 文件: 编码Git提交文件[] = []
  if (统计结果.ok) {
    for (const 行 of 统计结果.out.split(/\r?\n/)) {
      const 段 = 行.split('\t')
      if (段.length < 3 || !段[2]) continue
      const 增加文本 = 段[0].trim()
      const 删除文本 = 段[1].trim()
      const 二进制 = 增加文本 === '-' || 删除文本 === '-'
      文件.push({
        路径: 段.slice(2).join('\t').trim(),
        增加: 二进制 ? 0 : Number(增加文本) || 0,
        删除: 二进制 ? 0 : Number(删除文本) || 0,
        二进制
      })
    }
  }
  const 差异结果 = await 运行Git(根.工作区, ['show', '--format=', '--no-ext-diff', '--unified=3', 哈希, '--'])
  if (!差异结果.ok) {
    return { ...元, 文件, 差异: '', 是否截断: false, 错误: 差异结果.err.trim() || '读取提交差异失败' }
  }
  const 内容 = 差异结果.out
  const 截断 = 内容.length > 最大差异字符
  return {
    ...元,
    文件,
    差异: 截断 ? `${内容.slice(0, 最大差异字符)}\n\n……（提交差异超过 ${最大差异字符} 字符，已截断）` : 内容,
    是否截断: 截断,
    错误: ''
  }
}

/* ============================== 写操作 ============================== */

function 规范Git路径(输入: unknown): string[] {
  if (!Array.isArray(输入)) throw new Error('路径列表格式不正确')
  const 结果: string[] = []
  for (const 原始 of 输入) {
    const 路径 = String(原始 ?? '').trim().replace(/\\/g, '/')
    if (!路径) throw new Error('文件路径不能为空')
    if (路径.includes('\0')) throw new Error('文件路径包含非法字符')
    if (/^[a-zA-Z]:/.test(路径) || 路径.startsWith('/')) throw new Error(`不接受绝对路径：${路径}`)
    const 段 = 路径.split('/')
    for (const 片段 of 段) {
      if (!片段) throw new Error(`文件路径不完整：${路径}`)
      if (片段 === '..') throw new Error(`文件路径不能包含 ..：${路径}`)
      if (片段.toLowerCase() === '.git') throw new Error(`不能操作 .git 元数据：${路径}`)
    }
    if (路径.startsWith(':') || 路径.startsWith('-')) throw new Error(`文件路径包含 Git 保留前缀：${路径}`)
    if (!结果.includes(路径)) 结果.push(路径)
  }
  if (!结果.length) throw new Error('至少选择一个文件')
  return 结果
}

function 规范分支名(输入: unknown): string {
  const 分支 = String(输入 ?? '').trim()
  if (!分支) throw new Error('分支名不能为空')
  if (分支.length > 200) throw new Error('分支名过长')
  if (!/^[\p{L}\p{N}._\/-]+$/u.test(分支)) throw new Error('分支名包含不允许的字符')
  if (分支.startsWith('-') || 分支.startsWith('/') || 分支.endsWith('/') || 分支.includes('..') || 分支.endsWith('.lock')) {
    throw new Error('分支名格式不正确')
  }
  return 分支
}

async function 必须Git(根: string, 参数: string[], 失败前缀: string): Promise<string> {
  const 结果 = await 运行Git(根, 参数)
  if (!结果.ok) throw new Error(结果.err.trim() || 结果.out.trim() || 失败前缀)
  return 结果.out
}

/** 读取本地分支列表；只读，不会切换分支 */
export async function 读取编码Git分支列表(): Promise<编码Git分支列表> {
  const 根 = await 取Git根()
  const 结果 = await 运行Git(根.工作区, [
    'for-each-ref',
    '--format=%(refname:short)%09%(upstream:short)%09%(HEAD)',
    'refs/heads'
  ])
  if (!结果.ok) throw new Error(结果.err.trim() || '读取 Git 分支失败')
  const 列表: 编码Git分支[] = []
  for (const 行 of 结果.out.split(/\r?\n/)) {
    if (!行.trim()) continue
    const 段 = 行.split('\t')
    const 名称 = String(段[0] ?? '').trim()
    if (!名称) continue
    列表.push({
      名称,
      当前: 段[2]?.trim() === '*' || 根.分支 === 名称,
      上游: String(段[1] ?? '').trim(),
      领先: 0,
      落后: 0
    })
  }
  列表.sort((甲, 乙) => (甲.当前 === 乙.当前 ? 甲.名称.localeCompare(乙.名称, 'zh-CN') : 甲.当前 ? -1 : 1))
  return { 分支: 根.分支, 列表, 错误: '' }
}

/** 暂存指定路径；只写 Git 索引，不提交、不改工作区文件 */
export async function 暂存编码Git变更(路径输入: unknown): Promise<操作结果> {
  const 根 = await 取Git根()
  const 路径们 = 规范Git路径(路径输入)
  await 必须Git(根.工作区, ['--literal-pathspecs', 'add', '-A', '--', ...路径们], '暂存失败')
  return { ok: true, message: `已暂存 ${路径们.length} 个文件` }
}

/** 取消暂存指定路径；只重置索引，不丢弃工作区修改 */
export async function 取消暂存编码Git变更(路径输入: unknown): Promise<操作结果> {
  const 根 = await 取Git根()
  const 路径们 = 规范Git路径(路径输入)
  const 有提交 = await 运行Git(根.工作区, ['rev-parse', '--verify', '--quiet', 'HEAD'])
  if (有提交.ok) {
    const 结果 = await 运行Git(根.工作区, ['--literal-pathspecs', 'restore', '--staged', '--', ...路径们])
    if (!结果.ok) throw new Error(结果.err.trim() || '取消暂存失败')
  } else {
    const 结果 = await 运行Git(根.工作区, ['--literal-pathspecs', 'rm', '--cached', '--ignore-unmatch', '--', ...路径们])
    if (!结果.ok) throw new Error(结果.err.trim() || '取消暂存失败')
  }
  return { ok: true, message: `已取消暂存 ${路径们.length} 个文件` }
}

/** 提交已暂存内容；不 amend、不跳过钩子、不自动暂存 */
export async function 提交编码Git变更(消息输入: unknown): Promise<编码Git提交结果> {
  const 根 = await 取Git根()
  const 消息 = String(消息输入 ?? '').replace(/\r\n/g, '\n').trim()
  if (!消息) throw new Error('提交说明不能为空')
  if (消息.length > 4000) throw new Error('提交说明不能超过 4000 字')
  if (消息.includes('\0')) throw new Error('提交说明包含非法字符')
  const 已暂存 = await 运行Git(根.工作区, ['diff', '--cached', '--name-only', '-z'])
  if (!已暂存.ok) throw new Error(已暂存.err.trim() || '检查暂存区失败')
  if (!已暂存.out.split('\0').filter(Boolean).length) throw new Error('没有已暂存的变更，无法提交')
  await 必须Git(根.工作区, ['commit', '-m', 消息], '提交失败')
  const 哈希 = (await 必须Git(根.工作区, ['rev-parse', 'HEAD'], '读取提交哈希失败')).trim()
  const 短哈希 = (await 必须Git(根.工作区, ['rev-parse', '--short', 'HEAD'], '读取提交短哈希失败')).trim()
  const 标题 = (await 必须Git(根.工作区, ['log', '-1', '--pretty=format:%s'], '读取提交标题失败')).trim()
  const 统计 = (await 运行Git(根.工作区, ['show', '--shortstat', '--format=', 'HEAD'])).out.trim()
  return { ok: true, message: `已提交 ${短哈希}`, 哈希, 短哈希, 标题, 统计 }
}

/** 切换到已存在的本地分支；不创建分支、不强制覆盖本地修改 */
export async function 切换编码Git分支(分支输入: unknown): Promise<操作结果> {
  const 根 = await 取Git根()
  const 分支 = 规范分支名(分支输入)
  if (根.分支 === 分支) return { ok: true, message: `当前已在 ${分支}` }
  const 存在 = await 运行Git(根.工作区, ['show-ref', '--verify', '--quiet', `refs/heads/${分支}`])
  if (!存在.ok) throw new Error(`本地分支不存在：${分支}`)
  let 结果 = await 运行Git(根.工作区, ['switch', '--no-guess', 分支])
  if (!结果.ok && /is not a git command|unknown subcommand/i.test(结果.err)) {
    结果 = await 运行Git(根.工作区, ['checkout', 分支])
  }
  if (!结果.ok) throw new Error(结果.err.trim() || '切换分支失败')
  return { ok: true, message: `已切换到 ${分支}` }
}
