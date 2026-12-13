import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { 桥 } from '../接口/桥接'
import type {
  编码工作区概览,
  编码文件条目,
  编码文件内容,
  编码Git状态,
  编码Git变更,
  编码Git差异,
  编码Git分支列表,
  编码Git历史,
  编码Git提交详情,
  编码批量变更集,
  编码批量文件结果,
  编码Shell会话,
  编码Git冲突结果,
  编码Git冲突选择,
  编码Git冲突详情
} from '../../共享/类型'
import type { 编码语义跳转结果, 编码补全结果, 编码诊断结果, 编码重命名结果, 编码LSP状态 } from '../../共享/符号图'
import { 错误文本 } from './反馈'
import { 加载失败, 载入占位 } from './状态块'
import { type 编辑器控制 } from './编码/CodeMirror编辑器'
import { 编辑器兜底 } from './编码/编辑器兜底'
import { 冲突合并 } from './编码/冲突合并'

// CodeMirror 和语言包只在真正打开文件时才加载，避免拖慢编码页首屏和主包。
const 异步编辑器 = lazy(async () => {
  const 模块 = await import('./编码/CodeMirror编辑器')
  return { default: 模块.CodeMirror编辑器 }
})

type 编码页签 = {
  路径: string
  文件: 编码文件内容
  草稿: string
  已保存内容: string
}

interface 文件树属性 {
  条目们: 编码文件条目[]
  层级: number
  on文件: (相对路径: string) => void
  on错误: (消息: string) => void
  选择模式: boolean
  已选: Set<string>
  on切换选择: (相对路径: string, 选中: boolean) => void
}

function 文件树节点({ 条目们, 层级, on文件, on错误, 选择模式, 已选, on切换选择 }: 文件树属性) {
  return (
    <div>
      {条目们.map((条目) => (
        <单节点
          key={条目.相对路径}
          条目={条目}
          层级={层级}
          on文件={on文件}
          on错误={on错误}
          选择模式={选择模式}
          已选={已选}
          on切换选择={on切换选择}
        />
      ))}
    </div>
  )
}

function 单节点({
  条目,
  层级,
  on文件,
  on错误,
  选择模式,
  已选,
  on切换选择
}: {
  条目: 编码文件条目
  层级: number
  on文件: (相对路径: string) => void
  on错误: (消息: string) => void
  选择模式: boolean
  已选: Set<string>
  on切换选择: (相对路径: string, 选中: boolean) => void
}) {
  const [展开, 设展开] = useState(false)
  const [子们, 设子们] = useState<编码文件条目[] | null>(null)
  const [加载, 设加载] = useState(false)

  async function 切换() {
    if (条目.类型 === '文件') {
      on文件(条目.相对路径)
      return
    }
    if (展开) {
      设展开(false)
      return
    }
    设展开(true)
    if (子们) return
    设加载(true)
    try {
      设子们(await 桥.编码.列目录(条目.相对路径))
    } catch (错误) {
      on错误(错误文本(错误))
    } finally {
      设加载(false)
    }
  }

  return (
    <div>
      <div className="x-编码树行包" style={{ paddingLeft: 8 + 层级 * 16 }}>
        {选择模式 && 条目.类型 === '文件' ? (
          <input
            type="checkbox"
            className="x-编码树选"
            checked={已选.has(条目.相对路径)}
            onChange={(事件) => on切换选择(条目.相对路径, 事件.target.checked)}
            aria-label={`选择 ${条目.相对路径}`}
          />
        ) : null}
        <button
          type="button"
          className="x-编码树行"
          data-目录={条目.类型 === '目录' ? '是' : '否'}
          onClick={() => void 切换()}
          title={条目.相对路径}
        >
          <span className="x-编码树标">{条目.类型 === '目录' ? (展开 ? '▾' : '▸') : '·'}</span>
          <span className="x-编码树名">{条目.名称}</span>
          {加载 ? <span className="x-编码树加载">…</span> : null}
        </button>
      </div>
      {展开 && 子们 ? (
        <文件树节点
          条目们={子们}
          层级={层级 + 1}
          on文件={on文件}
          on错误={on错误}
          选择模式={选择模式}
          已选={已选}
          on切换选择={on切换选择}
        />
      ) : null}
    </div>
  )
}

type 确认动作 = {
  标题: string
  说明: string
  确认文: string
  危险?: boolean
  动作: () => void | Promise<void>
}

function 字节(值: number): string {
  const 数 = Math.max(0, Number(值) || 0)
  if (数 < 1024) return `${数} B`
  if (数 < 1024 * 1024) return `${(数 / 1024).toFixed(1)} KB`
  return `${(数 / 1024 / 1024).toFixed(2)} MB`
}

function 短时间(值: number): string {
  if (!值) return ''
  const 日期 = new Date(值)
  return `${日期.getMonth() + 1}-${日期.getDate()} ${String(日期.getHours()).padStart(2, '0')}:${String(日期.getMinutes()).padStart(2, '0')}`
}

function 提交时间(值: string): string {
  const 日期 = new Date(值)
  if (Number.isNaN(日期.getTime())) return 值.slice(0, 16)
  return `${日期.getFullYear()}-${String(日期.getMonth() + 1).padStart(2, '0')}-${String(日期.getDate()).padStart(2, '0')} ${String(日期.getHours()).padStart(2, '0')}:${String(日期.getMinutes()).padStart(2, '0')}`
}

function 状态类(状态: string): string {
  if (状态.includes('冲突') || 状态.includes('删除')) return '危'
  if (状态.includes('未跟踪')) return '待'
  if (状态.includes('暂存')) return '好'
  return '中'
}

