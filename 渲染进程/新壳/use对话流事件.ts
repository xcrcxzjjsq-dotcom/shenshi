/**
 * 对话流事件：把聊天事件分发、后台现场累计、收尾刷新从对话面拆出。
 * 页面只提供状态与引用，所有事件仍走同一条桥接事件通道。
 */
import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { 桥 } from '../接口/桥接'
import type {
  聊天事件,
  消息,
  推理行,
  任务运行记录,
  任务产物总览项,
  附件内容
} from '../../共享/类型'
import type { 工具项 } from './对话消息'

export interface 流状态 {
  文本: string
  思考: string
  工具: 工具项[]
  推理: 推理行[]
}

export interface 团队进度项 {
  名称: string
  摘要: string
  阶段: '成员' | '团长'
  角色?: '成员' | '替补' | '团长'
  成功?: boolean
  耗时ms?: number
}

export interface 会话现场 {
  流: 流状态
  工具: 工具项[]
  团队进度: 团队进度项[]
  团队说明: string
}

export interface 待提问值 {
  id: string
  question: string
  options: string[]
  allow_custom: boolean
  multiple: boolean
  default_text?: string
  会话id: string
}

export interface 发送入参 {
  会话id?: string
  文本: string
  附件: 附件内容[]
  团队id?: string
}

export const 空流状态: 流状态 = { 文本: '', 思考: '', 工具: [], 推理: [] }

