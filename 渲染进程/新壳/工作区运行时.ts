import type {
  编码Shell会话,
  编码运行时状态,
  工作区运行时快照,
  工作区运行时变化事件,
  工作区运行时键,
  工作区终端会话,
  停止工作区运行时结果,
  启动工作区运行时结果
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'

export type { 工作区运行时键, 工作区运行时快照, 停止工作区运行时结果, 启动工作区运行时结果 } from '../../共享/类型'

export type 工作区运行时服务 = ReturnType<typeof 创建工作区运行时服务>

function 错误文本(错误: unknown): string {
  return 错误 instanceof Error ? 错误.message : String(错误)
}

/**
 * 工作区运行时服务：渲染层唯一入口。
 *
 * 真正的三路读取与停止已下沉到主进程 `运行时` 门面；这里只保留 UI 需要的
 * 窄封装：快照读取保留失败标记，终端列表仍可单独刷新，停止失败转成可提示文本。
 */
export function 创建工作区运行时服务() {
  return {
    async 取快照(根目录 = ''): Promise<工作区运行时快照> {
      try {
        return await 桥.运行时.快照(根目录)
      } catch {
        return {
          编码: null,
          浏览器: null,
          终端: [],
          失败: ['编码', '浏览器', '终端']
        }
      }
    },

    /** 终端页的实时会话列表；与快照分开，避免每次输出都重读编码/浏览器状态 */
    async 取终端会话(): Promise<工作区终端会话[]> {
      try {
        return await 桥.任务.终端会话()
      } catch {
        return []
      }
    },

    /** 编码事件不带完整状态时，只补读这一路 */
    async 取编码状态(): Promise<编码运行时状态 | null> {
      try {
        return await 桥.编码.运行时()
      } catch {
        return null
      }
    },

    /** 订阅真实进程/标签变化；界面据此刷新，不再定时轮询 */
    订阅变化(回调: (事件: 工作区运行时变化事件) => void): () => void {
      return 桥.运行时.订阅变化(回调)
    },

    async 启动(
      键: 工作区运行时键,
      根目录 = '',
      地址 = ''
    ): Promise<启动工作区运行时结果> {
      try {
        return await 桥.运行时.启动(键, 根目录, 地址)
      } catch (错误) {
        return { ok: false, 键, message: `启动运行时失败：${错误文本(错误)}` }
      }
    },

    async 停止(
      键: 工作区运行时键,
      根目录: string,
      当前终端?: 编码Shell会话 | null
    ): Promise<停止工作区运行时结果> {
      try {
        return await 桥.运行时.停止(键, 根目录, 当前终端)
      } catch (错误) {
        return { ok: false, message: `停止运行时失败：${错误文本(错误)}` }
      }
    }
  }
}
