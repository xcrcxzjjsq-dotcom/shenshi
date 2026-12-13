import fs from 'node:fs'
import path from 'node:path'
import { exec } from 'node:child_process'
import type { 巡检选项, 巡检结果, 巡检项 } from '../../共享/巡检'
import { 解析测试输出, 扫描源码, 统计标识符, 未用导出项 } from '../../共享/巡检规则'
import { 取能力模块 } from '../内核/能力'
import { 进化目录, 读进化JSON, 写进化JSON } from './数据'

const 最大文件 = 1200
const 最大字节 = 40 * 1024 * 1024
const 单文件上限 = 1024 * 1024
const 测试超时 = 240_000

const 跳过目录 = new Set([
  'node_modules',
  'dist-main',
  'dist-renderer',
  '.测试输出',
  'coverage',
  '.cache',
  'dist',
  '文档',
  '发布包',
  '构建日志',
  '设置',
  '数据',
  '资源',
  '网关',
  'MCP服务器',
  '技能模板',
  '测试数据',
  '测试工作区',
  '.git',
  'build',
  'release',
  'output'
])

function 最近文件(): string {
  return 进化目录('巡检', '最近.json')
}

let 取消请求 = false
let 进度 = { 运行中: false, 已扫描: 0, 总数: 0 }

export function 读取巡检进度(): { 运行中: boolean; 已扫描: number; 总数: number; 取消中: boolean } {
  return { ...进度, 取消中: 取消请求 }
}

/** 只对当前正在跑的巡检生效；结束后由执行器清掉 */
export function 请求取消巡检(): boolean {
  if (!进度.运行中) return false
  取消请求 = true
  return true
}

function 检查取消(): void {
  if (取消请求) throw new Error('巡检已取消')
}


function 历史目录(): string {
  return 进化目录('巡检', '历史')
}

export function 读取最近巡检(): 巡检结果 | null {
  return 读进化JSON<巡检结果>(最近文件())
}