export function 编码面(属性?: {
  定位文件?: { 路径: string; 键: number; 行?: number }
  指定工作区?: string
  初始文件们?: string[]
  on当前文件?: (路径: string) => void
  on打开列表?: (路径们: string[]) => void
  on未保存?: (有未保存: boolean) => void
}) {
  const [概览, 设概览] = useState<编码工作区概览 | null>(null)
  const [概览加载, 设概览加载] = useState(true)
  const [概览错误, 设概览错误] = useState('')
  const [当前文件, 设当前文件] = useState<编码文件内容 | null>(null)
  const [草稿, 设草稿] = useState('')
  const [已保存内容, 设已保存内容] = useState('')
  const [页签们, 设页签们] = useState<编码页签[]>([])
  const [文件加载, 设文件加载] = useState(false)
  const [树版本, 设树版本] = useState(0)
  const [Git, 设Git] = useState<编码Git状态 | null>(null)
  const [Git错误, 设Git错误] = useState('')
  const [冲突, 设冲突] = useState<编码Git冲突结果 | null>(null)
  const [冲突加载, 设冲突加载] = useState(false)
  const [合并详情, 设合并详情] = useState<编码Git冲突详情 | null>(null)
  const [合并保存, 设合并保存] = useState(false)
  const [合并错误, 设合并错误] = useState('')
  const [分支们, 设分支们] = useState<编码Git分支列表 | null>(null)
  const [选分支, 设选分支] = useState('')
  const [提交说明, 设提交说明] = useState('')
  const [差异, 设差异] = useState<编码Git差异 | null>(null)
  const [历史开, 设历史开] = useState(false)
  const [历史, 设历史] = useState<编码Git历史 | null>(null)
  const [历史加载, 设历史加载] = useState(false)
  const [提交详情, 设提交详情] = useState<编码Git提交详情 | null>(null)
  const [详情加载, 设详情加载] = useState(false)
  const [变更记录, 设变更记录] = useState<编码批量变更集 | null>(null)
  const [提示, 设提示] = useState('')
  const [错误, 设错误] = useState('')
  const [忙, 设忙] = useState('')
  const [确认, 设确认] = useState<确认动作 | null>(null)
  const [新建开, 设新建开] = useState(false)
  const [新建路径, 设新建路径] = useState('')
  const [批量模式, 设批量模式] = useState(false)
  const [已选, 设已选] = useState<Set<string>>(new Set())
  const [批量目标, 设批量目标] = useState('')
  const [终端开, 设终端开] = useState(false)
  const [终端会话, 设终端会话] = useState<编码Shell会话 | null>(null)
  const [终端输出, 设终端输出] = useState('')
  const [终端输入, 设终端输入] = useState('')
  const [终端加载, 设终端加载] = useState(false)
  const [语义结果, 设语义结果] = useState<编码语义跳转结果 | null>(null)
  const [语义加载, 设语义加载] = useState(false)
  const [补全结果, 设补全结果] = useState<编码补全结果 | null>(null)
  const [补全加载, 设补全加载] = useState(false)
  const [诊断结果, 设诊断结果] = useState<编码诊断结果 | null>(null)
  const [诊断加载, 设诊断加载] = useState(false)
  const [重命名开, 设重命名开] = useState(false)
  const [重命名名, 设重命名名] = useState('')
  const [重命名加载, 设重命名加载] = useState(false)
  const [重命名结果, 设重命名结果] = useState<编码重命名结果 | null>(null)
  const [语言服务开, 设语言服务开] = useState(false)
  const [语言服务, 设语言服务] = useState<编码LSP状态[]>([])
  const [语言服务加载, 设语言服务加载] = useState(false)
  const [语言服务消息, 设语言服务消息] = useState('')
  const [待定位, 设待定位] = useState<{ 路径: string; 行: number; 列: number } | null>(null)
  const 载入序号 = useRef(0)
  const 初始预载 = useRef(false)
  const 列表已报 = useRef(false)
  const 编辑器引用 = useRef<编辑器控制 | null>(null)
  const 终端输出引用 = useRef<HTMLPreElement | null>(null)

  const 脏 = Boolean(当前文件 && 草稿 !== 已保存内容)
  const 任意未保存 = 脏 || 页签们.some((项) => 项.路径 !== 当前文件?.相对路径 && 项.草稿 !== 项.已保存内容)
  useEffect(() => {
    属性?.on未保存?.(任意未保存)
    // 父层只需要这个布尔值，不跟随回调身份重跑
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [任意未保存])
  const 已暂存数 = Git
    ? Git.变更.filter((项) => 项.暂存 !== ' ' && 项.暂存 !== '?' && 项.暂存 !== '!').length
    : 0
  const 未暂存 = Git ? Git.变更.filter((项) => 项.暂存 === ' ' || 项.暂存 === '?') : []
  /** AI 最近一批改动的文件路径：用于在 Git 变更列表里打 AI 标签 */
  const AI路径 = useMemo(() => new Set((变更记录?.文件 || []).map((项) => 项.相对路径)), [变更记录])
  /** Git 没列出的 AI 改动（例如工作区不是 Git 仓库）也并进同一列表 */
  const 仅AI改动 = useMemo(
    () => (变更记录?.文件 || []).filter((项) => !Git?.变更.some((条目) => 条目.相对路径 === 项.相对路径)),
    [变更记录, Git]
  )

  useEffect(() => {
    if (!当前文件) return
    设页签们((旧) => {
      const 序 = 旧.findIndex((项) => 项.路径 === 当前文件.相对路径)
      if (序 < 0) return [...旧, { 路径: 当前文件.相对路径, 文件: 当前文件, 草稿, 已保存内容 }]
      const 旧项 = 旧[序]
      if (旧项.文件 === 当前文件 && 旧项.草稿 === 草稿 && 旧项.已保存内容 === 已保存内容) return 旧
      const 新 = [...旧]
      新[序] = { 路径: 当前文件.相对路径, 文件: 当前文件, 草稿, 已保存内容 }
      return 新
    })
  }, [当前文件, 草稿, 已保存内容])

  useEffect(() => {
    if (!页签们.length && !列表已报.current) return
    列表已报.current = true
    属性?.on打开列表?.(页签们.map((项) => 项.路径))
    // 页签列表只在增删时同步给父层，输入内容由当前文件回调独立负责
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [页签们])

  function 同步当前页签(): void {
    if (!当前文件) return
    const 文件 = 当前文件
    const 当前草稿 = 草稿
    const 当前已保存 = 已保存内容
    设页签们((旧) => {
      const 序 = 旧.findIndex((项) => 项.路径 === 文件.相对路径)
      const 新项 = { 路径: 文件.相对路径, 文件, 草稿: 当前草稿, 已保存内容: 当前已保存 }
      if (序 < 0) return [...旧, 新项]
      if (旧[序].文件 === 文件 && 旧[序].草稿 === 当前草稿 && 旧[序].已保存内容 === 当前已保存) return 旧
      const 新 = [...旧]
      新[序] = 新项
      return 新
    })
  }

  function 应用页签(页签: 编码页签): void {
    设当前文件(页签.文件)
    设草稿(页签.草稿)
    设已保存内容(页签.已保存内容)
    属性?.on当前文件?.(页签.路径)
    设差异(null)
    设新建开(false)
    设新建路径('')
  }

  function 移除页签(路径: string): void {
    const 序 = 页签们.findIndex((项) => 项.路径 === 路径)
    if (序 < 0) return
    const 剩余 = 页签们.filter((项) => 项.路径 !== 路径)
    设页签们(剩余)
    if (当前文件?.相对路径 !== 路径) return
    const 下一个 = 剩余[Math.min(序, 剩余.length - 1)]
    if (下一个) {
      应用页签(下一个)
      return
    }
    设当前文件(null)
    设草稿('')
    设已保存内容('')
    属性?.on当前文件?.('')
  }

  function 关闭页签(路径: string): void {
    const 页签 =
      当前文件?.相对路径 === 路径
        ? { 路径, 文件: 当前文件, 草稿, 已保存内容 }
        : 页签们.find((项) => 项.路径 === 路径)
    if (!页签) return
    if (页签.草稿 !== 页签.已保存内容) {
      设确认({
        标题: '关闭文件页签',
        说明: `${路径} 有未保存的修改。关闭页签会丢失这些修改。`,
        确认文: '放弃修改并关闭',
        危险: true,
        动作: () => 移除页签(路径)
      })
      return
    }
    移除页签(路径)
  }

  function 报错(错误值: unknown) {
    设错误(错误文本(错误值))
    设提示('')
  }

  function 报好(消息: string) {
    设提示(消息)
    设错误('')
  }

  function 光标位置(): { 行: number; 列: number } {
    return 编辑器引用.current?.取光标() ?? { 行: 1, 列: 1 }
  }

  function 切换已选(相对路径: string, 选中: boolean) {
    设已选((旧) => {
      const 新集 = new Set(旧)
      if (选中) 新集.add(相对路径)
      else 新集.delete(相对路径)
      return 新集
    })
  }

  async function 查询语义() {
    if (!当前文件) {
      报错('请先打开一个文件')
      return
    }
    const 位置 = 光标位置()
    设语义加载(true)
    try {
      const 结果 = await 桥.编码.语义跳转(当前文件.相对路径, 位置.行, 位置.列, 草稿)
      if (结果.ok) {
        设语义结果(结果)
        报好(结果.说明)
        return
      }
      const LSP = await 桥.编码.LSP查询('定义', 当前文件.相对路径, 位置.行, 位置.列, 草稿)
      if (LSP.ok && LSP.定义.length) {
        设语义结果({
          ok: true,
          说明: LSP.说明,
          路径: 当前文件.相对路径,
          行: 位置.行,
          列: 位置.列,
          符号: '',
          类型: '',
          定义: LSP.定义,
          引用: LSP.引用
        })
        报好(LSP.说明)
        return
      }
      设语义结果(结果)
      报错(结果.错误 || 结果.说明)
    } catch (错误值) {
      报错(错误值)
    } finally {
      设语义加载(false)
    }
  }

  async function 查询补全() {
    if (!当前文件) {
      报错('请先打开一个文件')
      return
    }
    const 位置 = 光标位置()
    设补全加载(true)
    try {
      const 结果 = await 桥.编码.语义补全(当前文件.相对路径, 位置.行, 位置.列, undefined, 草稿)
      if (结果.ok) {
        设补全结果(结果)
        return
      }
      const LSP = await 桥.编码.LSP查询('补全', 当前文件.相对路径, 位置.行, 位置.列, 草稿)
      if (LSP.ok && LSP.补全.length) {
        设补全结果({
          ok: true,
          说明: LSP.说明,
          路径: 当前文件.相对路径,
          行: 位置.行,
          列: 位置.列,
          项: LSP.补全
        })
        return
      }
      设补全结果(结果)
      报错(结果.错误 || 结果.说明)
    } catch (错误值) {
      报错(错误值)
    } finally {
      设补全加载(false)
    }
  }

  function 采纳补全(项: { 名称: string; 插入文本?: string }) {
    if (!当前文件) return
    编辑器引用.current?.插入文本(项.插入文本 || 项.名称)
    设补全结果(null)
  }

  async function 查询诊断() {
    if (!当前文件) {
      报错('请先打开一个文件')
      return
    }
    设诊断加载(true)
    try {
      const 结果 = await 桥.编码.语义诊断(当前文件.相对路径, 草稿)
      if (结果.ok) {
        设诊断结果(结果)
        报好(结果.说明)
        return
      }
      const LSP = await 桥.编码.LSP查询('诊断', 当前文件.相对路径, 1, 1, 草稿)
      if (LSP.ok) {
        设诊断结果({
          ok: true,
          说明: LSP.说明,
          路径: 当前文件.相对路径,
          项: LSP.诊断
        })
        if (LSP.诊断.length) 报好(LSP.说明)
        else 报错(LSP.说明)
        return
      }
      设诊断结果(结果)
      报错(结果.错误 || 结果.说明)
    } catch (错误值) {
      报错(错误值)
    } finally {
      设诊断加载(false)
    }
  }

  async function 执行重命名() {
    if (!当前文件) {
      报错('请先打开一个文件')
      return
    }
    if (脏) {
      报错('当前文件有未保存修改；请先保存再重命名，避免覆盖你的草稿')
      return
    }
    const 名称 = 重命名名.trim()
    if (!名称) {
      报错('请填写新名称')
      return
    }
    const 位置 = 光标位置()
    设重命名加载(true)
    try {
      let 结果 = await 桥.编码.语义重命名(当前文件.相对路径, 位置.行, 位置.列, 名称)
      const 扩展 = 当前文件.相对路径.split('.').pop()?.toLowerCase() || ''
      const 是TS家族 = ['ts', 'tsx', 'js', 'jsx', 'mts', 'cts', 'mjs', 'cjs'].includes(扩展)
      if (!结果.ok && !是TS家族) {
        结果 = await 桥.编码.LSP重命名(当前文件.相对路径, 位置.行, 位置.列, 名称)
      }
      设重命名结果(结果)
      if (结果.ok) {
        报好(结果.说明)
        设重命名开(false)
        设重命名名('')
        设补全结果(null)
        设诊断结果(null)
        await 载入文件(当前文件.相对路径)
        设树版本((旧) => 旧 + 1)
      } else {
        报错(结果.错误 || 结果.说明)
      }
    } catch (错误值) {
      报错(错误值)
    } finally {
      设重命名加载(false)
    }
  }

  function 跳转语义位置(位置: { 路径: string; 行: number; 列: number }) {
    const 执行 = () => {
      设待定位({ 路径: 位置.路径, 行: 位置.行, 列: 位置.列 })
      if (当前文件?.相对路径 !== 位置.路径) void 载入文件(位置.路径)
    }
    if (脏 && 当前文件?.相对路径 !== 位置.路径) {
      设确认({
        标题: '跳转到其他文件',
        说明: `当前文件 ${当前文件?.相对路径} 有未保存的修改。跳转会丢失这些修改。`,
        确认文: '放弃修改并跳转',
        危险: true,
        动作: 执行
      })
      return
    }
    执行()
  }

  async function 打开终端() {
    if (终端会话) {
      设终端开(true)
      return
    }
    设终端加载(true)
    try {
      const 会话 = await 桥.编码.启动Shell()
      设终端会话(会话)
      设终端开(true)
      设终端输出(`# ${会话.程序} · ${会话.根目录}\n`)
    } catch (错误值) {
      报错(错误值)
    } finally {
      设终端加载(false)
    }
  }

  async function 打开交互终端() {
    if (终端会话?.模式 === '交互') {
      设终端开(true)
      return
    }
    设终端加载(true)
    try {
      const 会话 = await 桥.编码.启动交互Shell()
      设终端会话(会话)
      设终端开(true)
      设终端输出(`# 完整 PTY · ${会话.程序} · ${会话.根目录}\n# 后端：${会话.pty后端 || 'PTY'}；支持方向键、Ctrl+C、全屏程序和真实终端尺寸。输入命令后按 Enter。\n`)
    } catch (错误值) {
      报错(错误值)
    } finally {
      设终端加载(false)
    }
  }

  async function 交互写入(文本: string) {
    if (!终端会话 || 终端会话.模式 !== '交互') return
    try {
      await 桥.编码.写入Shell(终端会话.id, 文本)
    } catch (错误值) {
      报错(错误值)
    }
  }

  async function 调整终端大小() {
    if (!终端会话) return
    try {
      await 桥.编码.调整Shell(终端会话.id, 100, 30)
      报好('终端尺寸已调整为 100×30')
    } catch (错误值) {
      报错(错误值)
    }
  }

  async function 执行终端() {
    if (!终端会话) return
    if (终端会话.模式 === '交互') {
      const 命令 = 终端输入
      if (!命令) return
      设终端输入('')
      await 交互写入(`${命令}\r`)
      return
    }
    const 命令 = 终端输入.trim()
    if (!命令) return
    设终端加载(true)
    设终端输出((旧) => `${旧}${旧 && !旧.endsWith('\n') ? '\n' : ''}$ ${命令}\n`)
    try {
      const 结果 = await 桥.编码.执行Shell(终端会话.id, 命令)
      设终端输出((旧) => `${旧}${结果.输出}${结果.输出 && !结果.输出.endsWith('\n') ? '\n' : ''}[${结果.是否超时 ? '超时' : `退出码 ${结果.退出码 ?? '未知'}`} · ${(结果.耗时毫秒 / 1000).toFixed(2)}s]\n`)
      设终端输入('')
      if (!结果.ok && 结果.说明) 报错(结果.说明)
    } catch (错误值) {
      设终端输出((旧) => `${旧}[错误] ${错误文本(错误值)}\n`)
      报错(错误值)
    } finally {
      设终端加载(false)
    }
  }

  async function 关闭终端() {
    const 会话 = 终端会话
    设终端会话(null)
    设终端开(false)
    if (会话) {
      try {
        await 桥.编码.关闭Shell(会话.id)
      } catch {
        // 关闭失败不影响界面清理，下次启动会重新建会话
      }
    }
  }

  function 执行批量(动作: '移动' | '复制' | '删除') {
    const 路径们 = [...已选]
    if (!路径们.length) {
      报错('请先在文件树里勾选文件')
      return
    }
    const 跑 = async () => {
      设忙(`批量${动作}`)
      try {
        let 结果: 编码批量文件结果
        if (动作 === '移动') 结果 = await 桥.编码.批量移动(路径们, 批量目标)
        else if (动作 === '复制') 结果 = await 桥.编码.批量复制(路径们, 批量目标)
        else 结果 = await 桥.编码.批量删除(路径们)
        if (结果.ok) 报好(结果.message)
        else {
          const 细节 = 结果.失败.slice(0, 3).map((项) => `${项.相对路径}：${项.原因}`).join('；')
          报错(`${结果.message}${细节 ? `；${细节}` : ''}`)
        }
        if (结果.ok && 动作 !== '复制') {
          const 涉及 = new Set(路径们)
          const 剩余 = 页签们.filter((项) => !涉及.has(项.路径))
          设页签们(剩余)
          if (当前文件 && 涉及.has(当前文件.相对路径)) {
            const 下一个 = 剩余[0]
            if (下一个) 应用页签(下一个)
            else {
              设当前文件(null)
              设草稿('')
              设已保存内容('')
            }
          }
        }
        设已选(new Set())
        设树版本((旧) => 旧 + 1)
        await 刷新概览()
        await 刷新Git()
      } catch (错误值) {
        报错(错误值)
      } finally {
        设忙('')
      }
    }
    if (动作 === '删除') {
      设确认({
        标题: '批量删除文件',
        说明: `将删除 ${路径们.length} 个文件。此操作不可在界面撤销，请确认已选文件无误。`,
        确认文: '批量删除',
        危险: true,
        动作: 跑
      })
      return
    }
    if (!批量目标.trim()) {
      报错('请填写目标文件夹（相对编码工作区的路径）')
      return
    }
    void 跑()
  }

  async function 刷新概览() {
    设概览加载(true)
    设概览错误('')
    try {
      const 新概览 = await 桥.编码.概览()
      设概览(新概览)
      if (!新概览.已选择) {
        设当前文件(null)
        设草稿('')
        设已保存内容('')
        设页签们([])
        设Git(null)
        设分支们(null)
        设历史(null)
        设提交详情(null)
        设历史开(false)
      }
    } catch (错误值) {
      if (概览?.已选择) 报错(错误值)
      else {
        设概览错误(错误文本(错误值))
        设错误('')
        设提示('')
      }
    } finally {
      设概览加载(false)
    }
  }

  async function 刷新Git(概览参数: 编码工作区概览 | null = 概览) {
    if (!概览参数?.已选择) {
      设Git(null)
      设分支们(null)
      设冲突(null)
      设Git错误('')
      return
    }
    try {
      const [状态, 分支结果] = await Promise.all([桥.编码.Git状态(), 桥.编码.Git分支列表()])
      设Git(状态)
      设分支们(分支结果)
      设Git错误('')
      设选分支((旧) => {
        const 现有 = 分支结果.列表.some((项) => 项.名称 === 旧)
        return 现有 ? 旧 : 分支结果.分支
      })
      try {
        设冲突(await 桥.编码.Git冲突())
      } catch {
        设冲突(null)
      }
    } catch (错误值) {
      设Git(null)
      设分支们(null)
      设冲突(null)
      设Git错误(错误文本(错误值))
    }
  }

  async function 解决冲突(相对路径: string, 选择: 编码Git冲突选择) {
    设冲突加载(true)
    try {
      const 结果 = await 桥.编码.Git解决冲突(相对路径, 选择)
      报好(结果.message)
      await 刷新Git()
      if (差异?.相对路径 === 相对路径) {
        try {
          设差异(await 桥.编码.Git差异(相对路径))
        } catch {
          // 冲突解决后差异可能暂时读不到，不打断主流程
        }
      }
    } catch (错误值) {
      报错(错误值)
    } finally {
      设冲突加载(false)
    }
  }

  async function 打开冲突合并(相对路径: string) {
    设冲突加载(true)
    设合并错误('')
    try {
      设合并详情(await 桥.编码.Git冲突详情(相对路径))
    } catch (错误值) {
      设合并错误(错误文本(错误值))
    } finally {
      设冲突加载(false)
    }
  }

  async function 保存冲突合并(内容: string) {
    if (!合并详情) return
    设合并保存(true)
    设合并错误('')
    try {
      const 结果 = await 桥.编码.Git写入合并(合并详情.相对路径, 内容)
      if (!结果.ok) throw new Error(结果.message)
      报好(结果.message)
      设合并详情(null)
      await 刷新Git()
    } catch (错误值) {
      设合并错误(错误文本(错误值))
    } finally {
      设合并保存(false)
    }
  }

  async function 快速解决冲突合并(选择: 编码Git冲突选择) {
    if (!合并详情) return
    设合并保存(true)
    设合并错误('')
    try {
      const 结果 = await 桥.编码.Git解决冲突(合并详情.相对路径, 选择)
      if (!结果.ok) throw new Error(结果.message)
      报好(结果.message)
      设合并详情(null)
      await 刷新Git()
    } catch (错误值) {
      设合并错误(错误文本(错误值))
    } finally {
      设合并保存(false)
    }
  }

  async function 继续合并() {
    设冲突加载(true)
    try {
      const 结果 = await 桥.编码.Git继续合并()
      报好(结果.message)
      await 刷新Git()
    } catch (错误值) {
      报错(错误值)
    } finally {
      设冲突加载(false)
    }
  }

  function 取消合并() {
    设确认({
      标题: '取消当前 Git 操作',
      说明: '会撤销当前合并/变基/拣选/还原，并尽量恢复到操作前。已经解决并暂存的冲突也会回退。',
      确认文: '取消操作',
      危险: true,
      动作: async () => {
        设冲突加载(true)
        try {
          const 结果 = await 桥.编码.Git取消合并()
          报好(结果.message)
          await 刷新Git()
        } catch (错误值) {
          报错(错误值)
        } finally {
          设冲突加载(false)
        }
      }
    })
  }

  async function 刷新最近变更() {
    try {
      设变更记录(await 桥.编码.最近变更())
    } catch {
      // 最近变更是可选信息，读取失败不打断编码主流程
    }
  }

  async function 读取历史() {
    if (!概览?.已选择) {
      设历史(null)
      return
    }
    设历史加载(true)
    try {
      设历史(await 桥.编码.Git历史())
    } catch (错误值) {
      设历史(null)
      报错(错误值)
    } finally {
      设历史加载(false)
    }
  }

  async function 切换历史() {
    const 新开 = !历史开
    设历史开(新开)
    if (新开) await 读取历史()
  }

  async function 打开提交详情(哈希: string) {
    if (!哈希) return
    设详情加载(true)
    try {
      设提交详情(await 桥.编码.Git提交(哈希))
    } catch (错误值) {
      报错(错误值)
    } finally {
      设详情加载(false)
    }
  }

  useEffect(() => {
    void 刷新概览()
    void 刷新最近变更()
  }, [])

  useEffect(() => {
    const 目标 = String(属性?.指定工作区 ?? '').trim()
    if (!目标 || 概览加载) return
    if (概览?.根目录 === 目标) return
    if (任意未保存) {
      报错('还有未保存的文件，暂未切换工作区；保存或关闭这些页签后会再同步。')
      return
    }
    let 取消 = false
    void (async () => {
      try {
        const 结果 = await 桥.编码.设目录(目标)
        if (取消) return
        设概览(结果)
        if (!结果.已选择) {
          报错(结果.提示 || '编码工作区不可用')
          return
        }
        if (概览?.根目录 !== 结果.根目录) {
          设当前文件(null)
          设草稿('')
          设已保存内容('')
          设页签们([])
          设差异(null)
          设历史(null)
          设提交详情(null)
          设历史开(false)
          设批量模式(false)
          设已选(new Set())
          void 关闭终端()
        }
        void 刷新Git(结果)
        void 刷新最近变更()
      } catch (错误值) {
        if (!取消) 报错(错误值)
      }
    })()
    return () => {
      取消 = true
    }
    // 任务工作区是编码工作区的权威来源；未保存时等待保存后再同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性?.指定工作区, 概览加载, 概览?.根目录, 任意未保存])

  useEffect(() => {
    if (初始预载.current || !概览?.已选择) return
    const 活动 = String(属性?.定位文件?.路径 || '').trim()
    const 路径们 = [...new Set((属性?.初始文件们 || []).map((项) => String(项).trim()).filter(Boolean))]
      .filter((项) => 项 !== 活动)
      .slice(0, 11)
    if (!路径们.length) return
    初始预载.current = true
    for (const 路径 of 路径们) void 预载页签(路径)
    // 初始页签只在工作区就绪后恢复一次；之后打开的文件由用户操作驱动
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [概览?.已选择, 属性?.初始文件们, 属性?.定位文件?.路径])

  useEffect(() => {
    const 目标 = 属性?.定位文件
    if (!目标?.键 || !目标.路径 || !概览) return
    const 指定根 = String(属性?.指定工作区 ?? '').trim()
    if (指定根 && 概览.根目录 !== 指定根) return
    if (目标.行 && 目标.行 > 0) 设待定位({ 路径: 目标.路径, 行: 目标.行, 列: 1 })
    if (当前文件?.相对路径 === 目标.路径) {
      if (!脏) void 载入文件(目标.路径, true)
      return
    }
    选文件(目标.路径)
    // 外部定位要等工作区切换完成后再读文件，避免先按旧根目录读取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性?.定位文件?.键, 概览?.根目录, 属性?.指定工作区])

  useEffect(() => {
    if (概览?.已选择) void 刷新Git(概览)
  }, [概览?.根目录, 概览?.已选择])

  useEffect(() => {
    if (!待定位 || 当前文件?.相对路径 !== 待定位.路径) return
    requestAnimationFrame(() => {
      编辑器引用.current?.设光标(待定位.行, 待定位.列)
      编辑器引用.current?.滚动到行(待定位.行)
    })
    设待定位(null)
  }, [当前文件?.相对路径, 待定位])

  useEffect(() => {
    if (终端输出引用.current) 终端输出引用.current.scrollTop = 终端输出引用.current.scrollHeight
  }, [终端输出, 终端开])

  useEffect(() => {
    const 当前id = 终端会话?.id
    if (!当前id || 终端会话?.模式 !== '交互') return
    return 桥.任务.终端输出((事件) => {
      if (事件.id !== 当前id) return
      设终端输出((旧) => (旧 + 事件.文本).slice(-200000))
    })
  }, [终端会话?.id, 终端会话?.模式])

  async function 选择目录() {
    if (任意未保存) {
      报错('还有未保存的文件，请先保存或关闭这些页签后再切换工作区')
      return
    }
    try {
      const 结果 = await 桥.编码.选择目录()
      设概览(结果)
      if (结果.取消选择) return
      if (结果.已选择) {
        if (结果.根目录 !== 概览?.根目录) {
          设当前文件(null)
          设草稿('')
          设已保存内容('')
          设页签们([])
          设差异(null)
          设历史(null)
          设提交详情(null)
          设历史开(false)
          设批量模式(false)
          设已选(new Set())
          void 关闭终端()
        }
        报好(`已打开 ${结果.名称}`)
        void 刷新Git(结果)
        void 刷新最近变更()
      } else if (结果.提示) {
        报错(结果.提示)
      }
    } catch (错误值) {
      报错(错误值)
    }
  }

  async function 预载页签(相对路径: string): Promise<void> {
    const 路径 = 相对路径.trim()
    if (!路径) return
    try {
      const 文件 = await 桥.编码.读取(路径)
      const 内容 = 文件.内容.replace(/\r\n?/g, '\n')
      设页签们((旧) => {
        if (旧.some((项) => 项.路径 === 文件.相对路径)) return 旧
        return [...旧, { 路径: 文件.相对路径, 文件, 草稿: 内容, 已保存内容: 内容 }]
      })
    } catch {
      // 工作区切换或文件被删除时，失效的初始页签直接忽略，不打断当前文件
    }
  }

  async function 载入文件(相对路径: string, 强制读取 = false) {
    同步当前页签()
    const 已开 = 页签们.find((项) => 项.路径 === 相对路径)
    if (已开 && !强制读取) {
      应用页签(已开)
      return
    }
    const 序号 = ++载入序号.current
    设文件加载(true)
    设错误('')
    try {
      const 文件 = await 桥.编码.读取(相对路径)
      if (序号 !== 载入序号.current) return
      const 内容 = 文件.内容.replace(/\r\n?/g, '\n')
      设当前文件(文件)
      设草稿(内容)
      设已保存内容(内容)
      属性?.on当前文件?.(文件.相对路径)
      设差异(null)
      设新建开(false)
      设新建路径('')
    } catch (错误值) {
      if (序号 === 载入序号.current) 报错(错误值)
    } finally {
      if (序号 === 载入序号.current) 设文件加载(false)
    }
  }

  function 选文件(相对路径: string) {
    if (相对路径 === 当前文件?.相对路径) return
    const 已开 = 页签们.find((项) => 项.路径 === 相对路径)
    if (已开) {
      同步当前页签()
      应用页签(已开)
      return
    }
    void 载入文件(相对路径)
  }

  async function 保存文件(): Promise<boolean> {
    if (!当前文件 || !当前文件.可编辑) {
      报错('当前文件不可写，不能保存')
      return false
    }
    if (!脏) {
      报好('没有需要保存的修改')
      return true
    }
    设忙('保存')
    设错误('')
    try {
      const 结果 = await 桥.编码.保存(当前文件.相对路径, 草稿, 当前文件.修改时间)
      设当前文件({ ...当前文件, 大小: 结果.大小, 修改时间: 结果.修改时间 })
      设已保存内容(草稿)
      报好(`已保存 ${结果.相对路径}`)
      await 刷新Git()
      return true
    } catch (错误值) {
      报错(错误值)
      return false
    } finally {
      设忙('')
    }
  }

  async function 新建文件() {
    const 路径 = 新建路径.trim().replace(/\\/g, '/')
    if (!路径) {
      报错('请输入新文件路径')
      return
    }
    设忙('新建')
    try {
      const 结果 = await 桥.编码.新建(路径, '')
      设新建开(false)
      设新建路径('')
      设树版本((旧) => 旧 + 1)
      报好(`已新建 ${结果.相对路径}`)
      await 刷新概览()
      await 载入文件(结果.相对路径)
      await 刷新Git()
    } catch (错误值) {
      报错(错误值)
    } finally {
      设忙('')
    }
  }

  async function 暂存(路径们: string[]) {
    if (!路径们.length) return
    设忙('暂存')
    try {
      const 结果 = await 桥.编码.Git暂存(路径们)
      报好(结果.message)
      await 刷新Git()
    } catch (错误值) {
      报错(错误值)
    } finally {
      设忙('')
    }
  }

  async function 取消暂存(路径们: string[]) {
    if (!路径们.length) return
    设忙('取消暂存')
    try {
      const 结果 = await 桥.编码.Git取消暂存(路径们)
      报好(结果.message)
      await 刷新Git()
    } catch (错误值) {
      报错(错误值)
    } finally {
      设忙('')
    }
  }

  async function 执行提交() {
    if (!提交说明.trim()) {
      报错('请填写提交说明')
      return
    }
    if (!已暂存数) {
      报错('没有已暂存的变更')
      return
    }
    设忙('提交')
    try {
      const 结果 = await 桥.编码.Git提交变更(提交说明)
      报好(`${结果.message}：${结果.标题}${结果.统计 ? ` · ${结果.统计}` : ''}`)
      设提交说明('')
      设差异(null)
      await 刷新Git()
      await 刷新最近变更()
      if (历史开) await 读取历史()
    } catch (错误值) {
      报错(错误值)
    } finally {
      设忙('')
    }
  }

  function 请求提交() {
    const 标题 = 提交说明.trim().split('\n')[0] || '未命名提交'
    设确认({
      标题: '提交暂存变更',
      说明: `将提交 ${已暂存数} 个已暂存文件：${标题}。提交后不可用界面撤销，需要回滚请使用 Git。`,
      确认文: '确认提交',
      动作: 执行提交
    })
  }

  async function 切换分支(分支: string) {
    设忙('切换分支')
    try {
      const 结果 = await 桥.编码.Git切换分支(分支)
      报好(结果.message)
      await 刷新Git()
      if (历史开) await 读取历史()
    } catch (错误值) {
      报错(错误值)
    } finally {
      设忙('')
    }
  }

  function 请求切换分支() {
    if (!选分支 || !Git) return
    if (选分支 === Git.分支) {
      报好('当前已经在这个分支')
      return
    }
    设确认({
      标题: '切换 Git 分支',
      说明: `将从 ${Git.分支} 切换到 ${选分支}。未提交修改会保留；如果与目标分支冲突，Git 会拒绝切换。`,
      确认文: '切换分支',
      动作: () => 切换分支(选分支)
    })
  }

  async function 查看差异(项: 编码Git变更) {
    设忙(`差异:${项.相对路径}`)
    try {
      设差异(await 桥.编码.Git差异(项.相对路径))
    } catch (错误值) {
      报错(错误值)
    } finally {
      设忙('')
    }
  }

  async function 撤回最近变更() {
    if (脏) {
      报错('当前文件有未保存修改，请先保存或还原后再撤回 AI 批量改动')
      return
    }
    设忙('撤回')
    try {
      const 结果 = await 桥.编码.撤回变更()
      if (结果.ok) {
        报好(结果.message)
        await 刷新最近变更()
        await 刷新概览()
        await 刷新Git()
        if (当前文件) await 载入文件(当前文件.相对路径)
      } else {
        报错(结果.message || '撤回失败')
        await 刷新最近变更()
      }
    } catch (错误值) {
      报错(错误值)
    } finally {
      设忙('')
    }
  }

  async function 刷新语言服务() {
    设语言服务加载(true)
    设语言服务消息('')
    try {
      设语言服务(await 桥.编码.LSP状态())
    } catch (错误值) {
      设语言服务消息(错误文本(错误值))
    } finally {
      设语言服务加载(false)
    }
  }

  async function 打开语言服务() {
    设语言服务开(true)
    await 刷新语言服务()
  }

  async function 选择语言服务器(项: 编码LSP状态) {
    设语言服务加载(true)
    try {
      const 结果 = await 桥.编码.LSP选择服务器(项.扩展, 项.语言, 项.参数)
      设语言服务消息(结果.message)
      if (结果.ok) await 刷新语言服务()
    } catch (错误值) {
      设语言服务消息(错误文本(错误值))
    } finally {
      设语言服务加载(false)
    }
  }

  async function 清除语言服务器(项: 编码LSP状态) {
    设语言服务加载(true)
    try {
      const 结果 = await 桥.编码.LSP清除服务器(项.扩展)
      设语言服务消息(结果.message)
      if (结果.ok) await 刷新语言服务()
    } catch (错误值) {
      设语言服务消息(错误文本(错误值))
    } finally {
      设语言服务加载(false)
    }
  }

  function 请求撤回最近变更() {
    设确认({
      标题: '撤回 AI 批量改动',
      说明: '将按记录把本轮 AI 写入的文件恢复到改动前内容。只影响记录中的文件；当前文件未保存时不会执行。',
      确认文: '确认撤回',
      危险: true,
      动作: 撤回最近变更
    })
  }

  function 执行确认() {
    const 动作 = 确认
    if (!动作) return
    设确认(null)
    void 动作.动作()
  }

  return (
    <div className="x-编码页">
      <header className="x-编码头">
        <div className="x-编码头文">
          <h1 className="x-页头标题">编码</h1>
          <p className="x-页头副">
            {概览加载
              ? '正在读取编码工作区…'
              : 概览?.已选择
                ? `${概览.名称} · ${概览.根目录}`
                : '在本地文件夹里浏览、编辑和提交代码'}
          </p>
        </div>
        <div className="x-页头操作">
          {概览?.已选择 && !属性?.指定工作区 ? (
            <button type="button" className="x-资源次钮" onClick={() => void 选择目录()} disabled={概览加载 || Boolean(忙)}>
              切换文件夹
            </button>
          ) : null}
          <button
            type="button"
            className="x-资源次钮"
            onClick={() => (终端开 ? 设终端开(false) : void 打开终端())}
            disabled={!概览?.已选择 || 终端加载 || Boolean(忙)}
          >
            {终端加载 ? '终端…' : 终端开 ? '收起终端' : '终端'}
          </button>
          <button
            type="button"
            className="x-资源次钮"
            onClick={() => void 打开语言服务()}
            disabled={!概览?.已选择 || 语言服务加载 || Boolean(忙)}
            title="检测和选择 Python、Go、Rust 等语言服务器"
          >
            语言服务
          </button>
          <button type="button" className="x-资源次钮" onClick={() => void 刷新概览()} disabled={概览加载 || Boolean(忙)}>
            刷新
          </button>
        </div>
      </header>

      {提示 || 错误 ? (
        <div className="x-编码状态" data-危={错误 ? '是' : '否'} role="status">
          {错误 || 提示}
        </div>
      ) : null}

      {概览加载 && !概览?.已选择 ? (
        <载入占位 标题="正在读取编码工作区…" 说明="工作区路径、Git 状态与最近变更会一起回来。" />
      ) : null}

      {!概览加载 && !概览?.已选择 && 概览错误 ? (
        <加载失败
          标题="编码工作区读取失败"
          详情={概览错误}
          重试={() => void 刷新概览()}
          重试中={概览加载}
        />
      ) : null}

      {!概览加载 && !概览?.已选择 && !概览错误 ? (
        <div className="x-编码空">
          <span className="x-编码空标" aria-hidden="true">
            <svg width="44" height="44" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 13.5A2.5 2.5 0 0 1 7.5 11h10l4 4h19a2.5 2.5 0 0 1 2.5 2.5v17A2.5 2.5 0 0 1 40.5 37h-33A2.5 2.5 0 0 1 5 34.5z" />
              <path d="M14 26h20M14 31h12" />
            </svg>
          </span>
          <div className="x-编码空题">选择一个本地文件夹开始</div>
          <p className="x-小字">不会自动修改工作区外的文件；全文查找用左上角全局搜索。</p>
          <button type="button" className="x-资源主钮" onClick={() => void 选择目录()}>
            选择编码工作区
          </button>
        </div>
      ) : null}

      {概览?.已选择 ? (
        <div className="x-编码体">
          <aside className="x-编码树">
            <div className="x-编码面板头">
              <span>文件</span>
              <div className="x-编码面板操作">
                <button
                  type="button"
                  className="x-小按钮"
                  data-主={批量模式 ? '是' : '否'}
                  onClick={() => {
                    设批量模式((旧) => !旧)
                    if (批量模式) 设已选(new Set())
                  }}
                  disabled={Boolean(忙)}
                >
                  批量
                </button>
                <button type="button" className="x-小按钮" onClick={() => 设新建开((旧) => !旧)} disabled={Boolean(忙)}>
                  新建
                </button>
                <button type="button" className="x-小按钮" onClick={() => 设树版本((旧) => 旧 + 1)} disabled={Boolean(忙)}>
                  刷新
                </button>
              </div>
            </div>

            {批量模式 ? (
              <div className="x-编码批量">
                <div className="x-编码批量行">
                  <span className="x-小字">已选 {已选.size} 个</span>
                  <button type="button" className="x-小按钮" onClick={() => 设已选(new Set())} disabled={!已选.size || Boolean(忙)}>
                    清空
                  </button>
                </div>
                <input
                  className="x-输入小"
                  value={批量目标}
                  onChange={(事件) => 设批量目标(事件.target.value)}
                  placeholder="目标文件夹，如 src/components"
                  aria-label="批量目标文件夹"
                  disabled={Boolean(忙)}
                />
                <div className="x-编码批量行">
                  <button type="button" className="x-小按钮" onClick={() => 执行批量('移动')} disabled={!已选.size || Boolean(忙)}>
                    移动
                  </button>
                  <button type="button" className="x-小按钮" onClick={() => 执行批量('复制')} disabled={!已选.size || Boolean(忙)}>
                    复制
                  </button>
                  <button
                    type="button"
                    className="x-小按钮"
                    data-危="是"
                    onClick={() => 执行批量('删除')}
                    disabled={!已选.size || Boolean(忙)}
                  >
                    删除
                  </button>
                </div>
              </div>
            ) : null}

            {新建开 ? (
              <div className="x-编码新建">
                <input
                  className="x-输入小"
                  value={新建路径}
                  onChange={(事件) => 设新建路径(事件.target.value)}
                  placeholder="src/新文件.ts"
                  aria-label="新文件路径"
                  onKeyDown={(事件) => {
                    if (事件.key === 'Enter') void 新建文件()
                    if (事件.key === 'Escape') 设新建开(false)
                  }}
                />
                <button type="button" className="x-小按钮" data-主="是" onClick={() => void 新建文件()} disabled={忙 === '新建'}>
                  创建
                </button>
              </div>
            ) : null}

            <div className="x-编码树列表 x-滚动" aria-label="文件树">
              <文件树节点
                key={树版本}
                条目们={概览.条目}
                层级={0}
                on文件={选文件}
                on错误={报错}
                选择模式={批量模式}
                已选={已选}
                on切换选择={切换已选}
              />
              {!概览.条目.length ? <div className="x-编码树空">这个文件夹是空的</div> : null}
            </div>
          </aside>

          <main className="x-编码主">
            {页签们.length ? (
              <div className="x-编码签条" role="tablist" aria-label="打开的文件">
                {页签们.map((项) => {
                  const 选中 = 当前文件?.相对路径 === 项.路径
                  const 未保存 = 项.草稿 !== 项.已保存内容
                  return (
                    <div
                      key={项.路径}
                      className="x-编码签"
                      role="tab"
                      tabIndex={0}
                      aria-selected={选中}
                      data-选={选中 ? '是' : '否'}
                      title={项.路径}
                      onClick={() => 选文件(项.路径)}
                      onKeyDown={(事件) => {
                        if (事件.target !== 事件.currentTarget) return
                        if (事件.key !== 'Enter' && 事件.key !== ' ') return
                        事件.preventDefault()
                        选文件(项.路径)
                      }}
                    >
                      <span className="x-编码签文">{项.路径.split('/').pop() || 项.路径}</span>
                      {未保存 ? <span className="x-编码签脏" aria-label="未保存" /> : null}
                      {选中 ? (
                        <button
                          type="button"
                          className="x-编码签关"
                          aria-label={`关闭 ${项.路径}`}
                          title={`关闭 ${项.路径}`}
                          onClick={(事件) => {
                            事件.stopPropagation()
                            关闭页签(项.路径)
                          }}
                        >×</button>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : null}
            <div className="x-编码主头">
              <div className="x-编码文件题" title={当前文件?.相对路径 || ''}>
                {当前文件?.相对路径 || '未打开文件'}
              </div>
              <div className="x-编码主操作">
                {当前文件 ? (
                  <>
                    <span className="x-小字">
                      {当前文件.编码} · {字节(当前文件.大小)}
                      {当前文件.可编辑 ? '' : ' · 只读'}
                      {脏 ? ' · 未保存' : ''}
                    </span>
                    <button
                      type="button"
                      className="x-小按钮"
                      onClick={() => void 查询语义()}
                      disabled={语义加载 || Boolean(忙)}
                      title="查询光标处的定义和引用（F12；直接使用未保存内容）"
                    >
                      {语义加载 ? '查询中…' : '语义'}
                    </button>
                    <button
                      type="button"
                      className="x-小按钮"
                      onClick={() => void 查询补全()}
                      disabled={补全加载 || Boolean(忙)}
                      title="查询光标处的补全候选（直接使用未保存内容）"
                    >
                      {补全加载 ? '补全中…' : '补全'}
                    </button>
                    <button
                      type="button"
                      className="x-小按钮"
                      onClick={() => void 查询诊断()}
                      disabled={诊断加载 || Boolean(忙)}
                      title="检查当前文件的语法和类型问题（直接使用未保存内容）"
                    >
                      {诊断加载 ? '检查中…' : '诊断'}
                    </button>
                    <button
                      type="button"
                      className="x-小按钮"
                      onClick={() => {
                        设重命名开((旧) => !旧)
                        设重命名结果(null)
                      }}
                      disabled={Boolean(忙)}
                      title="重命名光标处的符号（项目内引用一起改）"
                    >
                      重命名
                    </button>
                    <button
                      type="button"
                      className="x-小按钮"
                      onClick={() => {
                        设草稿(已保存内容)
                        报好('已还原到上次保存的内容')
                      }}
                      disabled={!脏 || Boolean(忙)}
                    >
                      还原
                    </button>
                    <button
                      type="button"
                      className="x-小按钮"
                      data-主="是"
                      onClick={() => void 保存文件()}
                      disabled={!脏 || !当前文件.可编辑 || 忙 === '保存'}
                    >
                      {忙 === '保存' ? '保存中…' : '保存'}
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            {重命名开 && 当前文件 ? (
              <div className="x-编码重命名">
                <span>把光标处的符号改名为</span>
                <input
                  className="x-输入小"
                  value={重命名名}
                  onChange={(事件) => 设重命名名(事件.target.value)}
                  placeholder="新名称"
                  aria-label="符号新名称"
                  onKeyDown={(事件) => {
                    if (事件.key === 'Enter') void 执行重命名()
                    if (事件.key === 'Escape') 设重命名开(false)
                  }}
                />
                <button type="button" className="x-小按钮" data-主="是" disabled={重命名加载} onClick={() => void 执行重命名()}>
                  {重命名加载 ? '修改中…' : '确认重命名'}
                </button>
                <button type="button" className="x-小按钮" onClick={() => 设重命名开(false)}>
                  取消
                </button>
                {重命名结果 && !重命名结果.ok ? <span className="x-编码诊断错">{重命名结果.说明}</span> : null}
              </div>
            ) : null}

            {补全结果 ? (
              <div className="x-编码补全" role="listbox" aria-label="补全候选">
                <div className="x-编码补全头">
                  <span>{补全结果.说明}</span>
                  <button type="button" className="x-小按钮" onClick={() => 设补全结果(null)}>关闭</button>
                </div>
                {补全结果.项.length ? (
                  <div className="x-编码补全列 x-滚动">
                    {补全结果.项.map((项) => (
                      <button
                        key={项.名称}
                        type="button"
                        className="x-编码补全行"
                        role="option"
                        onClick={() => 采纳补全(项)}
                      >
                        <b>{项.名称}</b>
                        <span>{项.种类}</span>
                        {项.详情 ? <small>{项.详情}</small> : null}
                      </button>
                    ))}
                  </div>
                ) : <div className="x-编码语义空">没有补全候选</div>}
              </div>
            ) : null}

            {诊断结果 ? (
              <div className="x-编码诊断">
                <div className="x-编码补全头">
                  <span>{诊断结果.说明}</span>
                  <button type="button" className="x-小按钮" onClick={() => 设诊断结果(null)}>关闭</button>
                </div>
                {诊断结果.项.length ? (
                  <div className="x-编码诊断列 x-滚动">
                    {诊断结果.项.map((项, 序) => (
                      <button
                        key={`${项.行}:${项.列}:${项.代码}:${序}`}
                        type="button"
                        className="x-编码诊断行"
                        data-严重度={项.严重度}
                        onClick={() => 跳转语义位置({ 路径: 项.路径, 行: 项.行, 列: 项.列 })}
                      >
                        <b>{项.严重度}</b>
                        <span>{项.行}:{项.列} · {项.消息}</span>
                        <small>{项.来源 === 'LSP' ? `LSP${项.代码 || ''}` : `TS${项.代码}`}</small>
                      </button>
                    ))}
                  </div>
                ) : <div className="x-编码语义空">没有发现问题</div>}
              </div>
            ) : null}

            {当前文件 ? (
              <div className="x-编码编辑器">
                <编辑器兜底
                  回退={
                    <textarea
                      className="x-编码文本域"
                      value={草稿}
                      onChange={(事件) => 设草稿(事件.target.value)}
                      onKeyDown={(事件) => {
                        if ((事件.ctrlKey || 事件.metaKey) && 事件.key.toLowerCase() === 's') {
                          事件.preventDefault()
                          if (脏) void 保存文件()
                        }
                      }}
                      readOnly={!当前文件.可编辑 || 文件加载}
                      spellCheck={false}
                      wrap="off"
                      aria-label={`编辑 ${当前文件.相对路径}`}
                    />
                  }
                >
                  <Suspense fallback={<div className="x-编码编辑器占位">正在加载编辑器…</div>}>
                    <异步编辑器
                    ref={编辑器引用}
                    值={草稿}
                    路径={当前文件.相对路径}
                    只读={!当前文件.可编辑 || 文件加载}
                    onChange={设草稿}
                    on保存={() => {
                      if (脏) void 保存文件()
                    }}
                    on定义={() => void 查询语义()}
                    on引用={() => void 查询语义()}
                    on重命名={() => {
                      设重命名开(true)
                      设重命名结果(null)
                    }}
                    补全源={async (路径, 行, 列, 前缀) => {
                      try {
                        const 结果 = await 桥.编码.语义补全(路径, 行, 列, 前缀, 草稿)
                        if (结果.ok) return 结果.项
                        const LSP = await 桥.编码.LSP查询('补全', 路径, 行, 列, 草稿)
                        return LSP.ok ? LSP.补全 : []
                      } catch {
                        return []
                      }
                    }}
                    诊断源={async (路径) => {
                      try {
                        const 结果 = await 桥.编码.语义诊断(路径, 草稿)
                        if (结果.ok) return 结果.项
                        const LSP = await 桥.编码.LSP查询('诊断', 路径, 1, 1, 草稿)
                        return LSP.ok ? LSP.诊断 : []
                      } catch {
                        return []
                      }
                    }}
                    悬停源={async (路径, 行, 列) => {
                      try {
                        const 结果 = await 桥.编码.语义悬停(路径, 行, 列, 草稿)
                        if (结果.ok) {
                          const 内容 = 结果.内容 || ''
                          return 内容
                        }
                        const LSP = await 桥.编码.LSP查询('悬停', 路径, 行, 列, 草稿)
                        return LSP.ok ? LSP.悬停 : ''
                      } catch {
                        return ''
                      }
                    }}
                    />
                  </Suspense>
                </编辑器兜底>
              </div>
            ) : (
              <div className="x-编码空编辑">
                <div className="x-编码空题">从左侧打开一个文本文件</div>
                <p className="x-小字">可以直接编辑并保存；保存前会检查文件是否被其他程序改过，避免覆盖别人的修改。</p>
              </div>
            )}

            {差异 ? (
              <div className="x-编码差异">
                <div className="x-编码差异头">
                  <span>{差异.相对路径}</span>
                  <button type="button" className="x-小按钮" onClick={() => 设差异(null)}>
                    关闭
                  </button>
                </div>
                <pre className="x-编码差异文">{差异.错误 || 差异.内容 || '没有差异'}{差异.是否截断 ? '\n… 已截断' : ''}</pre>
              </div>
            ) : null}

            {语义结果 ? (
              <div className="x-编码语义">
                <div className="x-编码语义头">
                  <span>
                    语义 · {语义结果.符号 || '当前位置'}
                    {语义结果.类型 ? <span className="x-小字"> · {语义结果.类型}</span> : null}
                  </span>
                  <button type="button" className="x-小按钮" onClick={() => 设语义结果(null)}>
                    关闭
                  </button>
                </div>
                <div className="x-编码语义说明">{语义结果.说明}</div>
                <div className="x-编码语义列 x-滚动">
                  <div className="x-编码语义组">定义 {语义结果.定义.length}</div>
                  {语义结果.定义.length ? (
                    语义结果.定义.map((项) => (
                      <button
                        key={`${项.路径}:${项.行}:${项.列}`}
                        type="button"
                        className="x-编码语义行"
                        onClick={() => 跳转语义位置(项)}
                        title={`${项.路径}:${项.行}:${项.列}`}
                      >
                        <span className="x-编码语义路径">{项.路径}</span>
                        <span className="x-编码语义位置">
                          {项.行}:{项.列}
                        </span>
                        <span className="x-编码语义预览">{项.预览}</span>
                      </button>
                    ))
                  ) : (
                    <div className="x-编码语义空">没有找到定义</div>
                  )}
                  <div className="x-编码语义组">引用 {语义结果.引用.length}</div>
                  {语义结果.引用.length ? (
                    语义结果.引用.map((项) => (
                      <button
                        key={`${项.路径}:${项.行}:${项.列}:引用`}
                        type="button"
                        className="x-编码语义行"
                        onClick={() => 跳转语义位置(项)}
                        title={`${项.路径}:${项.行}:${项.列}`}
                      >
                        <span className="x-编码语义路径">{项.路径}</span>
                        <span className="x-编码语义位置">
                          {项.行}:{项.列}
                        </span>
                        <span className="x-编码语义预览">{项.预览}</span>
                      </button>
                    ))
                  ) : (
                    <div className="x-编码语义空">没有找到引用</div>
                  )}
                </div>
              </div>
            ) : null}

            {终端开 ? (
              <div className="x-编码终端">
                <div className="x-编码终端头">
                  <span>{终端会话 ? `终端 · ${终端会话.程序}` : '终端 · 未启动'}</span>
                  <div className="x-编码面板操作">
                    {终端会话 ? (
                      <>
                        <span className="x-小字">{终端会话.模式 === '交互' ? `完整 PTY · ${终端会话.pty后端 || 'PTY'}` : '持久命令'}</span>
                        {终端会话.模式 === '交互' ? (
                          <>
                            <button type="button" className="x-小按钮" onClick={() => void 交互写入('\u0003')} title="发送 Ctrl+C">
                              Ctrl+C
                            </button>
                            <button type="button" className="x-小按钮" onClick={() => void 调整终端大小()}>
                              适配
                            </button>
                          </>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <button type="button" className="x-小按钮" data-主="是" onClick={() => void 打开终端()} disabled={终端加载}>
                          启动命令终端
                        </button>
                        <button type="button" className="x-小按钮" data-主="是" onClick={() => void 打开交互终端()} disabled={终端加载}>
                          启动完整 PTY
                        </button>
                      </>
                    )}
                    <button type="button" className="x-小按钮" onClick={() => void 关闭终端()} disabled={终端加载 || !终端会话}>
                      关闭终端
                    </button>
                    <button type="button" className="x-小按钮" onClick={() => 设终端开(false)}>
                      收起
                    </button>
                  </div>
                </div>
                <pre ref={终端输出引用} className="x-编码终端输出">
                  {终端输出 || '在下方输入命令；命令终端保留 cd/变量，完整 PTY 支持方向键、Ctrl+C 和全屏程序。'}
                </pre>
                <div className="x-编码终端输入行">
                  <span className="x-编码终端符">$</span>
                  <input
                    className="x-输入小"
                    value={终端输入}
                    onChange={(事件) => 设终端输入(事件.target.value)}
                    onKeyDown={(事件) => {
                      if (事件.key === 'Enter') {
                        事件.preventDefault()
                        if (!终端加载) void 执行终端()
                      }
                      if (终端会话?.模式 === '交互' && 事件.ctrlKey && 事件.key.toLowerCase() === 'c') {
                        事件.preventDefault()
                        void 交互写入('\u0003')
                      }
                    }}
                    placeholder={终端会话 ? (终端会话.模式 === '交互' ? '输入后 Enter 发送到 PTY；Ctrl+C 中断' : '输入命令，Enter 执行') : '先启动命令终端或完整 PTY'}
                    aria-label="终端命令"
                    disabled={!终端会话 || 终端加载}
                  />
                  <button
                    type="button"
                    className="x-小按钮"
                    data-主="是"
                    onClick={() => void 执行终端()}
                    disabled={!终端会话 || 终端加载 || (!终端输入 && 终端会话.模式 !== '交互')}
                  >
                    {终端加载 ? '运行中…' : 终端会话?.模式 === '交互' ? '发送' : '运行'}
                  </button>
                </div>
              </div>
            ) : null}
          </main>

          <aside className="x-编码Git">
            <div className="x-编码面板头">
              <span>Git</span>
              <div className="x-编码面板操作">
                <button type="button" className="x-小按钮" onClick={() => void 切换历史()} disabled={Boolean(忙) || !概览?.已选择}>
                  {历史开 ? '收起历史' : '历史'}
                </button>
                <button type="button" className="x-小按钮" onClick={() => void 刷新Git()} disabled={Boolean(忙)}>
                  刷新
                </button>
              </div>
            </div>

            {Git错误 ? <div className="x-编码Git错">{Git错误}</div> : null}

            {冲突 && (冲突.有冲突 || 冲突.操作中) ? (
              <div className="x-编码冲突">
                <div className="x-编码冲突头">
                  <b>{冲突.说明}</b>
                  {冲突.操作中 ? (
                    <div className="x-编码面板操作">
                      <button type="button" className="x-小按钮" data-主="是" disabled={冲突加载 || 冲突.有冲突} onClick={() => void 继续合并()}>
                        继续{冲突.操作中}
                      </button>
                      <button type="button" className="x-小按钮" disabled={冲突加载} onClick={取消合并}>
                        取消{冲突.操作中}
                      </button>
                    </div>
                  ) : null}
                </div>
                {冲突.文件.map((项) => (
                  <details key={项.相对路径} className="x-编码冲突项">
                    <summary>
                      <span>{项.相对路径}</span>
                      <small>{项.状态} · 我方 {项.我方版本} / 对方 {项.对方版本}</small>
                    </summary>
                    <div className="x-编码冲突预览">
                      <div>
                        <b>我方</b>
                        <pre>{项.我方预览}</pre>
                      </div>
                      <div>
                        <b>对方</b>
                        <pre>{项.对方预览}</pre>
                      </div>
                    </div>
                    {项.预览截断 ? <div className="x-小字">预览已截断，完整内容请打开文件查看。</div> : null}
                    <div className="x-编码面板操作">
                      <button type="button" className="x-小按钮" data-主="是" disabled={冲突加载} onClick={() => void 打开冲突合并(项.相对路径)}>
                        合并…
                      </button>
                      <button type="button" className="x-小按钮" disabled={冲突加载} onClick={() => void 解决冲突(项.相对路径, '我方')}>
                        保留我方
                      </button>
                      <button type="button" className="x-小按钮" disabled={冲突加载} onClick={() => void 解决冲突(项.相对路径, '对方')}>
                        保留对方
                      </button>
                      <button type="button" className="x-小按钮" disabled={冲突加载} onClick={() => void 解决冲突(项.相对路径, '两者')}>
                        两边都留
                      </button>
                    </div>
                  </details>
                ))}
              </div>
            ) : null}

            {Git ? (
              <>
                <div className="x-编码分支行">
                  <select
                    className="x-输入小"
                    value={选分支}
                    onChange={(事件) => 设选分支(事件.target.value)}
                    aria-label="选择 Git 分支"
                    disabled={Boolean(忙)}
                  >
                    {分支们?.列表.length ? (
                      分支们.列表.map((项) => (
                        <option key={项.名称} value={项.名称}>
                          {项.名称}{项.当前 ? '（当前）' : ''}
                        </option>
                      ))
                    ) : (
                      <option value={Git.分支}>{Git.分支}</option>
                    )}
                  </select>
                  <button type="button" className="x-小按钮" onClick={请求切换分支} disabled={Boolean(忙) || !分支们?.列表.length}>
                    切换
                  </button>
                </div>
                <div className="x-编码Git统计">
                  <span>{Git.分支}</span>
                  <span>
                    ↑{Git.领先} ↓{Git.落后} · {Git.变更.length} 个变更
                  </span>
                </div>

                {历史开 ? (
                  <div className="x-编码历史">
                    <div className="x-编码历史头">
                      <span>最近提交</span>
                      {历史加载 ? <span className="x-小字">读取中…</span> : 历史?.错误 ? <span className="x-小字">{历史.错误}</span> : null}
                    </div>
                    {历史?.提交.length ? (
                      历史.提交.slice(0, 8).map((项) => (
                        <button
                          key={项.哈希}
                          type="button"
                          className="x-编码历史行"
                          onClick={() => void 打开提交详情(项.哈希)}
                          disabled={详情加载 || Boolean(忙)}
                          title={`${项.短哈希} ${项.标题}`}
                        >
                          <span className="x-编码历史哈希">{项.短哈希}</span>
                          <span className="x-编码历史题">{项.标题 || '无标题提交'}</span>
                          <span className="x-编码历史元">{项.作者} · {提交时间(项.时间)}</span>
                        </button>
                      ))
                    ) : (
                      <div className="x-编码历史空">{历史加载 ? '正在读取提交历史…' : 历史?.错误 || '还没有提交记录'}</div>
                    )}
                  </div>
                ) : null}

                <div className="x-编码Git操作">
                  <button
                    type="button"
                    className="x-小按钮"
                    onClick={() => void 暂存(未暂存.map((项) => 项.相对路径))}
                    disabled={Boolean(忙) || !未暂存.length}
                  >
                    全部暂存
                  </button>
                  <span className="x-小字">{已暂存数} 个已暂存</span>
                  {变更记录 ? (
                    <button
                      type="button"
                      className="x-小按钮"
                      data-危="是"
                      title={`撤回最近一批 AI 改动（${变更记录.文件.length} 个文件，替换 ${变更记录.替换总数} 处）`}
                      onClick={请求撤回最近变更}
                      disabled={Boolean(忙) || 变更记录.状态 !== '可撤回'}
                    >
                      撤回 AI 改动
                    </button>
                  ) : null}
                </div>

                <div className="x-编码变更列 x-滚动" aria-label="工作区变更">
                  {Git.变更.length || 仅AI改动.length ? (
                    <>
                      {Git.变更.map((项) => (
                        <div className="x-编码变更行" key={`${项.相对路径}:${项.暂存}:${项.工作区}`}>
                          <div className="x-编码变更文">
                            <span className="x-编码变更路" title={项.相对路径}>
                              {项.相对路径}
                            </span>
                            <span className="x-编码药" data-态={状态类(项.状态)}>
                              {项.状态}
                            </span>
                            {AI路径.has(项.相对路径) ? (
                              <span className="x-编码药" data-态="AI" title="最近一次由 AI 修改">
                                AI
                              </span>
                            ) : null}
                          </div>
                          <div className="x-编码变更钮">
                            {项.暂存 === ' ' || 项.暂存 === '?' ? (
                              <button type="button" className="x-小按钮" onClick={() => void 暂存([项.相对路径])} disabled={Boolean(忙)}>
                                暂存
                              </button>
                            ) : (
                              <button type="button" className="x-小按钮" onClick={() => void 取消暂存([项.相对路径])} disabled={Boolean(忙)}>
                                取消
                              </button>
                            )}
                            <button type="button" className="x-小按钮" onClick={() => void 查看差异(项)} disabled={Boolean(忙)}>
                              差异
                            </button>
                          </div>
                        </div>
                      ))}
                      {仅AI改动.map((项) => (
                        <div className="x-编码变更行" key={`ai:${项.相对路径}`}>
                          <div className="x-编码变更文">
                            <span className="x-编码变更路" title={项.相对路径}>
                              {项.相对路径}
                            </span>
                            <span className="x-编码药" data-态="AI" title="最近一次由 AI 修改；Git 未列出该文件">
                              AI
                            </span>
                          </div>
                          <div className="x-编码变更钮">
                            <span className="x-小字">{项.撤回状态 || '未提交'}</span>
                          </div>
                        </div>
                      ))}
                    </>
                  ) : (
                    <div className="x-编码树空">工作区干净</div>
                  )}
                </div>

                <div className="x-编码提交">
                  <textarea
                    className="x-编码提交框"
                    value={提交说明}
                    onChange={(事件) => 设提交说明(事件.target.value)}
                    placeholder="提交说明…"
                    aria-label="Git 提交说明"
                  />
                  <button
                    type="button"
                    className="x-按钮"
                    data-主="是"
                    onClick={请求提交}
                    disabled={Boolean(忙) || !已暂存数 || !提交说明.trim()}
                  >
                    {忙 === '提交' ? '提交中…' : `提交 ${已暂存数} 个`}
                  </button>
                </div>
              </>
            ) : !Git错误 ? (
              <div className="x-编码树空">{概览?.已选择 ? '正在读取 Git…' : '选择工作区后读取 Git'}</div>
            ) : null}

            {变更记录 && !Git ? (
              <div className="x-编码最近">
                <div className="x-编码最近头">
                  <span>AI 批量改动 · {变更记录.文件.length} 个文件</span>
                  <button
                    type="button"
                    className="x-小按钮"
                    data-危="是"
                    onClick={请求撤回最近变更}
                    disabled={Boolean(忙) || 变更记录.状态 !== '可撤回'}
                  >
                    撤回
                  </button>
                </div>
                <div className="x-编码最近元">
                  {短时间(变更记录.时间)} · {变更记录.状态} · 替换 {变更记录.替换总数} 处
                </div>
                {变更记录.文件.slice(0, 3).map((项) => (
                  <div className="x-编码最近文件" key={项.相对路径} title={项.相对路径}>
                    {项.相对路径}
                    {项.撤回状态 ? ` · ${项.撤回状态}` : ''}
                  </div>
                ))}
              </div>
            ) : null}
          </aside>
        </div>
      ) : null}

      {语言服务开 ? createPortal(
        <div className="x-编码遮罩" role="presentation" onClick={() => 设语言服务开(false)}>
          <div className="x-编码详情 x-编码语言服务" role="dialog" aria-modal="true" aria-labelledby="语言服务标题" onClick={(事件) => 事件.stopPropagation()}>
            <div className="x-编码详情头">
              <div>
                <div className="x-编码确认题" id="语言服务标题">语言服务</div>
                <div className="x-编码详情元">检测本机的语言服务器；选择后会记住这台电脑上的路径。</div>
              </div>
              <button type="button" className="x-小按钮" onClick={() => 设语言服务开(false)}>关闭</button>
            </div>
            <p className="x-编码语言说明">
              应用不内置语言服务器。未检测到的语言可先安装对应的服务器，再点“选择文件”；也可以直接选择已经安装好的可执行文件。
            </p>
            {语言服务消息 ? <div className="x-编码语言消息">{语言服务消息}</div> : null}
            <div className="x-编码语言列表">
              {语言服务加载 && !语言服务.length ? (
                <div className="x-编码语言空">正在检测本机语言服务器…</div>
              ) : null}
              {!语言服务加载 && !语言服务.length ? (
                <div className="x-编码语言空">没有可检测的语言服务器。</div>
              ) : null}
              {语言服务.map((项) => (
                <div className="x-编码语言行" key={项.语言}>
                  <div className="x-编码语言文字">
                    <div className="x-编码语言标题">
                      <span>{项.名称}</span>
                      <span className="x-编码语言来源" data-有={项.已找到 ? '是' : '否'}>{项.来源}</span>
                    </div>
                    <div className="x-编码语言命令" title={项.命令}>{项.命令}</div>
                    <div className="x-编码语言提示">{项.说明}</div>
                  </div>
                  <div className="x-编码语言操作">
                    <button type="button" className="x-小按钮" onClick={() => void 选择语言服务器(项)} disabled={语言服务加载}>
                      {项.已找到 ? '更换' : '选择文件'}
                    </button>
                    {项.来源 === '自定义' ? (
                      <button type="button" className="x-小按钮" onClick={() => void 清除语言服务器(项)} disabled={语言服务加载}>
                        清除
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            <div className="x-编码语言底">
              常见安装方式：Python 用 <code>pip install basedpyright</code>；Go 用 <code>go install golang.org/x/tools/gopls@latest</code>；Rust 用 <code>rustup component add rust-analyzer</code>。
            </div>
          </div>
        </div>,
        document.documentElement,
      ) : null}

      {确认 ? createPortal(
        <div className="x-编码遮罩" role="presentation" onClick={() => 设确认(null)}>
          <div className="x-编码确认" role="dialog" aria-modal="true" aria-labelledby="编码确认标题" onClick={(事件) => 事件.stopPropagation()}>
            <div className="x-编码确认题" id="编码确认标题">{确认.标题}</div>
            <p className="x-编码确认说明">{确认.说明}</p>
            <div className="x-编码确认操作">
              <button type="button" className="x-按钮" onClick={() => 设确认(null)}>
                取消
              </button>
              <button type="button" className="x-按钮" data-危={确认.危险 ? '是' : '否'} data-主={确认.危险 ? '否' : '是'} onClick={执行确认}>
                {确认.确认文}
              </button>
            </div>
          </div>
        </div>,
        document.documentElement,
      ) : null}

      {提交详情 ? createPortal(
        <div className="x-编码遮罩" role="presentation" onClick={() => 设提交详情(null)}>
          <div className="x-编码详情" role="dialog" aria-modal="true" aria-labelledby="提交详情标题" onClick={(事件) => 事件.stopPropagation()}>
            <div className="x-编码详情头">
              <div>
                <div className="x-编码确认题" id="提交详情标题">提交 {提交详情.短哈希}</div>
                <div className="x-编码详情元">{提交详情.作者} · {提交时间(提交详情.时间)}</div>
              </div>
              <button type="button" className="x-小按钮" onClick={() => 设提交详情(null)}>关闭</button>
            </div>
            <div className="x-编码详情标题">{提交详情.标题 || '无标题提交'}</div>
            <div className="x-编码详情文件">
              {提交详情.文件.length
                ? `${提交详情.文件.length} 个文件：${提交详情.文件.slice(0, 5).map((项) => `${项.路径} +${项.增加}/-${项.删除}`).join('，')}${提交详情.文件.length > 5 ? '…' : ''}`
                : '没有文件变更'}
            </div>
            <pre className="x-编码详情文">{提交详情.错误 || 提交详情.差异 || '没有差异'}{提交详情.是否截断 ? '\n… 已截断' : ''}</pre>
          </div>
        </div>,
        document.documentElement,
      ) : null}

      {合并详情 ? (
        <冲突合并
          详情={合并详情}
          保存中={合并保存}
          错误={合并错误}
          on关闭={() => {
            if (!合并保存) 设合并详情(null)
          }}
          on保存={(内容) => void 保存冲突合并(内容)}
          on快速解决={(选择) => void 快速解决冲突合并(选择)}
        />
      ) : null}
    </div>
  )
}
