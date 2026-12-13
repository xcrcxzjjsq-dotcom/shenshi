/**
 * 会话 域通道注册。
 *
 * 从 ipc.ts 整段搬出，业务逻辑原样保留，只把注册入口换成注入的注册器。
 */

import { 注册通道 } from './基础'
import { 列出会话, 删除会话, 删除多个会话, 归档会话, 搜索会话, 新建会话, 设置会话标签, 设置会话项目, 设置置顶, 重命名会话 } from '../数据层/会话仓库'
import { 读取待你处理 } from '../数据层/待你处理'
import { 广播全部, 频道 } from '../基础/事件总线'
import { 停止生成 } from '../模型/代理循环'
import { 分叉到新会话, 分叉轨迹步骤 } from '../数据层/消息仓库'
import type { 注册器 } from './基础'

export function 注册会话通道(注册通道: 注册器): void {
  注册通道('会话:列表', () => 列出会话())
  注册通道('会话:待你处理', () => 读取待你处理())
  注册通道('会话:请求打开', (_事件, id: string) => {
    广播全部(频道.打开会话, { 会话id: String(id || '') })
    return true
  })
  注册通道('会话:新建', (_事件, 标题?: string, 项目id?: string) => 新建会话(标题, 项目id))
  注册通道('会话:重命名', (_事件, id: string, 标题: string) => {
    重命名会话(id, 标题)
  })
  注册通道('会话:删除', (_事件, id: string) => {
    // 先停掉该会话正在跑的生成，避免删完之后循环继续往已删除会话写消息
    停止生成(id)
    删除会话(id)
  })
  注册通道('会话:删除多个', (_事件, ids: string[]) => {
    if (!Array.isArray(ids)) return
    const 有效id = ids.filter((id): id is string => typeof id === 'string')
    for (const id of 有效id) {
      停止生成(id)
    }
    删除多个会话(有效id)
  })
  注册通道('会话:归档', (_事件, id: string, 归档: boolean) => {
    归档会话(id, Boolean(归档))
  })
  注册通道('会话:设置标签', (_事件, id: string, 标签: string) => {
    设置会话标签(id, String(标签 || ''))
  })
  注册通道('会话:搜索', (_事件, 关键词: string) => 搜索会话(关键词))
  注册通道('会话:置顶', (_事件, id: string, 置顶: boolean) => {
    设置置顶(id, Boolean(置顶))
  })
  注册通道('会话:移到项目', (_事件, id: string, 项目id: string) => {
    设置会话项目(id, String(项目id || ''))
  })
  注册通道('会话:分叉', (_事件, 会话id: string, 消息id: string) => {
    if (!会话id || !消息id) return { ok: false, message: '缺少会话或消息 id' }
    const 结果 = 分叉到新会话(会话id, 消息id)
    if (!结果) return { ok: false, message: '这条消息已经不存在，无法分叉' }
    return {
      ok: true,
      会话id: 结果.会话id,
      复制条数: 结果.复制条数,
      message: `已分叉到新会话，带入 ${结果.复制条数} 条历史消息`
    }
  })
  注册通道('会话:分叉步骤', (_事件, 会话id: string, 运行id: string, 步骤id: string) => {
    if (!会话id || !运行id || !步骤id) return { ok: false, message: '缺少会话、运行或步骤 id' }
    const 结果 = 分叉轨迹步骤(会话id, 运行id, 步骤id)
    if (!结果.ok) return { ok: false, message: 结果.错误 }
    return {
      ok: true,
      会话id: 结果.会话id,
      复制条数: 结果.复制条数,
      message: `已从轨迹步骤创建分支，带入 ${结果.复制条数} 条历史消息`
    }
  })
}
