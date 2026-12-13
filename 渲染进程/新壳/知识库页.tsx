/**
 * 知识库统一首页。
 *
 * 本地资料、任务产物与待办都收在这一页：资料页负责导入、索引、语义状态、
 * 文档预览和召回测试；产物与待办作为同页签切换，不再保留独立「知识」入口。
 */
import { useEffect, useMemo, useState } from 'react'
import type {
  索引进度,
  知识库统计,
  知识库嵌入状态,
  知识库重排状态,
  知识文档摘要,
  知识集合摘要,
  知识片段,
  知识连接器,
  知识连接器类型,
  知识同步状态
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 确认 } from '../组件/确认框'
import { 反馈提示 } from '../组件/提示框'
import { 搜索框 } from '../组件/搜索框'
import { 资料库面 } from './资源页'
import { 成长面 } from './成长'
import { 错误文本 } from './反馈'
import { 加载失败, 载入占位 } from './状态块'
import { 页面路径条 } from './页面路径条'

export type 知识库页签 = '文档' | '产物' | '待办'

const 知识库签名: Record<知识库页签, string> = {
  文档: '知识文档',
  产物: '任务产物',
  待办: '待办'
}

type 文档类型 = 'markdown' | 'pdf' | 'docx' | 'xlsx' | 'code' | 'text' | 'other'

function 类型标签(类型?: string): { 文: string; 类: 文档类型 } {
  const 规范 = (类型 || 'other') as 文档类型
  const 文案: Record<文档类型, string> = {
    markdown: 'MD',
    pdf: 'PDF',
    docx: 'DOC',
    xlsx: 'XLS',
    code: 'CODE',
    text: 'TXT',
    other: '文件'
  }
  return { 文: 文案[规范] || '文件', 类: 规范 }
}

function 大小文本(字节?: number): string {
  const 值 = Number(字节 || 0)
  if (!值) return ''
  if (值 < 1024) return `${值} B`
  if (值 < 1024 * 1024) return `${(值 / 1024).toFixed(1)} KB`
  return `${(值 / 1024 / 1024).toFixed(1)} MB`
}

function 日期文本(时间?: number): string {
  if (!时间) return ''
  const 值 = new Date(时间)
  return `${值.getFullYear()}-${String(值.getMonth() + 1).padStart(2, '0')}-${String(值.getDate()).padStart(2, '0')}`
}

const 连接器类型名: Record<知识连接器类型, string> = {
  obsidian: 'Obsidian',
  notion: 'Notion',
  folder: '本地文件夹',
  rss: 'RSS / Atom',
  ima: 'IMA 知识库'
}

interface 连接器草稿 {
  id?: string
  名称: string
  类型: 知识连接器类型
  启用: boolean
  vaultPath: string
  watchPath: string
  feeds: string
  integrationToken: string
  databaseIds: string
  imaClientId: string
  imaApiKey: string
  imaKnowledgeBaseIds: string
  imaHasKey: boolean
  interval: number
}

function 空草稿(): 连接器草稿 {
  return {
    名称: '',
    类型: 'folder',
    启用: true,
    vaultPath: '',
    watchPath: '',
    feeds: '',
    integrationToken: '',
    databaseIds: '',
    imaClientId: '',
    imaApiKey: '',
    imaKnowledgeBaseIds: '',
    imaHasKey: false,
    interval: 300
  }
}

function 草稿来自(连接器: 知识连接器): 连接器草稿 {
  return {
    id: 连接器.id,
    名称: 连接器.名称,
    类型: 连接器.类型,
    启用: 连接器.启用,
    vaultPath: String(连接器.配置.vaultPath || ''),
    watchPath: String(连接器.配置.watchPath || ''),
    feeds: (连接器.配置.feeds || []).join('\n'),
    integrationToken: String(连接器.配置.integrationToken || ''),
    databaseIds: (连接器.配置.databaseIds || []).join('\n'),
    imaClientId: String(连接器.配置.imaClientId || ''),
    imaApiKey: '',
    imaKnowledgeBaseIds: (连接器.配置.imaKnowledgeBaseIds || []).join('\n'),
    imaHasKey: Boolean(连接器.配置.imaHasKey),
    interval: Number(连接器.配置.interval || 300)
  }
}

function 连接器摘要(连接器: 知识连接器): string {
  if (连接器.类型 === 'obsidian') return String(连接器.配置.vaultPath || '未设置仓库目录')
  if (连接器.类型 === 'folder') return String(连接器.配置.watchPath || '未设置文件夹')
  if (连接器.类型 === 'rss') return `${(连接器.配置.feeds || []).length} 个订阅源`
  if (连接器.类型 === 'ima') {
    const 数量 = (连接器.配置.imaKnowledgeBaseIds || []).length
    return 数量 > 0 ? `${数量} 个 IMA 知识库` : '全部可访问 IMA 知识库'
  }
  return `${(连接器.配置.databaseIds || []).length} 个 Notion 数据库`
}

