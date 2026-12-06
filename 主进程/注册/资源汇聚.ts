/**
 * 资源汇聚 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 保存资源爬取规则, 删除汇聚资源, 删除资源站点, 取消资源采集, 安装汇聚资源, 开始资源采集, 资源汇聚概览 } from '../市场/资源整合'
import type { 爬取规则配置, 资源采集输入 } from '../../共享/类型'
import type { 注册器 } from './基础'

export function 注册资源汇聚通道(注册通道: 注册器): void {
  注册通道('资源汇聚:概览', () => 资源汇聚概览())
  注册通道('资源汇聚:开始采集', (_事件, 输入: 资源采集输入) => {
    if (!输入 || typeof 输入 !== 'object' || !Array.isArray(输入.网址们) || 输入.网址们.some((项) => typeof 项 !== 'string')) {
      throw new Error('采集网址列表不合法')
    }
    if (输入.令牌 !== undefined && (typeof 输入.令牌 !== 'string' || /[\r\n]/.test(输入.令牌) || 输入.令牌.length > 4096)) {
      throw new Error('采集令牌不合法')
    }
    if (输入.请求头 !== undefined && (!输入.请求头 || typeof 输入.请求头 !== 'object' || Array.isArray(输入.请求头))) {
      throw new Error('自定义请求头不合法')
    }
    const 头条目 = Object.entries(输入.请求头 || {})
    if (头条目.length > 30 || 头条目.some(([键, 值]) => typeof 值 !== 'string' || 键.length > 100 || 值.length > 4096)) {
      throw new Error('自定义请求头数量或内容超出限制')
    }
    if (输入.规则 !== undefined && (!输入.规则 || typeof 输入.规则 !== 'object' || Array.isArray(输入.规则))) {
      throw new Error('爬取规则不合法')
    }
    const 允许类型 = new Set(['技能', '插件', '专家', '专家团', '连接器'])
    if (输入.限定类型们 !== undefined && (!Array.isArray(输入.限定类型们) || !输入.限定类型们.length || 输入.限定类型们.some((项) => !允许类型.has(项)))) {
      throw new Error('限定资源类型不合法')
    }
    return 开始资源采集({
      网址们: 输入.网址们,
      令牌: 输入.令牌,
      请求头: Object.fromEntries(头条目) as Record<string, string>,
      规则: 输入.规则,
      限定类型们: 输入.限定类型们
    })
  })
  注册通道('资源汇聚:取消采集', (_事件, 任务id: string) => 取消资源采集(String(任务id || '')))
  注册通道('资源汇聚:保存规则', (_事件, 站点id: string, 规则: Partial<爬取规则配置>) => {
    if (!规则 || typeof 规则 !== 'object' || Array.isArray(规则)) throw new Error('爬取规则不合法')
    return 保存资源爬取规则(String(站点id || ''), 规则)
  })
  注册通道('资源汇聚:安装', (_事件, 资源id: string, 版本?: string) =>
    安装汇聚资源(String(资源id || ''), 版本 === undefined ? undefined : String(版本))
  )
  注册通道('资源汇聚:删除站点', (_事件, 站点id: string) => 删除资源站点(String(站点id || '')))
  注册通道('资源汇聚:删除资源', (_事件, 资源id: string) => 删除汇聚资源(String(资源id || '')))
}
