import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

/**
 * release 只读边界。
 *
 * 这些函数只依赖 Node 标准库，单独成模块是为了能在单元测试里真实建目录、
 * 施加 ACL、验证“可读但不可新建文件/子目录”，而不是只测一个字符串常量。
 */

/** 遍历目录下所有普通文件，统一用 / 分隔，便于清单比较 */
export function 遍历发布文件(目录: string, 相对 = ''): string[] {
  const 结果: string[] = []
  for (const 项 of fs.readdirSync(path.join(目录, 相对), { withFileTypes: true })) {
    const 子相对 = 相对 ? path.join(相对, 项.name) : 项.name
    if (项.isDirectory()) 结果.push(...遍历发布文件(目录, 子相对))
    else if (项.isFile()) 结果.push(子相对.replaceAll(path.sep, '/'))
  }
  return 结果
}

/**
 * release 是运行期只读资产：运行数据、缓存、日志、崩溃转储都必须落在数据根。
 *
 * WD 挡新建文件，AD 挡新建子目录，二者缺一都会让 release 在运行期长出目录。
 * 不要用 (W)：它包含 READ_CONTROL，连 scandir 都会被拒绝。
 */
export function 设为只读(目录: string): void {
  try {
    for (const 相对 of 遍历发布文件(目录)) fs.chmodSync(path.join(目录, 相对), 0o444)
    execFileSync('icacls', [目录, '/deny', '*S-1-1-0:(OI)(CI)(WD,AD)', '/C'], {
      windowsHide: true,
      stdio: 'ignore'
    })
  } catch (错误) {
    throw new Error(`把 release 设为只读失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

/** 删除候选或回滚前解除只读；没有 deny ACE 时继续恢复文件属性 */
export function 解除只读(目录: string): void {
  if (!fs.existsSync(目录)) return
  try {
    execFileSync('icacls', [目录, '/remove:d', '*S-1-1-0', '/C'], {
      windowsHide: true,
      stdio: 'ignore'
    })
  } catch {
    // 没有 deny ACE 时继续恢复文件属性
  }
  try {
    for (const 相对 of 遍历发布文件(目录)) fs.chmodSync(path.join(目录, 相对), 0o666)
  } catch {
    // 目录可能正被占用；交给后续 rmSync 暴露真实错误
  }
}