function 跑命令(命令: string, 工作目录: string, 超时: number): Promise<{ code: number; 输出: string }> {
  return new Promise((resolve) => {
    exec(
      命令,
      { cwd: 工作目录, timeout: 超时, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (错误, 标准输出, 标准错误) => {
        const 输出 = `${标准输出 || ''}${标准错误 || ''}`.trim()
        const 代码 =
          错误 && typeof (错误 as NodeJS.ErrnoException & { code?: number }).code === 'number'
            ? Number((错误 as NodeJS.ErrnoException & { code?: number }).code)
            : 错误
              ? 1
              : 0
        resolve({ code: 代码, 输出 })
      }
    )
  })
}

async function 收集文件(根: string): Promise<{ 文件: string[]; 字节: number; 截断: boolean }> {
  const 文件: string[] = []
  let 字节 = 0
  let 截断 = false

  async function 遍历(目录: string, 深度: number): Promise<void> {
    检查取消()
    if (截断 || 深度 > 20) return
    let 条目: fs.Dirent[]
    try {
      条目 = await fs.promises.readdir(目录, { withFileTypes: true })
    } catch {
      return
    }
    for (const 子 of 条目) {
      检查取消()
      if (截断) return
      if (跳过目录.has(子.name)) continue
      const 完整 = path.join(目录, 子.name)
      if (子.isDirectory()) {
        await 遍历(完整, 深度 + 1)
        continue
      }
      if (!子.isFile()) continue
      const 扩展 = path.extname(子.name).toLowerCase()
      if (!['.ts', '.tsx', '.js', '.jsx'].includes(扩展) || 子.name.endsWith('.d.ts')) continue
      if (文件.length >= 最大文件) {
        截断 = true
        return
      }
      try {
        const 信息 = await fs.promises.stat(完整)
        if (信息.size > 单文件上限 || 字节 + 信息.size > 最大字节) {
          截断 = true
          return
        }
        字节 += 信息.size
        文件.push(完整)
      } catch {
        // 单个文件不可读不阻断整次扫描
      }
    }
  }

  await 遍历(根, 0)
  return { 文件, 字节, 截断 }
}

function 去重排序(项: 巡检项[]): 巡检项[] {
  const 映射 = new Map<string, 巡检项>()
  for (const 条 of 项) if (!映射.has(条.指纹)) 映射.set(条.指纹, 条)
  const 权重: Record<巡检项['严重度'], number> = { 高: 0, 中: 1, 低: 2 }
  return [...映射.values()].sort((甲, 乙) => {
    const 级 = 权重[甲.严重度] - 权重[乙.严重度]
    if (级 !== 0) return 级
    if (甲.文件 !== 乙.文件) return 甲.文件.localeCompare(乙.文件)
    return 甲.行号 - 乙.行号
  })
}

function 写巡检历史(结果: 巡检结果): void {
  try {
    const 目录 = 历史目录()
    写进化JSON(path.join(目录, `${结果.时间}.json`), 结果)
    const 文件们 = fs
      .readdirSync(目录)
      .filter((名) => 名.endsWith('.json'))
      .sort()
    for (const 名 of 文件们.slice(0, Math.max(0, 文件们.length - 20))) {
      try {
        fs.rmSync(path.join(目录, 名), { force: true })
      } catch {
        // 历史清理失败不影响本次巡检
      }
    }
  } catch {
    // 历史只是辅助，写不进去不改变本次结果
  }
}

/** 只读扫描：不占进化动作锁，不写源码；结果落在 设置/数据/进化/巡检。 */
async function 执行巡检内部(选项: 巡检选项 = {}): Promise<巡检结果> {
  const 开始 = Date.now()
  const 设置 = 读取最近巡检()
  const 基线时间 = 设置?.时间 || 0
  let 根 = String(选项.根 || '').trim()
  if (!根) {
    try {
      根 = 取能力模块<{ 源码根目录(): string }>('自改造.版本库', '进化').源码根目录()
    } catch {
      根 = ''
    }
  }

  if (!根 || !fs.existsSync(根)) {
    return {
      ok: false,
      时间: Date.now(),
      耗时毫秒: Date.now() - 开始,
      项数: 0,
      项: [],
      说明: 根 ? `源码根不存在：${根}` : '没有可用的源码根；请先在设置中指定神识源码目录',
      扫描文件数: 0,
      新增数: 0,
      已修复数: 0,
      测试运行: false,
      测试说明: '未运行：没有源码根',
      基线时间
    }
  }

  const 收集 = await 收集文件(根)
  进度.总数 = 收集.文件.length
  const 项: 巡检项[] = []
  const 标识符 = new Map<string, number>()
  const 导出表: Array<{ 文件: string; 导出: Array<{ 名称: string; 行号: number }> }> = []

  for (let 序 = 0; 序 < 收集.文件.length; 序 += 1) {
    检查取消()
    进度.已扫描 = 序 + 1
    const 绝对 = 收集.文件[序]
    try {
      const 源码 = await fs.promises.readFile(绝对, 'utf8')
      const 相对 = path.relative(根, 绝对).replace(/\\/g, '/')
      const 结果 = 扫描源码(相对, 源码)
      项.push(...结果.项)
      导出表.push({ 文件: 相对, 导出: 结果.导出 })
      统计标识符(源码, 标识符)
    } catch {
      // 单个文件读失败只跳过该文件
    }
  }

  for (const 文件 of 导出表) 项.push(...未用导出项(文件.文件, 文件.导出, 标识符))

  let 测试运行 = false
  let 测试说明 = '未运行'
  if (选项.跑测试 !== false) {
    测试运行 = true
    const 测试 = await 跑命令('npm run test:unit:tap', 根, 测试超时)
    检查取消()
    const 解析 = 解析测试输出(测试.输出, 测试.code)
    测试说明 = 解析.说明
    for (const 失败 of 解析.失败列表) {
      const 指纹 = `TEST_FAIL:${失败.名称}`
      项.push({
        id: `巡检-${指纹}`,
        规则: 'TEST_FAIL',
        类别: '测试失败',
        文件: 失败.文件,
        行号: 失败.行号,
        摘要: `${失败.名称}${失败.消息 ? `：${失败.消息}` : ''}`.slice(0, 200),
        严重度: '高',
        指纹
      })
    }
  }

  const 最终项 = 去重排序(项)
  const 当前指纹 = new Set(最终项.map((条) => 条.指纹))
  const 上次指纹 = new Set((设置?.项 || []).map((条) => 条.指纹))
  const 新增数 = 最终项.filter((条) => !上次指纹.has(条.指纹)).length
  const 已修复数 = (设置?.项 || []).filter((条) => !当前指纹.has(条.指纹)).length
  const 高 = 最终项.filter((条) => 条.严重度 === '高').length
  const 中 = 最终项.filter((条) => 条.严重度 === '中').length
  const 低 = 最终项.filter((条) => 条.严重度 === '低').length
  const 结果: 巡检结果 = {
    ok: true,
    时间: Date.now(),
    耗时毫秒: Date.now() - 开始,
    项数: 最终项.length,
    项: 最终项,
    说明:
      `扫描 ${收集.文件.length} 个源码文件，发现 ${最终项.length} 项` +
      `（高 ${高} / 中 ${中} / 低 ${低}）` +
      (新增数 ? `，新增 ${新增数}` : '') +
      (已修复数 ? `，已修复 ${已修复数}` : '') +
      (收集.截断 ? '；达到扫描上限，结果只覆盖部分文件' : ''),
    扫描文件数: 收集.文件.length,
    新增数,
    已修复数,
    测试运行,
    测试说明,
    基线时间
  }

  try {
    写进化JSON(最近文件(), 结果)
    写巡检历史(结果)
  } catch {
    // 结果落盘失败不影响本次返回；下次会重新建立基线
  }
  return 结果
}

/** 统一取消/进度生命周期；取消时抛错，调用方不会把空结果当成“全部修好” */
export async function 执行巡检(选项: 巡检选项 = {}): Promise<巡检结果> {
  取消请求 = false
  进度 = { 运行中: true, 已扫描: 0, 总数: 0 }
  try {
    return await 执行巡检内部(选项)
  } finally {
    进度.运行中 = false
    取消请求 = false
  }
}