export function 知识库面(属性: {
  on去设置页?: (页: string) => void
  on打开会话?: (会话id: string) => void
  初始搜索?: string
  搜索键?: number
  初始页签?: 知识库页签
  页签键?: number
}) {
  const [页签, 设页签] = useState<知识库页签>(属性.初始页签 || '文档')
  const [产物词, 设产物词] = useState('')
  const [统计, 设统计] = useState<知识库统计 | null>(null)
  const [文档们, 设文档们] = useState<知识文档摘要[]>([])
  const [集合们, 设集合们] = useState<知识集合摘要[]>([])
  const [嵌入, 设嵌入] = useState<知识库嵌入状态 | null>(null)
  const [重排, 设重排] = useState<知识库重排状态 | null>(null)
  const [连接器们, 设连接器们] = useState<知识连接器[]>([])
  const [同步表, 设同步表] = useState<Record<string, 知识同步状态>>({})
  const [连接器开, 设连接器开] = useState(false)
  const [连接器草稿, 设连接器草稿] = useState<连接器草稿>(空草稿)
  const [连接器保存中, 设连接器保存中] = useState(false)
  const [同步中, 设同步中] = useState('')
  const [标签编辑, 设标签编辑] = useState<{ 标题: string; 值: string } | null>(null)
  const [摘要中, 设摘要中] = useState('')
  const [知识目录, 设知识目录] = useState('')
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const [刷新中, 设刷新中] = useState(false)
  const [导入中, 设导入中] = useState(false)
  const [导出中, 设导出中] = useState(false)
  const [重建中, 设重建中] = useState(false)
  const [进度, 设进度] = useState<索引进度 | null>(null)
  const [集合筛选, 设集合筛选] = useState('全部')
  const [词, 设词] = useState(() => String(属性.初始搜索 || '').trim())
  const [展开表, 设展开表] = useState<Record<string, 知识片段[] | null>>({})
  const [召回词, 设召回词] = useState('')
  const [召回果, 设召回果] = useState<知识片段[] | null>(null)
  const [召回中, 设召回中] = useState(false)

  useEffect(() => {
    const 页 = document.querySelector('.x-知识库页')
    if (页 instanceof HTMLElement) 页.scrollTop = 0
  }, [页签])

  const 提示 = (文本: string) => 反馈提示(文本)
  const 打开任务会话 = 属性.on打开会话 || (() => undefined)

  const 读取 = async (显示载入 = false) => {
    if (显示载入) 设载入(true)
    设刷新中(true)
    设载入错误('')
    try {
      const [统计值, 文档值, 集合值, 嵌入值, 重排值, 连接器值, 设置] = await Promise.all([
        桥.知识库.统计(),
        桥.知识库.列表(),
        桥.知识库.集合列表(),
        桥.知识库.嵌入状态(),
        桥.知识库.重排状态(),
        桥.知识库.连接器列表(),
        桥.设置.读取()
      ])
      设统计(统计值)
      设文档们(文档值)
      设集合们(集合值)
      设嵌入(嵌入值)
      设重排(重排值)
      设连接器们(连接器值)
      设知识目录(String(设置.知识库目录 || ''))
    } catch (错误) {
      设载入错误(错误文本(错误))
    } finally {
      设载入(false)
      设刷新中(false)
    }
  }

  useEffect(() => {
    void 读取(true)
  }, [])

  useEffect(() => {
    if (属性.初始页签) 设页签(属性.初始页签)
  }, [属性.页签键, 属性.初始页签])

  useEffect(() => {
    return 桥.知识库.进度((状态) => {
      设进度(状态)
      if (状态.阶段 === '完成') {
        window.setTimeout(() => 设进度(null), 1500)
      }
    })
  }, [])

  useEffect(() => {
    const 值 = String(属性.初始搜索 || '').trim()
    if (!值) return
    if (属性.初始页签 === '产物') 设产物词(值)
    else 设词(值)
  }, [属性.搜索键, 属性.初始页签])

  useEffect(() => {
    return 桥.知识库.订阅同步((状态) => {
      设同步表((旧) => ({ ...旧, [状态.连接器id]: 状态 }))
      if (状态.状态 === '完成' || 状态.状态 === '错误') {
        void 读取()
      }
    })
  }, [])

  const 过滤文档 = useMemo(() => {
    const 键 = 词.trim().toLowerCase()
    return 文档们.filter((项) => {
      if (集合筛选 !== '全部' && 项.collection !== 集合筛选) return false
      if (!键) return true
      return `${项.title}${项.source}${项.collection}${(项.标签 || []).join(' ')}${项.摘要 || ''}`.toLowerCase().includes(键)
    })
  }, [文档们, 词, 集合筛选])

  const 导入 = async () => {
    if (导入中) return
    let 目录 = ''
    try {
      目录 = (await 桥.系统.选择目录('选择要导入知识库的文件夹', 知识目录)) || ''
    } catch (错误) {
      提示(`选择目录失败：${错误文本(错误)}`)
      return
    }
    if (!目录) return
    await 索引(目录)
  }

  const 索引 = async (目录?: string) => {
    if (导入中) return
    设导入中(true)
    设进度(null)
    try {
      const 结果 = await 桥.知识库.索引文件夹(目录 || undefined)
      const 未变 = 结果.未变 || 0
      提示(`索引完成：入库 ${结果.入库} 篇${未变 ? `，其中 ${未变} 篇内容未变已跳过` : ''}，跳过 ${结果.跳过.length} 个文件`)
      await 读取()
    } catch (错误) {
      提示(`索引失败：${错误文本(错误)}`)
    } finally {
      设导入中(false)
      设进度(null)
    }
  }

  const 重建 = async () => {
    if (重建中) return
    设重建中(true)
    try {
      const 概念数 = await 桥.知识库.重建概念索引()
      let 向量说明 = ''
      if (嵌入?.可用) {
        const 向量 = await 桥.知识库.重建向量索引()
        向量说明 = `，向量 ${向量.成功}/${向量.总数} 块`
      }
      提示(`索引已重建：概念 ${概念数} 块${向量说明}`)
      await 读取()
    } catch (错误) {
      提示(`重建失败：${错误文本(错误)}`)
    } finally {
      设重建中(false)
    }
  }

  const 导出知识 = async () => {
    if (导出中) return
    设导出中(true)
    try {
      const 结果 = await 桥.数据.导出知识库('md')
      提示(结果.message || (结果.ok ? '知识库已导出' : '导出未完成'))
    } catch (错误) {
      提示(`导出失败：${错误文本(错误)}`)
    } finally {
      设导出中(false)
    }
  }

  const 删除文档 = async (标题: string) => {
    if (!(await 确认(`删除知识文档「${标题}」？`, { 危险: true, 确认文字: '删除' }))) return
    try {
      await 桥.知识库.删除(标题)
      提示('已删除该知识文档。')
      await 读取()
    } catch (错误) {
      提示(`删除失败：${错误文本(错误)}`)
    }
  }

  const 移动文档 = async (标题: string, 集合: string) => {
    try {
      await 桥.知识库.设文档集合(标题, 集合)
      提示(`已移动到「${集合}」`)
      await 读取()
    } catch (错误) {
      提示(`移动失败：${错误文本(错误)}`)
    }
  }

  const 切换预览 = async (标题: string) => {
    if (展开表[标题] !== undefined) {
      设展开表((旧) => {
        const 新 = { ...旧 }
        delete 新[标题]
        return 新
      })
      return
    }
    设展开表((旧) => ({ ...旧, [标题]: null }))
    try {
      const 片段们 = await 桥.知识库.文档片段(标题, 3)
      设展开表((旧) => ({ ...旧, [标题]: 片段们 }))
    } catch (错误) {
      提示(`读取片段失败：${错误文本(错误)}`)
      设展开表((旧) => ({ ...旧, [标题]: [] }))
    }
  }

  const 跑召回 = async () => {
    const 查询 = 召回词.trim()
    if (!查询) {
      提示('先输入一个要测试的问题或关键词。')
      return
    }
    设召回中(true)
    try {
      const 集合 = 集合筛选 === '全部' ? undefined : 集合筛选
      设召回果(await 桥.知识库.检索(查询, 8, 集合))
      const [嵌入值, 重排值] = await Promise.all([桥.知识库.嵌入状态(), 桥.知识库.重排状态()])
      设嵌入(嵌入值)
      设重排(重排值)
    } catch (错误) {
      提示(`召回测试失败：${错误文本(错误)}`)
    } finally {
      设召回中(false)
    }
  }

  const 生成摘要 = async (标题?: string) => {
    const 键 = 标题 || '*'
    if (摘要中) return
    设摘要中(键)
    try {
      const 结果 = await 桥.知识库.生成摘要(标题)
      提示(结果.说明)
      await 读取()
    } catch (错误) {
      提示(`生成摘要失败：${错误文本(错误)}`)
    } finally {
      设摘要中('')
    }
  }

  const 保存标签 = async () => {
    if (!标签编辑) return
    const 标签们 = 标签编辑.值
      .split(/[,，\s]+/)
      .map((项) => 项.trim())
      .filter(Boolean)
    try {
      await 桥.知识库.设文档标签(标签编辑.标题, 标签们)
      提示(`已更新「${标签编辑.标题}」的标签`)
      设标签编辑(null)
      await 读取()
    } catch (错误) {
      提示(`保存标签失败：${错误文本(错误)}`)
    }
  }

  const 打开连接器 = (连接器?: 知识连接器) => {
    设连接器草稿(连接器 ? 草稿来自(连接器) : 空草稿())
    设连接器开(true)
  }

  const 选择连接器目录 = async (字段: 'vaultPath' | 'watchPath') => {
    try {
      const 目录 = await 桥.系统.选择目录('选择要同步的文件夹', 连接器草稿[字段])
      if (目录) 设连接器草稿((旧) => ({ ...旧, [字段]: 目录 }))
    } catch (错误) {
      提示(`选择目录失败：${错误文本(错误)}`)
    }
  }

  const 保存连接器表单 = async () => {
    if (连接器保存中) return
    const 名称 = 连接器草稿.名称.trim()
    if (!名称) {
      提示('先给连接器起一个名字。')
      return
    }
    if (连接器草稿.类型 === 'ima') {
      if (!连接器草稿.imaClientId.trim()) {
        提示('先填写 IMA Client ID。')
        return
      }
      if (!连接器草稿.imaApiKey.trim() && !(连接器草稿.id && 连接器草稿.imaHasKey)) {
        提示('先填写 IMA API Key。')
        return
      }
    }
    const 配置 = {
      ...(连接器草稿.类型 === 'obsidian' ? { vaultPath: 连接器草稿.vaultPath.trim() } : {}),
      ...(连接器草稿.类型 === 'folder' ? { watchPath: 连接器草稿.watchPath.trim() } : {}),
      ...(连接器草稿.类型 === 'rss'
        ? { feeds: 连接器草稿.feeds.split(/\n+/).map((项) => 项.trim()).filter(Boolean) }
        : {}),
      ...(连接器草稿.类型 === 'notion'
        ? {
            integrationToken: 连接器草稿.integrationToken.trim(),
            databaseIds: 连接器草稿.databaseIds.split(/\n+/).map((项) => 项.trim()).filter(Boolean)
          }
        : {}),
      ...(连接器草稿.类型 === 'ima'
        ? {
            imaClientId: 连接器草稿.imaClientId.trim(),
            imaApiKey: 连接器草稿.imaApiKey.trim(),
            imaKnowledgeBaseIds: 连接器草稿.imaKnowledgeBaseIds
              .split(/\n+/)
              .map((项) => 项.trim())
              .filter(Boolean)
          }
        : {}),
      interval: Math.max(60, Math.round(Number(连接器草稿.interval) || 300))
    }
    设连接器保存中(true)
    try {
      await 桥.知识库.保存连接器({
        id: 连接器草稿.id,
        名称,
        类型: 连接器草稿.类型,
        启用: 连接器草稿.启用,
        配置
      })
      提示(连接器草稿.id ? '连接器已更新。' : '连接器已添加。')
      设连接器开(false)
      await 读取()
    } catch (错误) {
      提示(`保存连接器失败：${错误文本(错误)}`)
    } finally {
      设连接器保存中(false)
    }
  }

  const 同步 = async (id?: string) => {
    const 键 = id || '*'
    if (同步中) return
    设同步中(键)
    try {
      const 结果 = await 桥.知识库.同步连接器(id)
      const 新增 = 结果.reduce((和, 项) => 和 + Number(项.新增数 || 0), 0)
      const 错 = 结果.filter((项) => 项.状态 === '错误')
      提示(错.length ? `同步完成，新增/更新 ${新增} 篇；${错.map((项) => `${项.名称}：${项.错误}`).join('；')}` : `同步完成，新增/更新 ${新增} 篇`)
      for (const 项 of 结果) 设同步表((旧) => ({ ...旧, [项.连接器id]: 项 }))
      await 读取()
    } catch (错误) {
      提示(`同步失败：${错误文本(错误)}`)
    } finally {
      设同步中('')
    }
  }

  const 删除连接器 = async (连接器: 知识连接器) => {
    if (!(await 确认(`删除连接器「${连接器.名称}」？已导入的文档不会删除。`, { 危险: true, 确认文字: '删除' }))) return
    try {
      await 桥.知识库.删除连接器(连接器.id)
      提示('连接器已删除，已导入的文档仍保留。')
      await 读取()
    } catch (错误) {
      提示(`删除连接器失败：${错误文本(错误)}`)
    }
  }

  const 通道标签 = (项: 知识片段) => {
    const 通道 = 项.命中通道
    if (!通道) return []
    const 标签: Array<{ 名: string; 分: number; 类: string }> = []
    if (通道.语义) 标签.push({ 名: '语义', 分: Number(项.通道分?.语义 || 0), 类: '语义' })
    if (通道.FTS) 标签.push({ 名: 'FTS', 分: Number(项.通道分?.FTS || 0), 类: 'FTS' })
    if (通道.概念) 标签.push({ 名: '概念', 分: Number(项.通道分?.概念 || 0), 类: '概念' })
    if (通道.字面) 标签.push({ 名: '字面', 分: Number(项.通道分?.字面 || 0), 类: '字面' })
    return 标签
  }

  const 页头 = (
    <header className="x-知识库头">
      <div className="x-知识库头文">
        <页面路径条
          标签="知识库路径"
          段们={[
            { 名: '知识库', 当前: 页签 === '文档', 去: 页签 === '文档' ? undefined : () => 设页签('文档') },
            { 名: 知识库签名[页签], 当前: true }
          ]}
        />
        <h1>知识库</h1>
        <p>本地资料、任务产物与待办都在这里；文档只在本机索引，不会上传。</p>
      </div>
      {页签 === '文档' ? (
        <div className="x-知识库头钮">
          <button type="button" className="x-资源次钮" disabled={刷新中} onClick={() => void 读取()}>
            {刷新中 ? '刷新中…' : '刷新'}
          </button>
          <button type="button" className="x-资源次钮" disabled={导出中 || !统计?.文档数} onClick={() => void 导出知识()}>
            {导出中 ? '导出中…' : '导出'}
          </button>
          <button type="button" className="x-资源次钮" disabled={导入中} onClick={() => void 索引()}>
            {导入中 ? '索引中…' : '索引默认目录'}
          </button>
          <button type="button" className="x-资源主钮" disabled={导入中} onClick={() => void 导入()}>
            {导入中 ? '导入中…' : '导入资料'}
          </button>
        </div>
      ) : null}
    </header>
  )

  const 签条 = (
    <div className="x-知识库签条">
      <nav className="x-资源签" role="tablist" aria-label="知识库内容">
        {(Object.keys(知识库签名) as 知识库页签[]).map((项) => (
          <button
            key={项}
            type="button"
            role="tab"
            aria-selected={页签 === 项}
            data-知识库签={项}
            data-选={页签 === 项 ? '是' : '否'}
            onClick={() => 设页签(项)}
          >
            {知识库签名[项]}
          </button>
        ))}
      </nav>
    </div>
  )

  if (页签 === '文档' && 载入 && !统计) {
    return (
      <section className="x-知识库页 x-知识库Win11">
        {页头}
        {签条}
        <载入占位 标题="正在读取本地知识库…" 说明="文档、集合、向量状态与召回配置会一起回来。" />
      </section>
    )
  }

  if (页签 === '文档' && 载入错误 && !统计) {
    return (
      <section className="x-知识库页 x-知识库Win11">
        {页头}
        {签条}
        <加载失败 标题="知识库读取失败" 详情={载入错误} 重试={() => void 读取(true)} 重试中={载入} />
      </section>
    )
  }

  return (
    <section className="x-知识库页 x-知识库Win11">
      {页头}
      {签条}

      {页签 === '产物' ? (
        <div className="x-知识库工条">
          <搜索框
            类名="x-资源搜 x-知识搜"
            值={产物词}
            改值={设产物词}
            占位="搜任务目标或文件名"
            标签="搜索任务产物"
          />
        </div>
      ) : null}

      {页签 === '文档' ? (
        <>
      <section className="x-知识库概览卡" aria-label="知识概览">
        <div className="x-知识库概览头">
          <strong>知识概览</strong>
          <span>本机索引状态</span>
        </div>
        <div className="x-知识库统计">
          {[
            ['文档', 统计?.文档数 || 0],
            ['片段', 统计?.块数 || 0],
            ['集合', 统计?.集合数 || 0],
            ['标签', 统计?.标签数 || 0],
            ['已向量化', 统计?.已向量化 || 0],
            ['外部连接', 统计?.外部连接器数 || 0]
          ].map(([名, 值]) => (
            <div key={String(名)} className="x-知识库统计项">
              <strong>{值}</strong>
              <span>{名}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="x-知识库能力卡" aria-label="检索能力">
        <div className="x-知识库能力头">
          <strong>检索能力</strong>
          <span>本地嵌入与精排</span>
        </div>
      <div className="x-知识库嵌入" data-可用={嵌入?.可用 ? '是' : '否'} data-运行={嵌入?.运行中 ? '是' : '否'}>
        <span className="x-知识库嵌入标" aria-hidden="true">{嵌入?.可用 ? '✓' : '○'}</span>
        <div className="x-知识库嵌入文">
          <strong>语义检索</strong>
          <span>
            {嵌入?.可用
              ? `${嵌入.模型名 || '本地嵌入模型'}${嵌入.维度 ? ` · ${嵌入.维度} 维` : ''}${嵌入.运行中 ? ' · 运行中' : ' · 待加载'}${嵌入.缓存数 ? ` · 缓存 ${嵌入.缓存数}` : ''}`
              : 嵌入?.说明 || '未安装本地嵌入模型，当前退回 FTS5 + 概念检索'}
          </span>
        </div>
        <div className="x-知识库嵌入钮">
          {嵌入?.可用 ? (
            <span className="x-知识库小字">{统计?.向量模型 || '向量索引可用'}</span>
          ) : (
            <button type="button" className="x-资源次钮" onClick={() => 属性.on去设置页?.('模型')}>
              去安装嵌入模型
            </button>
          )}
        </div>
      </div>

      <div className="x-知识库嵌入" data-可用={重排?.可用 ? '是' : '否'} data-运行={重排?.运行中 ? '是' : '否'}>
        <span className="x-知识库嵌入标" aria-hidden="true">{重排?.可用 ? '✓' : '○'}</span>
        <div className="x-知识库嵌入文">
          <strong>精排</strong>
          <span>
            {重排?.可用
              ? `${重排.模型名 || '本地重排模型'}${重排.运行中 ? ' · 运行中' : ' · 待加载'}${重排.端口 ? ` · 端口 ${重排.端口}` : ''}`
              : 重排?.说明 || '未安装本地重排模型；当前按融合分排序'}
          </span>
        </div>
        <div className="x-知识库嵌入钮">
          {重排?.可用 ? (
            <span className="x-知识库小字">Cross-Encoder · 前 12 条精排</span>
          ) : (
            <button type="button" className="x-资源次钮" onClick={() => 属性.on去设置页?.('知识库')}>
              去配置重排
            </button>
          )}
        </div>
      </div>
      </section>

      {进度 ? (
        <div className="x-知识库进度" role="status">
          <div>
            <strong>{进度.阶段}</strong>
            <span>{进度.总数 ? `${进度.已处理}/${进度.总数}` : ''}{进度.当前 ? ` · ${进度.当前}` : ''}</span>
          </div>
        </div>
      ) : null}

      <div className="x-知识库布局">
        <div className="x-知识库主列">
          <section className="x-知识库文档区" aria-label="知识文档">
            <div className="x-知识库文档区头">
              <div>
                <strong>知识文档</strong>
                <span>{文档们.length} 篇 · {统计?.块数 || 0} 块</span>
              </div>
              <span className="x-知识库文档区标">本机索引</span>
            </div>
            <div className="x-知识库工具条">
            <div className="x-知识库筛选" role="group" aria-label="按集合筛选文档">
              <button type="button" data-选={集合筛选 === '全部' ? '是' : '否'} onClick={() => 设集合筛选('全部')}>
                全部 <span>{文档们.length}</span>
              </button>
              {集合们.map((项) => (
                <button
                  key={项.name}
                  type="button"
                  data-选={集合筛选 === 项.name ? '是' : '否'}
                  onClick={() => 设集合筛选(项.name)}
                >
                  {项.name} <span>{项.文档数}</span>
                </button>
              ))}
            </div>
            <label className="x-知识库搜索壳">
              <span className="x-知识库搜索图标" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                  <circle cx="10.5" cy="10.5" r="6.5" />
                  <path d="m15.5 15.5 4.5 4.5" />
                </svg>
              </span>
              <input
                className="x-知识库搜索"
                value={词}
                placeholder="搜标题、摘要、标签或来源"
                aria-label="搜索知识文档"
                onChange={(事件) => 设词(事件.target.value)}
              />
            </label>
          </div>

          {过滤文档.length === 0 ? (
            <div className="x-知识库空">
              <span className="x-知识库空图" aria-hidden="true">
                <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 19h17l4 5h25v26a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4Z" />
                  <path d="M9 24h46M23 35h18M23 42h12" />
                </svg>
              </span>
              <strong>{文档们.length === 0 ? '还没有知识文档' : '没有匹配的文档'}</strong>
              <span>{文档们.length === 0 ? '导入一个文件夹，Markdown、TXT、PDF、Word、Excel 都可以。' : '换一个关键词或集合筛选。'}</span>
              {文档们.length === 0 ? (
                <button type="button" className="x-资源主钮" disabled={导入中} onClick={() => void 导入()}>
                  导入资料
                </button>
              ) : null}
            </div>
          ) : (
            <div className="x-知识库文档列">
              {过滤文档.map((项) => {
                const 类型 = 类型标签(项.文档类型)
                const 展开 = 展开表[项.title] !== undefined
                return (
                  <article key={项.title} className="x-知识库文档" data-展开={展开 ? '是' : '否'}>
                    <div className="x-知识库文档头">
                      <span className="x-知识库类型" data-类型={类型.类}>{类型.文}</span>
                      <strong className="x-知识库文档题">{项.title}</strong>
                      {项.导入时间 ? <span className="x-知识库日期">{日期文本(项.导入时间)}</span> : null}
                    </div>
                    <p className="x-知识库文档摘要">{项.摘要 || '暂无摘要；可点「生成摘要」补上。'}</p>
                    <div className="x-知识库摘要行">
                      <span className="x-知识库摘要源" data-源={项.摘要来源 || '空'}>
                        {项.摘要来源 === '模型' ? '模型摘要' : 项.摘要来源 === '抽取' ? '抽取摘要' : '无摘要'}
                      </span>
                      <button
                        type="button"
                        className="x-知识库文钮"
                        disabled={Boolean(摘要中)}
                        onClick={() => void 生成摘要(项.title)}
                      >
                        {摘要中 === 项.title ? '生成中…' : 项.摘要来源 === '模型' ? '重新生成' : '生成摘要'}
                      </button>
                    </div>
                    <div className="x-知识库标签行">
                      {项.标签?.length ? (
                        <>
                          {项.标签.map((标签) => <span key={标签} className="x-知识库标签">{标签}</span>)}
                        </>
                      ) : (
                        <span className="x-知识库小字">暂无标签</span>
                      )}
                      <button
                        type="button"
                        className="x-知识库文钮"
                        onClick={() => 设标签编辑({ 标题: 项.title, 值: (项.标签 || []).join(', ') })}
                      >
                        编辑标签
                      </button>
                    </div>
                    <div className="x-知识库文档元">
                      <span>{项.source || '本机导入'}</span>
                      <span>集合：{项.collection || '默认'}</span>
                      <span>{项.块数} 块 · {项.字数} 字</span>
                      {项.文件大小 ? <span>{大小文本(项.文件大小)}</span> : null}
                    </div>
                    <div className="x-知识库文档钮">
                      <button type="button" onClick={() => void 切换预览(项.title)}>{展开 ? '收起片段' : '展开片段'}</button>
                      <select
                        value={项.collection}
                        title="移动到其他集合"
                        onChange={(事件) => void 移动文档(项.title, 事件.target.value)}
                      >
                        {集合们.map((集) => <option key={集.name} value={集.name}>{集.name}</option>)}
                      </select>
                      <button type="button" className="x-知识库危险" onClick={() => void 删除文档(项.title)}>删除</button>
                    </div>
                    {展开 ? (
                      <div className="x-知识库片段">
                        {展开表[项.title] === null ? (
                          <span className="x-知识库小字">正在读取片段…</span>
                        ) : (展开表[项.title] || []).length === 0 ? (
                          <span className="x-知识库小字">没有可预览的片段。</span>
                        ) : (
                          (展开表[项.title] || []).map((片) => (
                            <div key={片.id} className="x-知识库片段项">
                              <span className="x-知识库片段序">#{片.id}</span>
                              <span className="x-知识库片段文">{片.content.slice(0, 260)}{片.content.length > 260 ? '…' : ''}</span>
                            </div>
                          ))
                        )}
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>
          )}
          </section>
        </div>

        <aside className="x-知识库侧列">
          <section className="x-知识库卡">
            <div className="x-知识库卡头">
              <strong>索引与维护</strong>
              <span>{统计?.文档数 || 0} 篇 · {统计?.块数 || 0} 块</span>
            </div>
            <div className="x-知识库目录" title={知识目录}>
              <span>默认目录</span>
              <strong>{知识目录 || '未设置'}</strong>
            </div>
            <div className="x-知识库卡钮">
              <button type="button" className="x-资源次钮" onClick={() => 属性.on去设置页?.('知识库')}>检索设置</button>
              <button type="button" className="x-资源次钮" disabled={重建中 || 导入中} onClick={() => void 重建()}>
                {重建中 ? '重建中…' : '重建索引'}
              </button>
              <button type="button" className="x-资源次钮" disabled={Boolean(摘要中)} onClick={() => void 生成摘要()}>
                {摘要中 === '*' ? '生成中…' : '补齐模型摘要'}
              </button>
            </div>
            <p className="x-知识库小字">
              重建会重算概念倒排；嵌入模型可用时同时重算向量。文档内容未变化时，导入会自动跳过。
            </p>
          </section>

          <section className="x-知识库卡">
            <div className="x-知识库卡头">
              <strong>外部资料</strong>
              <button type="button" className="x-知识库文钮" onClick={() => 打开连接器()}>
                添加连接器
              </button>
            </div>
            {连接器们.length === 0 ? (
              <p className="x-知识库小字">
                接入 Obsidian、Notion、本地文件夹、RSS 或 IMA。同步后和本地文档一样切块、向量化和召回。
              </p>
            ) : (
              <div className="x-知识库连接器列">
                {连接器们.map((连接器) => {
                  const 状态 = 同步表[连接器.id]
                  const 当前状态 = 状态?.状态 || 连接器.状态
                  return (
                    <div key={连接器.id} className="x-知识库连接器" data-状态={当前状态}>
                      <div className="x-知识库连接器头">
                        <strong>{连接器.名称}</strong>
                        <span className="x-知识库连接器类型">{连接器类型名[连接器.类型]}</span>
                        {连接器.启用 ? null : <span className="x-知识库连接器停">已停用</span>}
                      </div>
                      <div className="x-知识库连接器摘">{连接器摘要(连接器)}</div>
                      <div className="x-知识库连接器状">
                        <span>{当前状态}</span>
                        <span>{连接器.上次同步 ? `上次 ${日期文本(连接器.上次同步)}` : '尚未同步'}</span>
                        {连接器.新增数 ? <span>+{连接器.新增数}</span> : null}
                      </div>
                      {状态?.错误 || 连接器.错误 ? (
                        <div className="x-知识库连接器错">{状态?.错误 || 连接器.错误}</div>
                      ) : null}
                      <div className="x-知识库连接器钮">
                        <button type="button" disabled={同步中 === 连接器.id || 当前状态 === '同步中'} onClick={() => void 同步(连接器.id)}>
                          {同步中 === 连接器.id || 当前状态 === '同步中' ? '同步中…' : '立即同步'}
                        </button>
                        <button type="button" onClick={() => 打开连接器(连接器)}>编辑</button>
                        <button type="button" className="x-知识库危险" onClick={() => void 删除连接器(连接器)}>删除</button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            {连接器们.some((项) => 项.启用) ? (
              <button
                type="button"
                className="x-资源次钮 x-知识库同步全部"
                disabled={Boolean(同步中)}
                onClick={() => void 同步()}
              >
                {同步中 === '*' ? '同步中…' : '同步全部启用的连接器'}
              </button>
            ) : null}
          </section>

          <section className="x-知识库卡 x-知识库召回卡">
            <div className="x-知识库卡头">
              <strong>召回测试</strong>
              <span>看命中通道</span>
            </div>
            <p className="x-知识库小字">输入一个真实问题，检查会召回哪些片段，以及命中的是语义、FTS、概念还是字面。</p>
            <div className="x-知识库召回条">
              <input
                className="x-输入小 x-知识库搜索"
                value={召回词}
                placeholder="例如：容器怎么配置"
                onChange={(事件) => 设召回词(事件.target.value)}
                onKeyDown={(事件) => { if (事件.key === 'Enter') void 跑召回() }}
              />
              <button type="button" className="x-资源主钮" disabled={召回中} onClick={() => void 跑召回()}>
                {召回中 ? '检索中…' : '测试'}
              </button>
            </div>
            {召回果 === null ? null : 召回果.length === 0 ? (
              <div className="x-知识库空小">没有召回片段。换一个更接近原文的说法，或先导入资料。</div>
            ) : (
              <div className="x-知识库召回果">
                {召回果.map((项, 序) => (
                  <div key={`${项.id}_${序}`} className="x-知识库召回项">
                    <div className="x-知识库召回通道">
                      {通道标签(项).map((标) => (
                        <span key={标.名} className="x-知识库通道" data-通道={标.类}>
                          {标.名}{标.分 ? ` ${标.分.toFixed(2)}` : ''}
                        </span>
                      ))}
                      {typeof 项.重排分 === 'number' ? (
                        <span className="x-知识库通道" data-通道="重排">重排 {项.重排分.toFixed(3)}</span>
                      ) : null}
                    </div>
                    <div className="x-知识库召回头">
                      <strong>{项.title || '未命名文档'}</strong>
                      <span>{Number(项.score || 0).toFixed(2)}</span>
                    </div>
                    <p>{项.content.slice(0, 180)}{项.content.length > 180 ? '…' : ''}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>
        </>
      ) : 页签 === '产物' ? (
        <资料库面
          嵌入
          搜索词={产物词}
          on搜索词={设产物词}
          on打开会话={打开任务会话}
        />
      ) : (
        <成长面 嵌入 固定页="待办" />
      )}

      {页签 === '文档' && 标签编辑 ? (
        <div className="x-知识库遮罩" role="presentation" onMouseDown={(事件) => { if (事件.target === 事件.currentTarget) 设标签编辑(null) }}>
          <div className="x-知识库弹" role="dialog" aria-modal="true" aria-label="编辑文档标签">
            <div className="x-知识库弹头">
              <div>
                <strong>编辑标签</strong>
                <span>{标签编辑.标题}</span>
              </div>
              <button type="button" className="x-知识库弹关" onClick={() => 设标签编辑(null)} aria-label="关闭">×</button>
            </div>
            <label className="x-知识库字段">
              <span>标签（逗号或空格分隔，最多 12 个）</span>
              <input
                className="x-输入"
                autoFocus
                value={标签编辑.值}
                onChange={(事件) => 设标签编辑({ ...标签编辑, 值: 事件.target.value })}
                onKeyDown={(事件) => { if (事件.key === 'Enter') void 保存标签() }}
                placeholder="例如：Kubernetes, 部署, 运维"
              />
            </label>
            <div className="x-知识库弹底">
              <button type="button" className="x-资源次钮" onClick={() => 设标签编辑(null)}>取消</button>
              <button type="button" className="x-资源主钮" onClick={() => void 保存标签()}>保存标签</button>
            </div>
          </div>
        </div>
      ) : null}

      {页签 === '文档' && 连接器开 ? (
        <div className="x-知识库遮罩" role="presentation" onMouseDown={(事件) => { if (事件.target === 事件.currentTarget) 设连接器开(false) }}>
          <div className="x-知识库弹 x-知识库连接器弹" role="dialog" aria-modal="true" aria-label={连接器草稿.id ? '编辑连接器' : '添加连接器'}>
            <div className="x-知识库弹头">
              <div>
                <strong>{连接器草稿.id ? '编辑连接器' : '添加外部资料'}</strong>
                <span>同步后与本地文档一样参与切块、向量化和召回</span>
              </div>
              <button type="button" className="x-知识库弹关" onClick={() => 设连接器开(false)} aria-label="关闭">×</button>
            </div>

            <div className="x-知识库字段行">
              <label className="x-知识库字段">
                <span>名称</span>
                <input
                  className="x-输入"
                  autoFocus
                  value={连接器草稿.名称}
                  onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, 名称: 事件.target.value }))}
                  placeholder="例如：我的 Obsidian 笔记"
                />
              </label>
              <label className="x-知识库字段">
                <span>类型</span>
                <select
                  className="x-输入"
                  value={连接器草稿.类型}
                  onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, 类型: 事件.target.value as 知识连接器类型 }))}
                >
                  <option value="folder">本地文件夹</option>
                  <option value="obsidian">Obsidian 仓库</option>
                  <option value="rss">RSS / Atom</option>
                  <option value="notion">Notion 数据库</option>
                  <option value="ima">IMA 知识库</option>
                </select>
              </label>
            </div>

            {连接器草稿.类型 === 'obsidian' ? (
              <label className="x-知识库字段">
                <span>Obsidian 仓库根目录</span>
                <div className="x-知识库路径行">
                  <input
                    className="x-输入"
                    value={连接器草稿.vaultPath}
                    onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, vaultPath: 事件.target.value }))}
                    placeholder="包含 .obsidian 的仓库目录"
                  />
                  <button type="button" className="x-资源次钮" onClick={() => void 选择连接器目录('vaultPath')}>选择目录</button>
                </div>
              </label>
            ) : null}

            {连接器草稿.类型 === 'folder' ? (
              <label className="x-知识库字段">
                <span>监控的文件夹</span>
                <div className="x-知识库路径行">
                  <input
                    className="x-输入"
                    value={连接器草稿.watchPath}
                    onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, watchPath: 事件.target.value }))}
                    placeholder="例如 D:\笔记"
                  />
                  <button type="button" className="x-资源次钮" onClick={() => void 选择连接器目录('watchPath')}>选择目录</button>
                </div>
              </label>
            ) : null}

            {连接器草稿.类型 === 'rss' ? (
              <label className="x-知识库字段">
                <span>订阅地址（每行一个 RSS / Atom 地址）</span>
                <textarea
                  className="x-输入 x-知识库文本域"
                  rows={5}
                  value={连接器草稿.feeds}
                  onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, feeds: 事件.target.value }))}
                  placeholder="https://example.com/feed.xml"
                />
              </label>
            ) : null}

            {连接器草稿.类型 === 'notion' ? (
              <>
                <label className="x-知识库字段">
                  <span>Notion Integration Token</span>
                  <input
                    className="x-输入"
                    type="password"
                    value={连接器草稿.integrationToken}
                    onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, integrationToken: 事件.target.value }))}
                    placeholder="secret_…"
                  />
                </label>
                <label className="x-知识库字段">
                  <span>数据库 id（每行一个，可粘贴数据库链接）</span>
                  <textarea
                    className="x-输入 x-知识库文本域"
                    rows={4}
                    value={连接器草稿.databaseIds}
                    onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, databaseIds: 事件.target.value }))}
                    placeholder="32 位 id 或完整 Notion 数据库链接"
                  />
                </label>
              </>
            ) : null}

            {连接器草稿.类型 === 'ima' ? (
              <>
                <label className="x-知识库字段">
                  <span>IMA Client ID</span>
                  <input
                    className="x-输入"
                    value={连接器草稿.imaClientId}
                    onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, imaClientId: 事件.target.value }))}
                    placeholder="在 ima.qq.com/agent-interface 获取"
                  />
                </label>
                <label className="x-知识库字段">
                  <span>IMA API Key</span>
                  <input
                    className="x-输入"
                    type="password"
                    value={连接器草稿.imaApiKey}
                    onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, imaApiKey: 事件.target.value }))}
                    placeholder={连接器草稿.imaHasKey ? '已保存，留空保持不变' : '与 Client ID 一起生成'}
                  />
                </label>
                <label className="x-知识库字段">
                  <span>IMA 知识库 ID（每行一个，留空同步全部可访问知识库）</span>
                  <textarea
                    className="x-输入 x-知识库文本域"
                    rows={4}
                    value={连接器草稿.imaKnowledgeBaseIds}
                    onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, imaKnowledgeBaseIds: 事件.target.value }))}
                    placeholder="可留空；或粘贴 IMA 知识库 id，每行一个"
                  />
                </label>
              </>
            ) : null}

            <div className="x-知识库字段行">
              <label className="x-知识库字段">
                <span>自动同步间隔（秒，最少 60）</span>
                <input
                  className="x-输入"
                  type="number"
                  min={60}
                  value={连接器草稿.interval}
                  onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, interval: Number(事件.target.value) || 300 }))}
                />
              </label>
              <label className="x-知识库开关">
                <input
                  type="checkbox"
                  checked={连接器草稿.启用}
                  onChange={(事件) => 设连接器草稿((旧) => ({ ...旧, 启用: 事件.target.checked }))}
                />
                <span>启用自动同步</span>
              </label>
            </div>

            <p className="x-知识库小字">
              Token 与配置只保存在本机数据库；Obsidian 和文件夹按文件相对路径去重，RSS 与 Notion 按标题去重。
              IMA 只读同步，API Key 会先经系统凭据加密再落盘，不会回传到页面。
            </p>

            <div className="x-知识库弹底">
              <button type="button" className="x-资源次钮" onClick={() => 设连接器开(false)}>取消</button>
              <button type="button" className="x-资源主钮" disabled={连接器保存中} onClick={() => void 保存连接器表单()}>
                {连接器保存中 ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
