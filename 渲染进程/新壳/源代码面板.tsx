import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  编码Git变更,
  编码Git差异,
  编码Git状态,
  编码Git分支列表,
  编码Git历史,
  编码Git提交,
  编码Git提交详情,
  编码Git冲突结果,
  编码Git冲突文件,
  编码Git冲突详情,
  编码Git冲突选择
} from '../../共享/类型'
import { 桥 } from '../接口/桥接'
import { 错误文本 } from './反馈'

type 属性 = {
  工作区: string
  on打开编码: () => void
  on打开文件?: (路径: string, 根目录?: string) => void
  on提示: (文本: string) => void
}

type 组 = '暂存' | '未暂存'
type 面板页 = '更改' | '历史'

const 组标题: Record<组, string> = {
  暂存: '已暂存的更改',
  未暂存: '更改'
}

function 分支图() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="6" cy="5" r="2" />
      <circle cx="6" cy="19" r="2" />
      <circle cx="18" cy="7" r="2" />
      <path d="M6 7v10M8 12h4a4 4 0 0 0 4-4V9" />
    </svg>
  )
}

function 编辑图() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
      <path d="m13.5 6.5 4 4" />
    </svg>
  )
}

function 下箭头() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}

function 提交日期(时间: string): string {
  const 日期 = new Date(时间)
  if (Number.isNaN(日期.getTime())) return 时间
  return 日期.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
}

function 可打开文件(项: 编码Git变更): boolean {
  return 项.暂存 !== 'D' && 项.工作区 !== 'D' && !是已忽略(项)
}

function 是未跟踪(项: 编码Git变更): boolean {
  return 项.暂存 === '?' && 项.工作区 === '?'
}

function 是已忽略(项: 编码Git变更): boolean {
  return 项.暂存 === '!' && 项.工作区 === '!'
}

function 状态类型(项: 编码Git变更): string {
  if (是未跟踪(项)) return '未跟踪'
  if (是已忽略(项)) return '已忽略'
  if (项.暂存 === 'U' || 项.工作区 === 'U' || 项.状态.includes('冲突')) return '冲突'
  if (项.暂存 === 'D' || 项.工作区 === 'D') return '删除'
  if (项.暂存 === 'R' || 项.工作区 === 'R') return '重命名'
  if (项.暂存 === 'A' || 项.工作区 === 'A') return '新增'
  if (项.暂存 !== ' ' && 项.暂存 !== '?') return '暂存'
  return '修改'
}

function 是冲突变更(项: 编码Git变更): boolean {
  return 项.暂存 === 'U' || 项.工作区 === 'U' || 项.状态.includes('冲突')
}

function 短码(项: 编码Git变更): string {
  if (是未跟踪(项)) return 'U'
  if (是已忽略(项)) return '!'
  const 暂存 = 项.暂存.trim()
  const 工作区 = 项.工作区.trim()
  return `${暂存 || '·'}${工作区 || '·'}`
}

function 组键(组名: 组, 相对路径: string): string {
  return `${组名}:${相对路径}`
}

function 提交时间(时间: number): string {
  const 日期 = new Date(时间)
  if (Number.isNaN(日期.getTime())) return ''
  return 日期.toLocaleTimeString('zh-CN', { hour12: false })
}

function 差异行(文本: string) {
  const 行们 = (文本 || '没有文本差异').split('\n')
  return 行们.map((行, 序) => {
    const 态 = 行.startsWith('diff ') || 行.startsWith('---') || 行.startsWith('+++') || 行.startsWith('index ')
      ? '头'
      : 行.startsWith('@@')
        ? '块'
        : 行.startsWith('+')
          ? '加'
          : 行.startsWith('-')
            ? '删'
            : ''
    return <span key={`${序}-${行.slice(0, 8)}`} data-态={态}>{行}{序 < 行们.length - 1 ? '\n' : ''}</span>
  })
}

