/**
 * 自有网关 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import type { 自有网关状态 } from '../../共享/类型'
import { 取能力 } from '../内核/能力'
import type { 注册器 } from './基础'

// 网关能力经内核派发，调用方 '注册' 与自有网关清单的允许列表一致
const 停止自有网关 = 取能力<typeof import('../自有网关/管理').停止自有网关>('自有网关.停止', '注册')

const 刷新网关状态 = 取能力<typeof import('../自有网关/管理').刷新网关状态>('自有网关.刷新状态', '注册')

const 启动自有网关 = 取能力<typeof import('../自有网关/管理').启动自有网关>('自有网关.启动', '注册')

const 网关控制请求 = 取能力<typeof import('../自有网关/管理').网关控制请求>('自有网关.控制请求', '注册')

const 网关状态 = 取能力<typeof import('../自有网关/管理').网关状态>('自有网关.状态', '注册')

const 同步模型到自有网关 = 取能力<typeof import('../自有网关/同步').同步模型到自有网关>('自有网关.同步模型', '注册')

export function 投影自有网关状态(状态: ReturnType<typeof 网关状态>): 自有网关状态 {
    return {
      运行中: 状态.running,
      启动中: 状态.starting,
      地址: 状态.baseUrl,
      进程ID: 状态.pid,
      版本: 状态.version,
      错误: 状态.error,
      配置路径: 状态.configPath,
      数据目录: 状态.dataDir,
      自动重启: 状态.autoRestart,
      重启次数: 状态.restartCount,
      下次重启: 状态.nextRestartAt,
      最近退出: 状态.lastExit
    }
  }

export function 注册自有网关通道(注册通道: 注册器): void {
注册通道('自有网关:状态', async () => 投影自有网关状态(await 刷新网关状态()))
  注册通道('自有网关:启动', async () => 投影自有网关状态(await 启动自有网关()))
  注册通道('自有网关:同步', async () => 同步模型到自有网关())
  注册通道('自有网关:停止', async () => {
    await 停止自有网关()
    return 投影自有网关状态(网关状态())
  })
  注册通道('自有网关:读取', async (_事件, 路径: string) => {
    const 规范 = String(路径 ?? '').trim()
    if (!规范.startsWith('/control/') && 规范 !== '/healthz') throw new Error('只允许读取网关控制面')
    return { 路径: 规范, 数据: await 网关控制请求(规范) }
  })
  注册通道('自有网关:写入', async (_事件, 路径: string, 方法: string, 内容: unknown) => {
    const 规范 = String(路径 ?? '').trim()
    const 动词 = String(方法 ?? 'POST').toUpperCase()
    if (!规范.startsWith('/control/')) throw new Error('只允许写入网关控制面')
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(动词)) throw new Error('不支持的网关控制方法')
    return { 路径: 规范, 数据: await 网关控制请求(规范, { method: 动词, body: 内容, timeoutMs: 45000 }) }
  })
}
