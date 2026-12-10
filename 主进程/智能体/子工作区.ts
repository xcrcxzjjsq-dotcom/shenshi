/**
 * 阶段 5：子 Agent 工作区（白名单目录副本 + node_modules junction）。
 *
 * 为什么不是 git worktree：源码树没有版本库（实测 .git 不存在）。
 * 为什么不整树复制：整树 1.7 GB 级、且 node_modules 解包近 500 MB。
 * 这里只复制源码白名单（实测约 4 MB），node_modules 用 junction 复用，删目录即清理。
 */
import fs from 'node:fs'
import path from 'node:path'

/** 需要参与构建与校验的源码目录（资源只带构建/测试真正会用到的子目录） */
export const 白名单目录 = ['主进程', '渲染进程', '共享', '脚本', '测试', '资源/沙箱', '资源/语法']
/** 构建入口需要的配置文件 */
export const 白名单文件 = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.main.json',
  'tsconfig.test.json',
  'vite.config.ts',
  'vite.config.mts',
  '资源/神识标识.svg',
  '资源/神识标识.png'
]

export interface 子工作区结果 {
  目录: string
  复制文件数: number
  复制字节: number
  依赖链接: 'junction' | '源不存在' | '创建失败'
}

export interface 清理结果 {
  已删除: boolean
  删除文件数: number
}

function 统计目录(目录: string): { 文件数: number; 字节: number } {
  let 文件数 = 0
  let 字节 = 0
  const 遍历 = (当前: string): void => {
    for (const 项 of fs.readdirSync(当前, { withFileTypes: true })) {
      // Windows junction / 符号链接先跳过，避免统计时跟到整个 node_modules
      if (项.isSymbolicLink()) continue
      const 完整 = path.join(当前, 项.name)
      if (项.isDirectory()) 遍历(完整)
      else if (项.isFile()) {
        文件数 += 1
        字节 += fs.statSync(完整).size
      }
    }
  }
  遍历(目录)
  return { 文件数, 字节 }
}

/** 删除目录树，但不跟随 junction / 符号链接；Windows 上 rmSync 递归可能跟链接走。 */
function 安全删除目录(目录: string): void {
  for (const 项 of fs.readdirSync(目录, { withFileTypes: true })) {
    const 完整 = path.join(目录, 项.name)
    if (项.isSymbolicLink()) {
      fs.unlinkSync(完整)
    } else if (项.isDirectory()) {
      安全删除目录(完整)
    } else {
      fs.rmSync(完整, { force: true })
    }
  }
  fs.rmdirSync(目录)
}

/**
 * 在 目标目录 建一份可构建的源码副本。
 * 目标目录已存在时直接拒绝，避免覆盖上一次未清理的工作区。
 */
export function 创建子工作区(源码根: string, 目标目录: string): 子工作区结果 {
  const 源 = path.resolve(源码根)
  if (!fs.existsSync(源)) throw new Error('源码目录不存在：' + 源)
  const 目标 = path.resolve(目标目录)
  if (fs.existsSync(目标)) throw new Error('子工作区目录已存在，请先清理：' + 目标)

  fs.mkdirSync(目标, { recursive: true })
  for (const 目录 of 白名单目录) {
    const 源目录 = path.join(源, 目录)
    if (!fs.existsSync(源目录)) continue
    fs.cpSync(源目录, path.join(目标, 目录), {
      recursive: true,
      filter: (项) => {
        // 白名单目录里若混入 node_modules / 构建产物，一律不复制
        const 相对 = path.relative(源目录, 项).replace(/\\/g, '/')
        return !相对.split('/').some((段) => 段 === 'node_modules' || 段 === 'dist-main' || 段 === 'dist-renderer')
      }
    })
  }
  for (const 文件 of 白名单文件) {
    const 源文件 = path.join(源, 文件)
    if (fs.existsSync(源文件)) fs.copyFileSync(源文件, path.join(目标, 文件))
  }

  let 依赖链接: 子工作区结果['依赖链接'] = '源不存在'
  const 源依赖 = path.join(源, 'node_modules')
  if (fs.existsSync(源依赖)) {
    try {
      // Windows junction 不需要管理员权限；失败时保留源码副本，构建会明确报缺依赖
      fs.symlinkSync(源依赖, path.join(目标, 'node_modules'), 'junction')
      依赖链接 = 'junction'
    } catch {
      依赖链接 = '创建失败'
    }
  }

  const 统计 = 统计目录(目标)
  return { 目录: 目标, 复制文件数: 统计.文件数, 复制字节: 统计.字节, 依赖链接 }
}

export function 清理子工作区(目录: string): 清理结果 {
  const 目标 = path.resolve(目录)
  if (!fs.existsSync(目标)) return { 已删除: true, 删除文件数: 0 }
  const 统计 = 统计目录(目标)
  安全删除目录(目标)
  return { 已删除: !fs.existsSync(目标), 删除文件数: 统计.文件数 }
}