export function 源代码面板({ 工作区, on打开编码, on打开文件, on提示 }: 属性) {
  const [状态, 设状态] = useState<编码Git状态 | null>(null)
  const [载入, 设载入] = useState(true)
  const [错误, 设错误] = useState('')
  const [忙, 设忙] = useState<'' | '暂存' | '取消暂存' | '提交' | '切换分支' | '解决冲突' | '继续合并' | '取消合并'>('')
  const [选中, 设选中] = useState<Record<string, boolean>>({})
  const [差异路径, 设差异路径] = useState('')
  const [差异, 设差异] = useState<编码Git差异 | null>(null)
  const [差异载入, 设差异载入] = useState(false)
  const [差异错误, 设差异错误] = useState('')
  const [提交说明, 设提交说明] = useState('')
  const [确认提交, 设确认提交] = useState(false)
  const [页签, 设页签] = useState<面板页>('更改')
  const [分支板, 设分支板] = useState(false)
  const [分支们, 设分支们] = useState<编码Git分支列表 | null>(null)
  const [分支加载, 设分支加载] = useState(false)
  const [分支错, 设分支错] = useState('')
  const [待切分支, 设待切分支] = useState('')
  const [历史, 设历史] = useState<编码Git历史 | null>(null)
  const [历史加载, 设历史加载] = useState(false)
  const [历史错, 设历史错] = useState('')
  const [提交详情, 设提交详情] = useState<编码Git提交详情 | null>(null)
  const [详情加载, 设详情加载] = useState(false)
  const [详情错, 设详情错] = useState('')
  const [冲突, 设冲突] = useState<编码Git冲突结果 | null>(null)
  const [冲突加载, 设冲突加载] = useState(false)
  const [冲突错, 设冲突错] = useState('')
  const [冲突路径, 设冲突路径] = useState('')
  const [冲突详情, 设冲突详情] = useState<编码Git冲突详情 | null>(null)
  const [冲突详情加载, 设冲突详情加载] = useState(false)
  const [冲突详情错, 设冲突详情错] = useState('')
  const [冲突选择, 设冲突选择] = useState<Record<string, 编码Git冲突选择>>({})
  const [确认取消合并, 设确认取消合并] = useState(false)

  const 刷新号 = useRef(0)
  const 差异号 = useRef(0)
  const 历史号 = useRef(0)
  const 详情号 = useRef(0)
  const 分支号 = useRef(0)
  const 冲突号 = useRef(0)
  const 冲突详情号 = useRef(0)
  const 操作锁 = useRef(false)

  const 已暂存 = useMemo(
    () => (状态?.变更 || []).filter((项) => !是冲突变更(项) && 项.暂存 !== ' ' && 项.暂存 !== '?' && 项.暂存 !== '!'),
    [状态]
  )
  const 未暂存 = useMemo(
    () => (状态?.变更 || []).filter(
      (项) => !是冲突变更(项) && !是已忽略(项) && (项.暂存 === ' ' || 项.暂存 === '?' || 项.工作区 !== ' ')
    ),
    [状态]
  )

  async function 刷新(静默 = false): Promise<void> {
    const 代 = ++刷新号.current
    if (!静默) 设载入(true)
    try {
      const 新状态 = await 桥.编码.Git状态()
      if (代 !== 刷新号.current) return
      设状态(新状态)
      设错误('')
      设选中({})
      设确认提交(false)
      设待切分支('')
      关闭差异()
      void 读取冲突()
      void 读取分支()
      if (页签 === '历史') void 读取历史()
    } catch (错误值) {
      if (代 !== 刷新号.current) return
      设状态(null)
      设错误(错误文本(错误值))
      设选中({})
      设确认提交(false)
      设分支们(null)
      设分支错('')
      设历史(null)
      设历史错('')
      设待切分支('')
      关闭差异()
      关闭提交详情()
      关闭冲突()
    } finally {
      if (代 === 刷新号.current && !静默) 设载入(false)
    }
  }

  function 同根(左: string, 右: string): boolean {
    const 规范 = (值: string) => 值.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    return 规范(左) === 规范(右)
  }

  useEffect(() => {
    let 取消 = false
    设载入(true)
    设错误('')
    void (async () => {
      const 目标 = 工作区.trim()
      if (目标) {
        try {
          const 概览 = await 桥.编码.概览()
          if (!同根(概览.根目录, 目标)) await 桥.编码.设目录(目标)
        } catch (错误值) {
          if (取消) return
          设状态(null)
          设错误(`无法进入当前工作区：${错误文本(错误值)}`)
          设载入(false)
          return
        }
      }
      if (!取消) await 刷新()
    })()
    return () => {
      取消 = true
      刷新号.current += 1
      差异号.current += 1
      历史号.current += 1
      详情号.current += 1
      分支号.current += 1
      冲突号.current += 1
      冲突详情号.current += 1
    }
    // 工作区变化时重新对齐编码根目录；刷新函数只读取当前根目录
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [工作区])

  async function 打开差异(项: 编码Git变更): Promise<void> {
    const 代 = ++差异号.current
    设差异路径(项.相对路径)
    设差异载入(true)
    设差异错误('')
    try {
      const 结果 = await 桥.编码.Git差异(项.相对路径)
      if (代 !== 差异号.current) return
      设差异(结果)
      设差异错误(结果.错误 || '')
    } catch (错误值) {
      if (代 !== 差异号.current) return
      设差异(null)
      设差异错误(错误文本(错误值))
    } finally {
      if (代 === 差异号.current) 设差异载入(false)
    }
  }

  function 关闭差异(): void {
    差异号.current += 1
    设差异路径('')
    设差异(null)
    设差异错误('')
    设差异载入(false)
  }

  async function 读取分支(): Promise<void> {
    const 代 = ++分支号.current
    设分支加载(true)
    设分支错('')
    try {
      const 结果 = await 桥.编码.Git分支列表()
      if (代 !== 分支号.current) return
      设分支们(结果)
      设分支错(结果.错误 || '')
    } catch (错误值) {
      if (代 !== 分支号.current) return
      设分支们(null)
      设分支错(错误文本(错误值))
    } finally {
      if (代 === 分支号.current) 设分支加载(false)
    }
  }

  async function 读取历史(): Promise<void> {
    const 代 = ++历史号.current
    关闭提交详情()
    设历史加载(true)
    设历史错('')
    try {
      const 结果 = await 桥.编码.Git历史()
      if (代 !== 历史号.current) return
      设历史(结果)
      设历史错(结果.错误 || '')
    } catch (错误值) {
      if (代 !== 历史号.current) return
      设历史(null)
      设历史错(错误文本(错误值))
    } finally {
      if (代 === 历史号.current) 设历史加载(false)
    }
  }

  async function 打开提交详情(提交: 编码Git提交): Promise<void> {
    const 代 = ++详情号.current
    设提交详情(null)
    设详情加载(true)
    设详情错('')
    try {
      const 结果 = await 桥.编码.Git提交(提交.哈希)
      if (代 !== 详情号.current) return
      设提交详情(结果)
      设详情错(结果.错误 || '')
    } catch (错误值) {
      if (代 !== 详情号.current) return
      设提交详情(null)
      设详情错(错误文本(错误值))
    } finally {
      if (代 === 详情号.current) 设详情加载(false)
    }
  }

  function 关闭提交详情(): void {
    详情号.current += 1
    设提交详情(null)
    设详情错('')
    设详情加载(false)
  }

  async function 读取冲突(): Promise<void> {
    const 代 = ++冲突号.current
    设冲突加载(true)
    设冲突错('')
    try {
      const 结果 = await 桥.编码.Git冲突()
      if (代 !== 冲突号.current) return
      设冲突(结果)
      if (冲突路径 && !结果.文件.some((项) => 项.相对路径 === 冲突路径)) 关闭冲突()
    } catch (错误值) {
      if (代 !== 冲突号.current) return
      设冲突(null)
      设冲突错(错误文本(错误值))
    } finally {
      if (代 === 冲突号.current) 设冲突加载(false)
    }
  }

  async function 打开冲突(项: 编码Git冲突文件): Promise<void> {
    if (冲突详情加载) return
    const 代 = ++冲突详情号.current
    设冲突路径(项.相对路径)
    设冲突详情(null)
    设冲突详情加载(true)
    设冲突详情错('')
    设冲突选择({})
    设确认取消合并(false)
    关闭差异()
    try {
      const 结果 = await 桥.编码.Git冲突详情(项.相对路径)
      if (代 !== 冲突详情号.current) return
      设冲突详情(结果)
      设冲突详情错(结果.ok ? '' : 结果.说明)
    } catch (错误值) {
      if (代 !== 冲突详情号.current) return
      设冲突详情(null)
      设冲突详情错(错误文本(错误值))
    } finally {
      if (代 === 冲突详情号.current) 设冲突详情加载(false)
    }
  }

  function 关闭冲突(): void {
    冲突详情号.current += 1
    设冲突路径('')
    设冲突详情(null)
    设冲突详情错('')
    设冲突详情加载(false)
    设冲突选择({})
    设确认取消合并(false)
  }

  function 选择冲突块(块号: string, 选择: 编码Git冲突选择): void {
    设冲突选择((旧) => ({ ...旧, [块号]: 选择 }))
  }

  function 生成合并文本(详情: 编码Git冲突详情): string | null {
    const 冲突块们 = 详情.块.filter((项) => 项.类型 === '冲突')
    if (冲突块们.some((项) => !冲突选择[项.id])) return null
    const 换行 = 详情.自动结果.includes('\r\n') ? '\r\n' : '\n'
    return 详情.块.map((项) => {
      if (项.类型 === '自动') return 项.结果
      const 选择 = 冲突选择[项.id]
      if (选择 === '我方') return 项.我方
      if (选择 === '对方') return 项.对方
      return `${项.我方}${换行}${项.对方}`
    }).join(换行)
  }

  async function 采用冲突侧(选择: 编码Git冲突选择): Promise<void> {
    if (操作锁.current || 忙 || !冲突路径) return
    操作锁.current = true
    设忙('解决冲突')
    try {
      const 结果 = await 桥.编码.Git解决冲突(冲突路径, 选择)
      if (!结果.ok) throw new Error(结果.message || '解决冲突失败')
      on提示(结果.message)
      关闭冲突()
      await 刷新(true)
    } catch (错误值) {
      on提示(错误文本(错误值))
    } finally {
      操作锁.current = false
      设忙('')
    }
  }

  async function 应用合并结果(): Promise<void> {
    if (操作锁.current || 忙 || !冲突详情 || !冲突路径) return
    const 内容 = 生成合并文本(冲突详情)
    if (内容 === null) {
      on提示('还有冲突块没有选择保留哪一侧')
      return
    }
    操作锁.current = true
    设忙('解决冲突')
    try {
      const 结果 = await 桥.编码.Git写入合并(冲突路径, 内容)
      if (!结果.ok) throw new Error(结果.message || '写入合并结果失败')
      on提示(结果.message)
      关闭冲突()
      await 刷新(true)
    } catch (错误值) {
      on提示(错误文本(错误值))
    } finally {
      操作锁.current = false
      设忙('')
    }
  }

  async function 继续合并(): Promise<void> {
    if (操作锁.current || 忙) return
    if (冲突?.有冲突) {
      on提示('还有未解决的冲突，请先逐项处理')
      return
    }
    操作锁.current = true
    设忙('继续合并')
    try {
      const 结果 = await 桥.编码.Git继续合并()
      if (!结果.ok) throw new Error(结果.message || '继续当前 Git 操作失败')
      on提示(结果.message)
      关闭冲突()
      await 刷新(true)
    } catch (错误值) {
      on提示(错误文本(错误值))
    } finally {
      操作锁.current = false
      设忙('')
    }
  }

  async function 取消合并(): Promise<void> {
    if (操作锁.current || 忙) return
    if (!确认取消合并) {
      设确认取消合并(true)
      return
    }
    操作锁.current = true
    设忙('取消合并')
    try {
      const 结果 = await 桥.编码.Git取消合并()
      if (!结果.ok) throw new Error(结果.message || '取消当前 Git 操作失败')
      on提示(结果.message)
      设确认取消合并(false)
      关闭冲突()
      await 刷新(true)
    } catch (错误值) {
      on提示(错误文本(错误值))
    } finally {
      操作锁.current = false
      设忙('')
    }
  }

  function 切换页签(新页签: 面板页): void {
    if (新页签 === 页签) return
    设页签(新页签)
    设分支板(false)
    设待切分支('')
    关闭差异()
    if (新页签 === '历史') {
      关闭提交详情()
      void 读取历史()
    }
  }

  async function 执行切换分支(分支: string): Promise<void> {
    if (操作锁.current || 忙) return
    if (!分支 || 分支 === 状态?.分支) {
      设分支板(false)
      设待切分支('')
      return
    }
    操作锁.current = true
    设忙('切换分支')
    try {
      const 结果 = await 桥.编码.Git切换分支(分支)
      if (!结果.ok) throw new Error(结果.message || '切换分支失败')
      on提示(结果.message)
      设分支板(false)
      设待切分支('')
      await 刷新(true)
      if (页签 === '历史') await 读取历史()
    } catch (错误值) {
      on提示(错误文本(错误值))
    } finally {
      操作锁.current = false
      设忙('')
    }
  }

  function 选择分支(分支: string): void {
    if (!分支 || 分支 === 状态?.分支) {
      设分支板(false)
      设待切分支('')
      return
    }
    if ((状态?.变更.length || 0) > 0) {
      设待切分支(分支)
      return
    }
    void 执行切换分支(分支)
  }

  function 切换选中(组名: 组, 项: 编码Git变更): void {
    const 键 = 组键(组名, 项.相对路径)
    设选中((旧) => ({ ...旧, [键]: !旧[键] }))
  }

  function 组全选(组名: 组, 列表: 编码Git变更[]): void {
    const 全选 = 列表.length > 0 && 列表.every((项) => 选中[组键(组名, 项.相对路径)])
    设选中((旧) => {
      const 新 = { ...旧 }
      for (const 项 of 列表) {
        const 键 = 组键(组名, 项.相对路径)
        if (全选) delete 新[键]
        else 新[键] = true
      }
      return 新
    })
  }

  function 组选中路径(组名: 组, 列表: 编码Git变更[]): string[] {
    return 列表.filter((项) => 选中[组键(组名, 项.相对路径)]).map((项) => 项.相对路径)
  }

  async function 执行暂存(组名: 组, 路径们: string[]): Promise<void> {
    if (操作锁.current || 忙) return
    if (!路径们.length) {
      on提示(`先选择要${组名 === '暂存' ? '取消暂存' : '暂存'}的文件`)
      return
    }
    操作锁.current = true
    设忙(组名 === '暂存' ? '取消暂存' : '暂存')
    try {
      const 结果 = 组名 === '暂存'
        ? await 桥.编码.Git取消暂存(路径们)
        : await 桥.编码.Git暂存(路径们)
      if (!结果.ok) throw new Error(结果.message || 'Git 操作失败')
      on提示(结果.message)
      if (差异路径 && 路径们.includes(差异路径)) 关闭差异()
      await 刷新(true)
    } catch (错误值) {
      on提示(错误文本(错误值))
    } finally {
      操作锁.current = false
      设忙('')
    }
  }

  async function 提交(): Promise<void> {
    if (操作锁.current || 忙) return
    if (有未解决冲突) {
      on提示('还有未解决冲突，请先在 Git 冲突区域处理')
      return
    }
    if (合并中) {
      const 操作 = 冲突?.操作中 || ''
      const 名称 = 操作.startsWith('变基') ? '变基' : 操作 === '拣选提交' ? '拣选' : 操作 === '还原提交' ? '还原' : '合并'
      on提示(`当前有${名称}操作未完成，请先在 Git 冲突区域点「继续${名称}」`)
      return
    }
    const 说明 = 提交说明.trim()
    if (!说明) {
      on提示('请填写提交说明')
      return
    }
    if (!已暂存.length) {
      on提示('没有已暂存的变更，无法提交')
      return
    }
    操作锁.current = true
    设忙('提交')
    try {
      const 结果 = await 桥.编码.Git提交变更(说明)
      if (!结果.ok) throw new Error(结果.message || '提交失败')
      on提示(`${结果.message}${结果.标题 ? `：${结果.标题}` : ''}${结果.统计 ? ` · ${结果.统计}` : ''}`)
      设提交说明('')
      设确认提交(false)
      关闭差异()
      await 刷新(true)
    } catch (错误值) {
      on提示(错误文本(错误值))
    } finally {
      操作锁.current = false
      设忙('')
    }
  }

  const 已暂存选中 = 组选中路径('暂存', 已暂存)
  const 未暂存选中 = 组选中路径('未暂存', 未暂存)
  const 有未解决冲突 = Boolean(冲突?.有冲突)
  const 合并中 = Boolean(冲突?.操作中)
  const 操作中 = 冲突?.操作中 || ''
  const 变基中 = 操作中.startsWith('变基')
  const 操作名称 = 变基中 ? '变基' : 操作中 === '拣选提交' ? '拣选' : 操作中 === '还原提交' ? '还原' : '合并'
  const 我方短名 = 变基中 ? '基座' : '我方'
  const 我方全名 = 变基中 ? '目标分支（我方）' : '我方'
  const 对方短名 = 变基中 ? '提交' : '对方'
  const 对方全名 = 变基中 ? '被变基提交（对方）' : '对方'
  const 可提交 = Boolean(已暂存.length && 提交说明.trim() && !忙 && !有未解决冲突 && !合并中)

  function 渲染冲突详情() {
    if (冲突详情加载) return <div className="x-源控合并空">正在读取三方合并内容…</div>
    if (冲突详情错) return <div className="x-源控合并空">{冲突详情错}</div>
    if (!冲突详情) return null
    const 冲突块们 = 冲突详情.块.filter((项) => 项.类型 === '冲突')
    const 未选数 = 冲突块们.filter((项) => !冲突选择[项.id]).length
    const 只能整文件 = 冲突详情.二进制 || 冲突详情.过大
    return (
      <section className="x-源控合并" aria-label={`${冲突详情.相对路径} 的冲突内容`}>
        <div className="x-源控合并头">
          <strong title={冲突详情.相对路径}>{冲突详情.相对路径}</strong>
          <button type="button" className="x-源控文字钮" onClick={关闭冲突}>关闭</button>
        </div>
        <p className="x-源控合并说明">{冲突详情.说明}</p>
        {变基中 ? (
          <p className="x-源控合并注">
            变基时 Git 的「我方」是目标分支（基座），「对方」是正在应用的提交；下面按你希望保留的内容标注。
          </p>
        ) : null}
        {只能整文件 ? (
          <p className="x-源控合并警">
            {冲突详情.二进制 ? '二进制文件无法逐块合并' : '文件超过 2 MB，无法逐块合并'}，只能在下方整文件采用一侧。
          </p>
        ) : null}
        {冲突块们.map((块, 序) => (
          <div className="x-源控合并块" key={块.id}>
            <div className="x-源控合并块头">
              <span>冲突 {序 + 1}</span>
              <span className="x-源控合并选">
                {(['我方', '对方', '两者'] as const).map((选择) => (
                  <button
                    key={选择}
                    type="button"
                    className="x-源控选钮"
                    data-选={冲突选择[块.id] === 选择 ? '是' : '否'}
                    onClick={() => 选择冲突块(块.id, 选择)}
                  >
                    {选择 === '我方' ? `留${我方短名}` : 选择 === '对方' ? `留${对方短名}` : '两方都留'}
                  </button>
                ))}
              </span>
            </div>
            <div className="x-源控合并侧">
              <div className="x-源控合并侧列">
                <b>{我方全名}</b>
                <pre className="x-源控合并文">{块.我方 || '（这一侧为空）'}</pre>
              </div>
              <div className="x-源控合并侧列">
                <b>{对方全名}</b>
                <pre className="x-源控合并文">{块.对方 || '（这一侧为空）'}</pre>
              </div>
            </div>
          </div>
        ))}
        {!只能整文件 && !冲突块们.length ? (
          <div className="x-源控合并自动">
            没有文本冲突；可以直接写入自动合并结果（{冲突详情.块.length} 个合并块）。
          </div>
        ) : null}
        <div className="x-源控合并底">
          <div className="x-源控合并采用">
            <span>整文件采用</span>
            <button type="button" className="x-源控文字钮" disabled={Boolean(忙)} onClick={() => void 采用冲突侧('我方')}>
              {我方短名}
            </button>
            <button type="button" className="x-源控文字钮" disabled={Boolean(忙)} onClick={() => void 采用冲突侧('对方')}>
              {对方短名}
            </button>
            {!只能整文件 ? (
              <button type="button" className="x-源控文字钮" disabled={Boolean(忙)} onClick={() => void 采用冲突侧('两者')}>
                两者
              </button>
            ) : null}
          </div>
          <button
            type="button"
            className="x-源控主钮"
            disabled={Boolean(忙) || 只能整文件 || 未选数 > 0}
            onClick={() => void 应用合并结果()}
          >
            {忙 === '解决冲突' ? '处理中…' : 冲突块们.length ? '应用逐块结果' : '写入自动合并'}
          </button>
        </div>
        {未选数 > 0 ? (
          <p className="x-源控合并缺">还有 {未选数} 个冲突块没有选择保留哪一侧。</p>
        ) : null}
      </section>
    )
  }

  function 渲染冲突() {
    const 有区域 = Boolean(冲突?.有冲突 || 冲突?.操作中 || 冲突加载 || 冲突错 || 冲突路径)
    if (!有区域) return null
    return (
      <section className="x-源控冲突" aria-label="Git 冲突">
        <div className="x-源控冲突头">
          <span>Git 冲突</span>
          <span>
            {冲突加载
              ? '读取中…'
              : 冲突?.有冲突
                ? `${冲突.文件.length} 个文件`
                : 冲突?.操作中
                  ? `当前在${冲突.操作中}`
                  : 冲突错 || ''}
          </span>
        </div>
        {冲突错 ? <div className="x-源控冲突空">{冲突错}</div> : null}
        {冲突?.文件.length ? (
          <div className="x-源控冲突列">
            {冲突.文件.map((项) => (
              <button
                key={项.相对路径}
                type="button"
                className="x-源控冲突行"
                data-选={冲突路径 === 项.相对路径 ? '是' : '否'}
                disabled={冲突详情加载 || Boolean(忙)}
                onClick={() => void 打开冲突(项)}
                title={`${项.状态}；查看 ${项.相对路径} 的三方合并`}
              >
                <span className="x-源控码" data-态="冲突">U</span>
                <span className="x-源控冲突名">{项.相对路径}</span>
                <span className="x-源控冲突元">{我方短名} {项.我方版本} · {对方短名} {项.对方版本}</span>
              </button>
            ))}
          </div>
        ) : null}
        {冲突?.操作中 ? (
          <div className="x-源控操作">
            <span>{冲突.说明}</span>
            <span className="x-源控操作钮">
              <button
                type="button"
                className="x-源控主钮"
                disabled={Boolean(忙) || 有未解决冲突}
                title={有未解决冲突 ? '还有未解决冲突，先逐项处理' : `继续当前${操作名称}`}
                onClick={() => void 继续合并()}
              >
                {忙 === '继续合并' ? '继续中…' : `继续${操作名称}`}
              </button>
              <button
                type="button"
                className="x-源控文字钮"
                data-确认={确认取消合并 ? '是' : '否'}
                disabled={Boolean(忙)}
                onClick={() => void 取消合并()}
              >
                {忙 === '取消合并' ? '取消中…' : 确认取消合并 ? `确认取消${操作名称}` : `取消${操作名称}`}
              </button>
            </span>
            {确认取消合并 ? <span className="x-源控操作警">再次点击会丢弃本次{操作名称}状态，恢复到操作前。</span> : null}
          </div>
        ) : null}
        {冲突路径 ? 渲染冲突详情() : null}
      </section>
    )
  }

  function 渲染组(组名: 组, 列表: 编码Git变更[]) {
    if (!列表.length) return null
    const 全选 = 列表.every((项) => 选中[组键(组名, 项.相对路径)])
    const 选中数 = 组选中路径(组名, 列表).length
    return (
      <section className="x-源控组" aria-label={组标题[组名]}>
        <div className="x-源控组头">
          <label className="x-源控组选">
            <input
              type="checkbox"
              checked={全选}
              onChange={() => 组全选(组名, 列表)}
              aria-label={`${全选 ? '取消全选' : '全选'}${组标题[组名]}`}
            />
            <span>{组标题[组名]}</span>
            <b>{列表.length}</b>
          </label>
          <button
            type="button"
            className="x-源控文字钮"
            disabled={Boolean(忙) || !选中数}
            onClick={() => void 执行暂存(组名, 组选中路径(组名, 列表))}
          >
            {组名 === '暂存' ? '取消暂存所选' : '暂存所选'}
          </button>
        </div>
        <div className="x-源控列表">
          {列表.map((项) => {
            const 键 = 组键(组名, 项.相对路径)
            return (
              <div className="x-源控行" key={键}>
                <input
                  type="checkbox"
                  checked={Boolean(选中[键])}
                  onChange={() => 切换选中(组名, 项)}
                  aria-label={`选择 ${项.相对路径}`}
                />
                <span className="x-源控码" data-态={状态类型(项)} title={项.状态}>{短码(项)}</span>
                <button
                  type="button"
                  className="x-源控路径"
                  title={`${项.相对路径}${项.原路径 ? ` ← ${项.原路径}` : ''}；点击查看差异`}
                  onClick={() => void 打开差异(项)}
                >
                  {项.相对路径}
                </button>
                <span className="x-源控状态" title={项.状态}>{项.状态}</span>
                {on打开文件 && 可打开文件(项) ? (
                  <button
                    type="button"
                    className="x-源控行钮"
                    title="在编辑器中打开"
                    aria-label={`在编辑器中打开 ${项.相对路径}`}
                    onClick={() => on打开文件(项.相对路径, 状态?.根目录)}
                  >
                    <编辑图 />
                  </button>
                ) : null}
              </div>
            )
          })}
        </div>
      </section>
    )
  }

  function 渲染分支板() {
    if (!分支板 || !状态) return null
    return (
      <section className="x-源控分支板" aria-label="切换 Git 分支">
        <div className="x-源控分支板头">
          <span>切换分支</span>
          <button type="button" className="x-源控文字钮" onClick={() => { 设分支板(false); 设待切分支('') }}>收起</button>
        </div>
        {待切分支 ? (
          <div className="x-源控分支警">
            <span>当前有 {状态.变更.length} 个未提交更改；切换后如果与目标分支冲突，Git 会拒绝。</span>
            <span className="x-源控分支警钮">
              <button type="button" className="x-源控主钮" disabled={Boolean(忙)} onClick={() => void 执行切换分支(待切分支)}>
                {忙 === '切换分支' ? '切换中…' : `切换到 ${待切分支}`}
              </button>
              <button type="button" className="x-源控文字钮" onClick={() => 设待切分支('')}>取消</button>
            </span>
          </div>
        ) : null}
        {分支加载 ? (
          <div className="x-源控分支空">正在读取分支…</div>
        ) : 分支错 ? (
          <div className="x-源控分支空">{分支错}</div>
        ) : 分支们?.列表.length ? (
          <div className="x-源控分支列">
            {分支们.列表.map((项) => (
              <button
                key={项.名称}
                type="button"
                className="x-源控分支行"
                data-当前={项.当前 ? '是' : '否'}
                disabled={Boolean(忙) || 分支加载}
                onClick={() => 选择分支(项.名称)}
                title={`${项.名称}${项.上游 ? ` · ${项.上游}` : ' · 本地分支'}`}
              >
                <span className="x-源控分支勾" aria-hidden="true">{项.当前 ? '✓' : ''}</span>
                <span className="x-源控分支名">{项.名称}</span>
                <span className="x-源控分支元">
                  {项.当前 ? '当前' : 项.上游 ? `${项.领先 ? `↑${项.领先}` : ''}${项.落后 ? ` ↓${项.落后}` : ''}` : '本地'}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="x-源控分支空">没有可切换的本地分支</div>
        )}
      </section>
    )
  }

  function 渲染历史() {
    if (详情加载) {
      return <div className="x-源控空">正在读取提交详情…</div>
    }
    if (提交详情) {
      return (
        <section className="x-源控详情" aria-label={`提交 ${提交详情.短哈希}`}>
          <div className="x-源控详情头">
            <button type="button" className="x-源控文字钮" onClick={关闭提交详情}>← 返回历史</button>
            <span className="x-源控详情码">{提交详情.短哈希}</span>
          </div>
          <div className="x-源控详情题">{提交详情.标题 || '无标题提交'}</div>
          <div className="x-源控详情元">{提交详情.作者} · {提交日期(提交详情.时间)}</div>
          <div className="x-源控详情文件">
            {提交详情.文件.length
              ? `${提交详情.文件.length} 个文件 · ${提交详情.文件.slice(0, 4).map((项) => `${项.路径} +${项.增加}/-${项.删除}`).join('，')}${提交详情.文件.length > 4 ? '…' : ''}`
              : '没有文件变更'}
          </div>
          {详情错 ? (
            <div className="x-源控空">{详情错}</div>
          ) : (
            <>
              <pre className="x-源控差异文 x-源控提交文">{差异行(提交详情.差异)}</pre>
              {提交详情.是否截断 ? <div className="x-源控差异截">差异已截断，完整内容请在编码页查看</div> : null}
            </>
          )}
        </section>
      )
    }
    if (历史加载) return <div className="x-源控空">正在读取提交历史…</div>
    if (历史错) return <div className="x-源控空">{历史错}</div>
    if (!历史?.提交.length) return <div className="x-源控空">还没有提交记录</div>
    return (
      <section className="x-源控历史" aria-label="提交历史">
        <div className="x-源控历史头">
          <span>最近提交</span>
          <span>{历史.分支} · {历史.提交.length} 条</span>
        </div>
        <div className="x-源控历史列">
          {历史.提交.map((项) => (
            <button
              key={项.哈希}
              type="button"
              className="x-源控历史行"
              onClick={() => void 打开提交详情(项)}
              disabled={详情加载 || Boolean(忙)}
              title={`${项.短哈希} ${项.标题}`}
            >
              <span className="x-源控历史码">{项.短哈希}</span>
              <span className="x-源控历史题">{项.标题 || '无标题提交'}</span>
              <span className="x-源控历史元">{项.作者} · {提交日期(项.时间)}</span>
            </button>
          ))}
        </div>
      </section>
    )
  }

  return (
    <div className="x-源控">
      <header className="x-源控头">
        <div className="x-源控题">
          <span className="x-源控题图"><分支图 /></span>
          <span>
            <strong>源代码管理</strong>
            <small>编码工作区</small>
          </span>
        </div>
        <div className="x-源控头钮">
          <button type="button" className="x-源控钮" disabled={载入 || Boolean(忙)} onClick={() => void 刷新()}>
            {载入 ? '读取中…' : '刷新'}
          </button>
          <button type="button" className="x-源控钮" onClick={on打开编码}>打开编码</button>
        </div>
      </header>

      {状态 ? (
        <div className="x-源控元">
          <button
            type="button"
            className="x-源控支 x-源控支钮"
            title={`当前分支：${状态.分支}；点击切换`}
            aria-expanded={分支板}
            onClick={() => { 设分支板((旧) => !旧); 设待切分支('') }}
          >
            <分支图 />
            <b>{状态.分支}</b>
            <下箭头 />
          </button>
          <span className="x-源控同步" title={状态.上游 ? `上游：${状态.上游}` : '没有设置上游分支'}>
            {状态.上游
              ? (状态.领先 || 状态.落后 ? `↑${状态.领先} ↓${状态.落后}` : '已同步')
              : '未设置上游'}
          </span>
          <span className="x-源控根" title={状态.根目录}>{状态.根目录}</span>
        </div>
      ) : null}

      {渲染分支板()}

      {状态 ? (
        <div className="x-源控页签" role="tablist" aria-label="源代码视图">
          <button
            type="button"
            role="tab"
            aria-selected={页签 === '更改'}
            data-选={页签 === '更改' ? '是' : '否'}
            className="x-源控页签钮"
            onClick={() => 切换页签('更改')}
          >
            更改
            <b>{状态.变更.length}</b>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={页签 === '历史'}
            data-选={页签 === '历史' ? '是' : '否'}
            className="x-源控页签钮"
            onClick={() => 切换页签('历史')}
          >
            历史
          </button>
        </div>
      ) : null}

      {页签 === '更改' && 差异路径 ? (
        <section className="x-源控差异" aria-label={`${差异路径} 的 Git 差异`}>
          <div className="x-源控差异头">
            <strong title={差异路径}>{差异路径}</strong>
            <button type="button" className="x-源控文字钮" onClick={关闭差异}>关闭</button>
          </div>
          {差异载入 ? (
            <div className="x-源控差异空">正在读取差异…</div>
          ) : 差异错误 ? (
            <div className="x-源控差异空">{差异错误}</div>
          ) : 差异 ? (
            <>
              <pre className="x-源控差异文">{差异行(差异.内容)}</pre>
              {差异.是否截断 ? <div className="x-源控差异截">差异已截断，完整内容请在编码页查看</div> : null}
            </>
          ) : (
            <div className="x-源控差异空">选择文件后显示差异</div>
          )}
        </section>
      ) : null}

      <div className="x-源控体">
        {载入 ? (
          <div className="x-源控空">正在读取 Git 状态…</div>
        ) : 错误 ? (
          <div className="x-源控空">
            <strong>{错误}</strong>
            <p>源代码管理跟随「编码」工作区；请先把编码工作区选到 Git 仓库根目录。</p>
            <button type="button" className="x-源控主钮" onClick={on打开编码}>去编码选择文件夹</button>
          </div>
        ) : 状态 ? (
          页签 === '历史' ? 渲染历史() : (
            <>
              {渲染冲突()}
              {已暂存.length ? 渲染组('暂存', 已暂存) : null}
              {未暂存.length ? 渲染组('未暂存', 未暂存) : (
                <div className="x-源控空 x-源控干净">
                  <strong>{有未解决冲突 ? '冲突文件待处理' : 已暂存.length ? '暂存区外没有更改' : '工作区干净'}</strong>
                  <p>
                    {有未解决冲突
                      ? '冲突文件已在上方单独列出；逐项解决后，它们会回到普通更改列表。'
                      : 已暂存.length
                        ? '变更已经暂存，等待提交；没有未暂存的工作区更改。'
                        : '没有未提交的变更，当前分支可以继续工作。'}
                  </p>
                </div>
              )}
            </>
          )
        ) : (
          <div className="x-源控空">还没有读取到 Git 状态。</div>
        )}
      </div>

      {状态 && 页签 === '更改' ? (
        <footer className="x-源控提交">
          <label htmlFor="x-源控提交说明">提交说明</label>
          <textarea
            id="x-源控提交说明"
            className="x-源控输入"
            value={提交说明}
            maxLength={4000}
            rows={2}
            placeholder={已暂存.length ? '一句话说明这次改了什么' : '先暂存文件，再写提交说明'}
            onChange={(事件) => {
              设提交说明(事件.target.value)
              设确认提交(false)
            }}
          />
          <div className="x-源控提交行">
            <span className="x-源控提交数">{已暂存.length} 个已暂存</span>
            <button
              type="button"
              className="x-源控主钮"
              data-确认={确认提交 ? '是' : '否'}
              disabled={!可提交}
              onClick={() => {
                if (确认提交) void 提交()
                else 设确认提交(true)
              }}
            >
              {忙 === '提交' ? '提交中…' : 确认提交 ? '确认提交' : '提交'}
            </button>
          </div>
          {有未解决冲突 ? (
            <p className="x-源控提交警">还有未解决冲突，先在「Git 冲突」区域逐项处理。</p>
          ) : 合并中 ? (
            <p className="x-源控提交警">当前有{操作名称}操作未完成，请在上方点「继续{操作名称}」收尾。</p>
          ) : 确认提交 ? (
            <p className="x-源控提交警">提交后只能通过 Git 回滚；确认暂存内容和说明无误。</p>
          ) : (
            <p className="x-源控提交提">{状态.刷新时间 ? `状态读取于 ${提交时间(状态.刷新时间)}` : ' '}</p>
          )}
        </footer>
      ) : null}
    </div>
  )
}
