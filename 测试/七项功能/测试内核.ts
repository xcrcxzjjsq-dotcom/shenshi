import path from 'node:path'

type 能力实现 = unknown

/**
 * 测试专用最小内核宿主。
 *
 * 主进程模块现在通过 `取能力/取能力模块` 调用其它域；测试如果不装配内核，
 * 这些调用会在第一次访问时抛「内核尚未装配」。这里只替换内核宿主里的容器，
 * 不启动生命周期、不碰真实数据，让被测代码走真实的能力调用路径。
 */
export function 安装测试内核(能力: Record<string, 能力实现>): () => void {
  const { 内核宿主 } = require(path.join(process.cwd(), 'dist-main', '主进程', '内核', '实例.js')) as {
    内核宿主: { 当前: unknown }
  }
  const 原宿主 = 内核宿主.当前
  内核宿主.当前 = {
    容器: {
      调用(名: string, _调用方: string, ...参数: unknown[]): unknown {
        if (!(名 in 能力)) throw new Error(`测试内核缺少能力：${名}`)
        const 实现 = 能力[名]
        return typeof 实现 === 'function'
          ? (实现 as (...项: unknown[]) => unknown)(...参数)
          : 实现
      }
    }
  }
  return () => {
    内核宿主.当前 = 原宿主
  }
}
