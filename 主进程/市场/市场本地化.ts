/**
 * 外部市场展示文本本地化。
 *
 * 只处理名称、简介、分类、标签这类展示字段，不碰安装命令、包名和凭据。
 * 成功结果按原文缓存在当前进程内；模型不可用时原样返回，界面会明确标注未完成，
 * 不编造中文名称冒充翻译结果。
 */
import type { 消息负载 } from '../模型中枢/传输'
import { 取能力, 取能力模块 } from '../内核/能力'

const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '市场')
const { 一次性对话 } = 模型客户端
import type { 市场本地化结果, 市场本地化输入 } from '../../共享/类型'

// 设置能力经内核派发，调用方 '市场'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '市场')

const 单批上限 = 24
const 缓存上限 = 600
const 缓存 = new Map<string, 市场本地化结果>()

function 有英文(文本: string): boolean {
  return /[A-Za-z]{2,}/.test(文本)
}

function 条目键(项: 市场本地化输入): string {
  return [项.名称, 项.简介, 项.分类.join('|'), 项.标签.join('|')].join('\u0001')
}

function 清理文本(值: unknown, 上限: number, 原值: string): string {
  if (typeof 值 !== 'string') return 原值
  const 文本 = 值.trim().replace(/\s+/g, ' ').slice(0, 上限)
  return 文本 || 原值
}

function 清理列表(值: unknown, 上限: number, 原值: string[]): string[] {
  if (!Array.isArray(值)) return 原值
  return [...new Set(值.flatMap((项) => typeof 项 === 'string' ? [项.trim().slice(0, 18)] : []).filter(Boolean))].slice(0, 上限)
}

function 原样(项: 市场本地化输入, 已本地化: boolean): 市场本地化结果 {
  return {
    名称: 项.名称,
    简介: 项.简介,
    分类: 项.分类,
    标签: 项.标签,
    已本地化
  }
}

function 提取JSON(原文: string): unknown {
  const 文本 = 原文.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()
  const 左 = 文本.indexOf('{')
  const 右 = 文本.lastIndexOf('}')
  if (左 < 0 || 右 <= 左) throw new Error('模型没有返回 JSON 对象')
  return JSON.parse(文本.slice(左, 右 + 1))
}

async function 请求一批(条目们: 市场本地化输入[]): Promise<市场本地化结果[]> {
  const 设置 = 读取设置()
  const 载荷 = 条目们.map((项, 序) => ({
    序号: 序,
    名称: 项.名称,
    简介: 项.简介.slice(0, 240),
    分类: 项.分类,
    标签: 项.标签
  }))
  const 消息: 消息负载[] = [
    {
      role: 'system',
      content: [
        '你是软件内库市场的中文本地化编辑器。',
        '把输入条目的名称、简介、分类、标签翻译成简体中文，保持产品含义准确、简洁、自然。',
        '品牌名可音译或在中文后保留原文；命令、包名、URL、代码、版本号、作者名保持原样，不翻译、不改写。',
        '不要添加原文没有的功能、承诺或评价，不要遗漏条目。',
        '只输出一个 JSON 对象：{"items":[{"序号":0,"名称":"…","简介":"…","分类":["…"],"标签":["…"]}]}。'
      ].join('\n')
    },
    { role: 'user', content: JSON.stringify({ items: 载荷 }) }
  ]
  const 原文 = await 一次性对话(设置, 消息, {
    temperature: 0.2,
    maxTokens: Math.min(8192, 900 + 条目们.length * 180),
    记录用量: true
  })
  const 根 = 提取JSON(原文) as Record<string, unknown>
  const 列表 = Array.isArray(根.items) ? 根.items : []
  if (!列表.length) throw new Error('模型没有返回本地化条目')
  return 条目们.map((项, 默认序号) => {
    const 匹配 = 列表.find((候选) => {
      if (!候选 || typeof 候选 !== 'object') return false
      const 对象 = 候选 as Record<string, unknown>
      return Number(对象.序号) === 默认序号 || 对象.序号 === 默认序号
    }) as Record<string, unknown> | undefined
    if (!匹配) return 原样(项, false)
    return {
      名称: 清理文本(匹配.名称, 60, 项.名称),
      简介: 清理文本(匹配.简介, 500, 项.简介),
      分类: 清理列表(匹配.分类, 12, 项.分类),
      标签: 清理列表(匹配.标签, 12, 项.标签),
      已本地化: true
    }
  })
}

export async function 本地化市场条目(输入: 市场本地化输入[]): Promise<市场本地化结果[]> {
  const 条目们 = 输入.slice(0, 120)
  if (!条目们.length) return []
  const 结果 = new Array<市场本地化结果>(条目们.length)
  const 待处理: { 序: number; 项: 市场本地化输入; 键: string }[] = []

  for (let 序 = 0; 序 < 条目们.length; 序 += 1) {
    const 项 = 条目们[序]
    const 键 = 条目键(项)
    const 命中 = 缓存.get(键)
    if (命中) {
      结果[序] = { ...命中, 分类: [...命中.分类], 标签: [...命中.标签] }
      continue
    }
    if (!有英文(项.名称) && !有英文(项.简介) && !项.分类.some(有英文) && !项.标签.some(有英文)) {
      结果[序] = 原样(项, true)
      缓存.set(键, 结果[序])
      continue
    }
    待处理.push({ 序, 项, 键 })
  }

  for (let 起 = 0; 起 < 待处理.length; 起 += 单批上限) {
    const 批 = 待处理.slice(起, 起 + 单批上限)
    try {
      const 本地化 = await 请求一批(批.map((项) => 项.项))
      for (let i = 0; i < 批.length; i += 1) {
        const 项 = 批[i]
        const 值 = 本地化[i] || 原样(项.项, false)
        结果[项.序] = 值
        if (值.已本地化) {
          缓存.set(项.键, 值)
          if (缓存.size > 缓存上限) {
            const 最旧 = 缓存.keys().next().value
            if (最旧) 缓存.delete(最旧)
          }
        }
      }
    } catch {
      for (const 项 of 批) 结果[项.序] = 原样(项.项, false)
    }
  }

  return 结果.map((项, 序) => 项 || 原样(条目们[序], false))
}