export function use对话流事件(属性: {
  当前引用: MutableRefObject<string>
  取后台现场: (会话id: string) => 会话现场
  后台现场: MutableRefObject<Map<string, 会话现场>>
  现场缓存: MutableRefObject<Map<string, 会话现场>>
  增缓冲: MutableRefObject<{ 文本: string; 思考: string; 推理: 推理行[]; 帧: number }>
  排增量: () => void
  消息载入条数: number
  待发队列: MutableRefObject<Record<string, 发送入参[]>>
  发送引用: MutableRefObject<((传入?: 发送入参) => Promise<void>) | null>
  自动朗读参考: MutableRefObject<boolean>
  朗读文本: (文本: string) => Promise<void>
  设消息们: Dispatch<SetStateAction<消息[]>>
  设连接状态: Dispatch<SetStateAction<string>>
  设工具记录: Dispatch<SetStateAction<工具项[]>>
  设待提问: Dispatch<SetStateAction<待提问值 | null>>
  设团队进度: Dispatch<SetStateAction<团队进度项[]>>
  设团队说明: Dispatch<SetStateAction<string>>
  设任务产物: Dispatch<SetStateAction<任务产物总览项[]>>
  设任务总览: Dispatch<SetStateAction<任务运行记录[]>>
  设忙集合: Dispatch<SetStateAction<Set<string>>>
  设队列数: Dispatch<SetStateAction<number>>
  设聊天错误: (消息: string) => void
  设聊天错误带过渡: (消息: string) => void
  设流: Dispatch<SetStateAction<流状态>>
  自动清错误: (毫秒: number) => void
  清聊天错误计时: () => void
  刷新任务步: () => Promise<void>
  拉会话: () => Promise<void>
}): void {
  const {
    当前引用,
    取后台现场,
    后台现场,
    现场缓存,
    增缓冲,
    排增量,
    消息载入条数,
    待发队列,
    发送引用,
    自动朗读参考,
    朗读文本,
    设消息们,
    设连接状态,
    设工具记录,
    设待提问,
    设团队进度,
    设团队说明,
    设任务产物,
    设任务总览,
    设忙集合,
    设队列数,
    设聊天错误,
    设聊天错误带过渡,
    设流,
    自动清错误,
    清聊天错误计时,
    刷新任务步,
    拉会话
  } = 属性

  // 订阅只建立一次，取数条数会随“载入更早”变化；用 ref 保持收尾刷新使用最新窗口，
  // 否则旧闭包会把已展开的长会话重新截回首次渲染的条数。
  const 消息载入条数最新 = useRef(消息载入条数)
  消息载入条数最新.current = 消息载入条数

  useEffect(() => {
    const 停 = 桥.事件.聊天((事件: 聊天事件) => {
      const 会话id = 'conversationId' in 事件 ? String(事件.conversationId || '') : ''
      const 是收尾 = 事件.type === '完成' || 事件.type === '错误' || 事件.type === '排队取消'
      // 当前会话直接画；已切走的会话把增量、思考和工具进度累计到后台现场，切回时一次装回。
      // 收尾事件必须处理，否则用户切走后该会话的忙锁永远不释放。
      if (!是收尾 && 会话id !== 当前引用.current) {
        const 现场 = 取后台现场(会话id)
        if (事件.type === '增量') {
          现场.流.文本 += 事件.text
        } else if (事件.type === '思考') {
          现场.流.思考 += 事件.text
        } else if (事件.type === '推理') {
          现场.流.推理 = [
            ...现场.流.推理,
            { 标签: 事件.标签, 说明: 事件.说明, 详情: 事件.详情 }
          ].slice(-6)
        } else if (事件.type === '工具开始') {
          现场.工具 = [
            ...现场.工具,
            {
              id: 事件.callId,
              名: 事件.tool,
              状态: '运行',
              参数: 事件.args || '{}',
              结果: '',
              开始: Date.now()
            }
          ]
        } else if (事件.type === '工具结束') {
          现场.工具 = 现场.工具.map((项) =>
            项.id === 事件.callId
              ? { ...项, 状态: 事件.ok ? '完成' : '失败', 结果: 事件.result, 结束: Date.now() }
              : 项
          )
        } else if (事件.type === '专家团') {
          if (事件.阶段 === '开始') {
            现场.团队进度 = []
            现场.团队说明 = `${事件.团队} · ${事件.编排 || '并行'}${事件.说明 ? ` · ${事件.说明}` : ''}`
          } else if (事件.阶段 === '成员' || 事件.阶段 === '团长') {
            const 角色 = 事件.角色 || (事件.阶段 === '团长' ? '团长' : '成员')
            现场.团队进度 = [
              ...现场.团队进度.filter((项) => !(项.名称 === (事件.成员 || '') && 项.角色 === 角色)),
              {
                名称: 事件.成员 || '成员',
                摘要: 事件.摘要 || '',
                阶段: 事件.阶段 === '团长' ? '团长' : '成员',
                角色,
                成功: 事件.成功,
                耗时ms: 事件.耗时ms
              }
            ]
          } else if (事件.阶段 === '完成') {
            现场.团队说明 = `${事件.团队} · ${事件.说明 || '已收齐'}`
          } else if (事件.阶段 === '失败') {
            现场.团队说明 = `${事件.团队 || '专家团'} · 失败：${事件.说明 || '未知错误'}`
          }
        }
        return
      }
      if (事件.type === '用户消息') {
        设消息们((旧) => {
          if (旧.some((项) => 项.id === 事件.消息.id)) return 旧
          const 清掉本地 = 旧.filter(
            (项) => !(项.id.startsWith('本地_') && 项.conversationId === 事件.conversationId && 项.role === 'user')
          )
          return [...清掉本地, 事件.消息]
        })
      } else if (事件.type === '状态') {
        设连接状态(事件.text)
      } else if (事件.type === '增量') {
        增缓冲.current.文本 += 事件.text
        排增量()
      } else if (事件.type === '思考') {
        增缓冲.current.思考 += 事件.text
        排增量()
      } else if (事件.type === '推理') {
        增缓冲.current.推理.push({ 标签: 事件.标签, 说明: 事件.说明, 详情: 事件.详情 })
        排增量()
      } else if (事件.type === '工具开始') {
        设工具记录((旧) => [
          ...旧,
          {
            id: 事件.callId,
            名: 事件.tool,
            状态: '运行',
            参数: 事件.args || '{}',
            结果: '',
            开始: Date.now()
          }
        ])
        void 刷新任务步()
      } else if (事件.type === '结构化提问') {
        // 模型通过 ask_user_question 工具发起的结构化提问
        设待提问({
          id: 事件.id,
          question: 事件.question,
          options: 事件.options,
          allow_custom: 事件.allow_custom,
          multiple: 事件.multiple,
          default_text: 事件.default_text,
          会话id
        })
      } else if (事件.type === '工具结束') {
        设工具记录((旧) =>
          旧.map((项) =>
            项.id === 事件.callId
              ? { ...项, 状态: 事件.ok ? '完成' : '失败', 结果: 事件.result, 结束: Date.now() }
              : 项
          )
        )
        // 写文件/文档类工具结束后刷新产物清单；不能等任务收尾，否则生成后长时间看不到产物
        if (事件.ok && /(write|append|create|patch|move|delete|docx|xlsx|pptx|pdf)/i.test(事件.tool)) {
          void 桥.任务.产物总览(200).then(设任务产物).catch(() => {})
        }
      } else if (事件.type === '专家团') {
        if (事件.阶段 === '开始') {
          设团队进度([])
          设团队说明(`${事件.团队} · ${事件.编排 || '并行'}${事件.说明 ? ` · ${事件.说明}` : ''}`)
        } else if (事件.阶段 === '成员' || 事件.阶段 === '团长') {
          设团队进度((旧) => [
            ...旧.filter((项) => !(项.名称 === (事件.成员 || '') && 项.角色 === (事件.角色 || (事件.阶段 === '团长' ? '团长' : '成员')))),
            {
              名称: 事件.成员 || '成员',
              摘要: 事件.摘要 || '',
              阶段: 事件.阶段 === '团长' ? '团长' : '成员',
              角色: 事件.角色 || (事件.阶段 === '团长' ? '团长' : '成员'),
              成功: 事件.成功,
              耗时ms: 事件.耗时ms
            }
          ])
        } else if (事件.阶段 === '完成') {
          设团队说明(`${事件.团队} · ${事件.说明 || '已收齐'}`)
        } else if (事件.阶段 === '失败') {
          设团队说明(`${事件.团队 || '专家团'} · 失败：${事件.说明 || '未知错误'}`)
        }
      } else if (事件.type === '排队取消') {
        后台现场.current.delete(会话id)
        现场缓存.current.delete(会话id)
        设忙集合((旧) => {
          if (!旧.has(会话id)) return 旧
          const 新 = new Set(旧)
          新.delete(会话id)
          return 新
        })
        if (会话id === 当前引用.current) {
          设消息们((旧) => 旧.filter((项) => !(项.id.startsWith('本地_') && 项.conversationId === 会话id)))
          设聊天错误(事件.message)
          自动清错误(2200)
        }
      } else if (是收尾) {
        设连接状态('')
        后台现场.current.delete(会话id)
        现场缓存.current.delete(会话id)
        设忙集合((旧) => {
          if (!旧.has(会话id)) return 旧
          const 新 = new Set(旧)
          新.delete(会话id)
          return 新
        })
        if (事件.type === '错误' && 会话id === 当前引用.current) {
          // U2：先给约 500ms 的“正在连接模型…”加载过渡，再切换为错误提示
          设聊天错误带过渡(事件.message || '本轮失败，但没有返回具体原因')
        }
        const 下一条 = 待发队列.current[会话id]?.shift()
        设队列数(Object.values(待发队列.current).reduce((总, 队) => 总 + 队.length, 0))
        if (下一条) window.setTimeout(() => { void 发送引用.current?.(下一条) }, 0)
        void 桥.消息.列表(会话id, 消息载入条数最新.current)
          .then((列表) => {
            if (会话id !== 当前引用.current) return
            设消息们(列表)
            // 后端已把错误落成 assistant 消息时，撤掉输入框上方的兜底条，避免同一句错误显示两遍
            if (事件.type === '错误' && 列表.some((项) => 项.role === 'assistant' && String(项.content || '').includes(事件.message))) {
              清聊天错误计时()
              设聊天错误('')
            }
            if (事件.type === '完成' && 自动朗读参考.current) {
              const 最后 = [...列表].reverse().find((项) => 项.role === 'assistant' && String(项.content || '').trim())
              if (最后) window.setTimeout(() => { void 朗读文本(String(最后.content || '')) }, 60)
            }
          })
          .catch(() => {})
        void 刷新任务步()
        void 桥.任务.产物总览(200).then(设任务产物).catch(() => {})
        void 桥.任务.列表(120).then(设任务总览).catch(() => {})
        if (会话id === 当前引用.current) {
          // 工具卡不能随完成一起消失：它是这一轮做过什么的唯一证据
          const 待留推理 = 增缓冲.current.推理
            .filter((行) => 行.标签 === '路由')
            .slice(-3)
          增缓冲.current.文本 = ''
          增缓冲.current.思考 = ''
          增缓冲.current.推理 = []
          if (增缓冲.current.帧) window.cancelAnimationFrame(增缓冲.current.帧)
          增缓冲.current.帧 = 0
          现场缓存.current.delete(会话id)
          设流((旧) => ({
            ...空流状态,
            推理: [...旧.推理.filter((行) => 行.标签 === '路由'), ...待留推理].slice(-3)
          }))
        } else {
          // 非当前会话收尾：它的现场留在缓存里也没用了，用户切回来会从数据库读到完整消息
          现场缓存.current.delete(会话id)
        }
        void 拉会话()
      }
    })
    return 停
  }, [])
}
