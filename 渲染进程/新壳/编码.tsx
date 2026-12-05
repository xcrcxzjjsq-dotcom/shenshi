import { useEffect, useMemo, useRef, useState } from 'react'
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
  编码批量变更集
} from '../../共享/类型'
import { 错误文本 } from './反馈'
import { 加载失败, 载入占位 } from './状态块'

interface 文件树属性 {
  条目们: 编码文件条目[]
  层级: number
  on文件: (相对路径: string) => void
  on错误: (消息: string) => void
}

function 文件树节点({ 条目们, 层级, on文件, on错误 }: 文件树属性) {
  return (
    <div>
      {条目们.map((条目) => (
        <单节点 key={条目.相对路径} 条目={条目} 层级={层级} on文件={on文件} on错误={on错误} />
      ))}
    </div>
  )
}

function 单节点({
  条目,
  层级,
  on文件,
  on错误
}: {
  条目: 编码文件条目
  层级: number
  on文件: (相对路径: string) => void
  on错误: (消息: string) => void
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
      <button
        type="button"
        className="x-编码树行"
        data-目录={条目.类型 === '目录' ? '是' : '否'}
        style={{ paddingLeft: 8 + 层级 * 16 }}
        onClick={() => void 切换()}
        title={条目.相对路径}
      >
        <span className="x-编码树标">{条目.类型 === '目录' ? (展开 ? '▾' : '▸') : '·'}</span>
        <span className="x-编码树名">{条目.名称}</span>
        {加载 ? <span className="x-编码树加载">…</span> : null}
      </button>
      {展开 && 子们 ? <文件树节点 条目们={子们} 层级={层级 + 1} on文件={on文件} on错误={on错误} /> : null}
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

export function 编码面(属性?: { 定位文件?: { 路径: string; 键: number } }) {
  const [概览, 设概览] = useState<编码工作区概览 | null>(null)
  const [概览加载, 设概览加载] = useState(true)
  const [概览错误, 设概览错误] = useState('')
  const [当前文件, 设当前文件] = useState<编码文件内容 | null>(null)
  const [草稿, 设草稿] = useState('')
  const [已保存内容, 设已保存内容] = useState('')
  const [文件加载, 设文件加载] = useState(false)
  const [树版本, 设树版本] = useState(0)
  const [Git, 设Git] = useState<编码Git状态 | null>(null)
  const [Git错误, 设Git错误] = useState('')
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
  const 载入序号 = useRef(0)
  const 行号滚动 = useRef<HTMLDivElement | null>(null)

  const 脏 = Boolean(当前文件 && 草稿 !== 已保存内容)
  const 行号 = useMemo(() => 草稿.split('\n').map((_, 序号) => 序号 + 1), [草稿])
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

  function 报错(错误值: unknown) {
    设错误(错误文本(错误值))
    设提示('')
  }

  function 报好(消息: string) {
    设提示(消息)
    设错误('')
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
    } catch (错误值) {
      设Git(null)
      设分支们(null)
      设Git错误(错误文本(错误值))
    }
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
    const 目标 = 属性?.定位文件
    if (目标?.键 && 目标.路径) void 载入文件(目标.路径)
  }, [属性?.定位文件?.键])

  useEffect(() => {
    if (概览?.已选择) void 刷新Git(概览)
  }, [概览?.根目录, 概览?.已选择])

  async function 选择目录() {
    if (脏) {
      报错('当前文件有未保存修改，请先保存或还原后再切换工作区')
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
          设差异(null)
          设历史(null)
          设提交详情(null)
          设历史开(false)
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

  async function 载入文件(相对路径: string) {
    const 序号 = ++载入序号.current
    设文件加载(true)
    设错误('')
    try {
      const 文件 = await 桥.编码.读取(相对路径)
      if (序号 !== 载入序号.current) return
      设当前文件(文件)
      设草稿(文件.内容)
      设已保存内容(文件.内容)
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
    if (脏) {
      设确认({
        标题: '切换文件',
        说明: `当前文件 ${当前文件?.相对路径} 有未保存的修改。切换会丢失这些修改。`,
        确认文: '放弃修改并切换',
        危险: true,
        动作: () => void 载入文件(相对路径)
      })
      return
    }
    void 载入文件(相对路径)
  }

  async function 保存文件() {
    if (!当前文件 || !当前文件.可编辑) {
      报错('当前文件不可写，不能保存')
      return
    }
    if (!脏) {
      报好('没有需要保存的修改')
      return
    }
    设忙('保存')
    设错误('')
    try {
      const 结果 = await 桥.编码.保存(当前文件.相对路径, 草稿, 当前文件.修改时间)
      设当前文件({ ...当前文件, 大小: 结果.大小, 修改时间: 结果.修改时间 })
      设已保存内容(草稿)
      报好(`已保存 ${结果.相对路径}`)
      await 刷新Git()
    } catch (错误值) {
      报错(错误值)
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
          {概览?.已选择 ? (
            <button type="button" className="x-资源次钮" onClick={() => void 选择目录()} disabled={概览加载 || Boolean(忙)}>
              切换文件夹
            </button>
          ) : null}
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
          <span className="x-编码空标" aria-hidden="true">📁</span>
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
                <button type="button" className="x-小按钮" onClick={() => 设新建开((旧) => !旧)} disabled={Boolean(忙)}>
                  新建
                </button>
                <button type="button" className="x-小按钮" onClick={() => 设树版本((旧) => 旧 + 1)} disabled={Boolean(忙)}>
                  刷新
                </button>
              </div>
            </div>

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
              />
              {!概览.条目.length ? <div className="x-编码树空">这个文件夹是空的</div> : null}
            </div>
          </aside>

          <main className="x-编码主">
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
                    </span>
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

            {当前文件 ? (
              <div className="x-编码编辑器">
                <div className="x-编码行号" ref={行号滚动} aria-hidden="true">
                  {行号.map((号) => (
                    <div key={号}>{号}</div>
                  ))}
                </div>
                <textarea
                  className="x-编码文本域"
                  value={草稿}
                  onChange={(事件) => 设草稿(事件.target.value)}
                  onScroll={(事件) => {
                    if (行号滚动.current) 行号滚动.current.scrollTop = 事件.currentTarget.scrollTop
                  }}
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
    </div>
  )
}
