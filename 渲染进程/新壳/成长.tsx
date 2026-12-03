/**
 * 成长：记忆 / 进化 / 待办
 *
 * 这一页只做“后端已有能力”的可视化，不复制业务逻辑：
 * 数据仍由 记忆仓库、提醒仓库、进化引擎提供，页面只负责展示与触发。
 * 历史任务运行记录统一由任务页承载，不再在这里维护第二份列表。
 */
import { useEffect, useRef, useState } from 'react'
import type { 记忆条目, 提醒条目, 进化记录, 任务运行记录, 任务统计 } from '../../共享/类型'
import { 错误文本 } from './反馈'
import { 确认 } from '../组件/确认框'
import { 反馈提示 } from '../组件/提示框'
import type { 智能体调用树节点 } from '../../共享/智能体'
import { 加载失败, 载入占位 } from './状态块'

type 页签 = '记忆' | '进化' | '待办'

function 取时间(时间戳: number): string {
  if (!时间戳) return ''
  const 日期 = new Date(时间戳)
  return `${日期.getMonth() + 1}-${日期.getDate()} ${String(日期.getHours()).padStart(2, '0')}:${String(
    日期.getMinutes()
  ).padStart(2, '0')}`
}

function 多久前(时间戳: number): string {
  if (!时间戳) return '从未'
  const 差 = Date.now() - 时间戳
  if (差 < 60_000) return '刚刚'
  if (差 < 3_600_000) return `${Math.round(差 / 60_000)} 分钟前`
  if (差 < 86_400_000) return `${Math.round(差 / 3_600_000)} 小时前`
  return `${Math.round(差 / 86_400_000)} 天前`
}

function 本地输入值(时间: number): string {
  const 日期 = new Date(时间)
  const 两位 = (值: number) => String(值).padStart(2, '0')
  return `${日期.getFullYear()}-${两位(日期.getMonth() + 1)}-${两位(日期.getDate())}T${两位(日期.getHours())}:${两位(
    日期.getMinutes()
  )}`
}

function 默认到期(): number {
  const 日期 = new Date()
  日期.setDate(日期.getDate() + 1)
  日期.setHours(9, 0, 0, 0)
  return 日期.getTime()
}

function 到期文案(时间: number): string {
  if (!时间) return '未设置'
  const 差 = 时间 - Date.now()
  if (差 < 0) return `已逾期 · ${取时间(时间)}`
  if (差 < 3_600_000) return `不到 1 小时 · ${取时间(时间)}`
  if (差 < 86_400_000) return `今天 · ${取时间(时间)}`
  return `${Math.ceil(差 / 86_400_000)} 天后 · ${取时间(时间)}`
}

function 状态文案(状态: string): string {
  if (状态 === '成功' || 状态 === '已完成') return '成功'
  if (状态 === '运行中') return '运行中'
  if (状态 === '失败') return '失败'
  if (状态 === '已停止') return '已停止'
  return 状态 || '未知'
}

/* ============================== 记忆 ============================== */

function 记忆页(属性: { on变更: () => void }) {
  const [列表, 设列表] = useState<记忆条目[]>([])
  const [搜索词, 设搜索词] = useState('')
  const [内容, 设内容] = useState('')
  const [分类, 设分类] = useState('事实')
  const [标签, 设标签] = useState('')
  // 反馈统一走全局提示条
  const 设提示 = (文本: string) => 反馈提示(文本)
  const [忙, 设忙] = useState(false)
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const 请求序号 = useRef(0)

  const 刷新 = async (词 = 搜索词, 显示载入 = false) => {
    const 序 = 请求序号.current + 1
    请求序号.current = 序
    if (显示载入) 设载入(true)
    设忙(true)
    设载入错误('')
    try {
      const 新列表 = 词.trim() ? await window.小M.记忆.检索(词.trim()) : await window.小M.记忆.列表()
      if (请求序号.current !== 序) return
      设列表(新列表)
      设提示('')
    } catch (错误) {
      if (请求序号.current === 序) 设载入错误(错误文本(错误))
    } finally {
      if (请求序号.current === 序) {
        设忙(false)
        设载入(false)
      }
    }
  }

  useEffect(() => {
    void 刷新('')
  }, [])

  const 新增 = async () => {
    if (!内容.trim() || 忙) return
    设忙(true)
    try {
      const 新 = await window.小M.记忆.新增(内容.trim(), 分类.trim(), 标签.trim())
      设内容('')
      设标签('')
      设提示(`已记住：${新.content.slice(0, 40)}`)
      await 刷新('')
      属性.on变更()
    } catch (错误) {
      设提示(`新增失败：${错误文本(错误)}`)
    } finally {
      设忙(false)
    }
  }

  const 删除 = async (条目: 记忆条目) => {
    if (!(await 确认('删除这条记忆？', { 说明: 条目.content.slice(0, 120), 危险: true, 确认文字: '删除' }))) return
    设忙(true)
    try {
      await window.小M.记忆.删除(条目.id)
      await 刷新()
      属性.on变更()
    } catch (错误) {
      设提示(`删除失败：${错误文本(错误)}`)
    } finally {
      设忙(false)
    }
  }

  return (
    <div className="x-成长页">
      <div className="x-成长工具条">
        <input
          className="x-输入小 x-成长搜索"
          placeholder="检索记忆：关键词、标签、分类…"
          value={搜索词}
          onChange={(事件) => 设搜索词(事件.target.value)}
          onKeyDown={(事件) => {
            if (事件.key === 'Enter') void 刷新()
          }}
        />
        <button type="button" className="x-按钮" disabled={忙} onClick={() => void 刷新()}>
          检索
        </button>
        {搜索词 ? (
          <button
            type="button"
            className="x-按钮"
            onClick={() => {
              设搜索词('')
              void 刷新('')
            }}
          >
            清除
          </button>
        ) : null}
        <span className="x-小字">{载入 ? '正在读取记忆…' : `${列表.length} 条长期记忆`}</span>
      </div>

      <div className="x-成长卡 x-成长表单">
        <textarea
          className="x-成长文本域"
          placeholder="写下需要长期记住的事实、偏好或约定…"
          value={内容}
          rows={3}
          onChange={(事件) => 设内容(事件.target.value)}
        />
        <div className="x-成长表单行">
          <input className="x-输入小" value={分类} onChange={(事件) => 设分类(事件.target.value)} placeholder="分类，如 事实" />
          <input className="x-输入小" value={标签} onChange={(事件) => 设标签(事件.target.value)} placeholder="标签，逗号分隔" />
          <button type="button" className="x-按钮" data-主="是" disabled={忙 || !内容.trim()} onClick={() => void 新增()}>
            记住
          </button>
        </div>
      </div>

      {载入 && !载入错误 ? <载入占位 标题="正在读取记忆…" 说明="长期事实、偏好与约定会在这里汇总。" 紧凑 /> : null}
      {!载入 && 载入错误 ? (
        <加载失败
          标题="记忆读取失败"
          详情={载入错误}
          重试={() => void 刷新(搜索词, true)}
          重试中={忙}
          紧凑
        />
      ) : null}

      <div className="x-成长列">
        {!载入 && !载入错误 && 列表.length === 0 ? <div className="x-成长空">还没有记忆。可以从对话里自动提取，也可以在这里手动新增。</div> : null}
        {列表.map((条目) => (
          <div key={条目.id} className="x-成长卡">
            <div className="x-成长卡头">
              <span className="x-徽标" data-态="具">
                {条目.category || '未分类'}
              </span>
              <span className="x-成长题">{条目.content}</span>
              <span className="x-小字 x-成长右">
                重要度 {条目.importance} · 使用 {条目.useCount} 次
              </span>
            </div>
            <div className="x-成长脚">
              <span className="x-小字">{条目.tags ? `标签：${条目.tags}` : '无标签'}</span>
              <span className="x-小字">更新 {多久前(条目.updatedAt)}</span>
              <button type="button" className="x-按钮 x-小钮" data-危="是" disabled={忙} onClick={() => void 删除(条目)}>
                删除
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ============================== 进化 ============================== */

function 进化页() {
  const [记录们, 设记录们] = useState<进化记录[]>([])
  const [心跳, 设心跳] = useState<{ 最后心跳: number; 次数: number; 失败案例: number; 进化版本: number } | null>(null)
  const [后台, 设后台] = useState<{ 支持: boolean; 已安装: boolean; 任务名: string; 说明: string } | null>(null)
  // 反馈统一走全局提示条
  const 设提示 = (文本: string) => 反馈提示(文本)
  const [进度, 设进度] = useState('')
  const [展开, 设展开] = useState(0)
  const [忙, 设忙] = useState('')
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const 请求序号 = useRef(0)

  const 刷新 = async (显示载入 = false) => {
    const 序 = 请求序号.current + 1
    请求序号.current = 序
    if (显示载入) 设载入(true)
    设载入错误('')
    try {
      const [日志, 心跳状态, 后台状态] = await Promise.all([
        window.小M.进化.列表(),
        window.小M.进化.心跳状态(),
        window.小M.进化.后台心跳状态()
      ])
      if (请求序号.current !== 序) return
      设记录们(日志)
      设心跳(心跳状态)
      设后台(后台状态)
    } catch (错误) {
      if (请求序号.current === 序) 设载入错误(错误文本(错误))
    } finally {
      if (请求序号.current === 序) 设载入(false)
    }
  }

  useEffect(() => {
    void 刷新()
    const 停 = window.小M.事件.进化((事件) => {
      设进度(`${事件.message}${事件.进度 !== undefined ? ` · ${事件.进度}%` : ''}`)
      if (事件.type === '完成' || 事件.type === '失败' || 事件.type === '更新已应用') void 刷新()
    })
    return 停
  }, [])

  const 动作 = async (名称: string, 执行: () => Promise<{ ok: boolean; message: string }>) => {
    if (忙) return
    设忙(名称)
    设提示('')
    try {
      const 结果 = await 执行()
      设提示(结果.message)
      await 刷新()
    } catch (错误) {
      设提示(`${名称}失败：${错误文本(错误)}`)
    } finally {
      设忙('')
    }
  }

  const 打开日志目录 = async () => {
    try {
      await window.小M.进化.打开日志目录()
      设提示('已打开日志目录')
    } catch (错误) {
      设提示(`打开日志目录失败：${错误文本(错误)}`)
    }
  }

  const 日志们 = 记录们.slice(0, 30)

  return (
    <div className="x-成长页">
      <div className="x-成长工具条">
        <button type="button" className="x-按钮" data-主="是" disabled={Boolean(忙)} onClick={() => void 动作('复盘', window.小M.进化.立即复盘)}>
          {忙 === '复盘' ? '复盘中…' : '立即复盘'}
        </button>
        <button type="button" className="x-按钮" disabled={Boolean(忙)} onClick={() => void 动作('心跳', window.小M.进化.立即心跳)}>
          {忙 === '心跳' ? '运行中…' : '运行心跳'}
        </button>
        {后台?.支持 ? (
          <button
            type="button"
            className="x-按钮"
            disabled={Boolean(忙)}
            onClick={() =>
              void 动作(后台.已安装 ? '卸载后台心跳' : '安装后台心跳', 后台.已安装 ? window.小M.进化.卸载后台心跳 : window.小M.进化.安装后台心跳)
            }
          >
            {后台.已安装 ? '卸载后台心跳' : '安装后台心跳'}
          </button>
        ) : null}
        <button type="button" className="x-按钮" disabled={Boolean(忙)} onClick={() => void 打开日志目录()}>
          打开日志目录
        </button>
        <span className="x-小字">{心跳 ? `进化版本 v${心跳.进化版本}` : 载入错误 ? '读取失败' : 载入 ? '读取中' : '暂无心跳数据'}</span>
      </div>

      {进度 ? <div className="x-成长提示" role="status">{进度}</div> : null}

      {载入 && !载入错误 ? <载入占位 标题="正在读取进化状态…" 说明="复盘记录、心跳与运行状态会一起回来。" 紧凑 /> : null}
      {!载入 && 载入错误 ? (
        <加载失败
          标题="进化状态读取失败"
          详情={载入错误}
          重试={() => void 刷新(true)}
          重试中={载入}
          紧凑
        />
      ) : null}

      {!载入 && !载入错误 ? (
        <>
          <div className="x-成长统计">
        <div className="x-成长统计卡">
          <span className="x-成长统计数">{心跳?.次数 ?? 0}</span>
          <span className="x-小字">心跳次数</span>
        </div>
        <div className="x-成长统计卡">
          <span className="x-成长统计数">{心跳?.失败案例 ?? 0}</span>
          <span className="x-小字">待复盘失败</span>
        </div>
        <div className="x-成长统计卡">
          <span className="x-成长统计数">{心跳?.最后心跳 ? 多久前(心跳.最后心跳) : '从未'}</span>
          <span className="x-小字">最近心跳</span>
        </div>
        <div className="x-成长统计卡">
          <span className="x-成长统计数">{后台?.已安装 ? '已装' : '未装'}</span>
          <span className="x-小字">后台心跳</span>
        </div>
      </div>

      {后台?.说明 ? <div className="x-小字 x-成长说明">{后台.说明}</div> : null}

      <div className="x-成长列">
        {日志们.length === 0 ? <div className="x-成长空">还没有复盘记录。点「立即复盘」让神识读近期对话、失败任务和技能反馈。</div> : null}
        {日志们.map((记录) => {
          const 开 = 展开 === 记录.id
          return (
            <div key={记录.id} className="x-成长卡">
              <div className="x-成长卡头">
                <span className="x-徽标" data-态={记录.applied ? '好' : '待'}>
                  {记录.applied ? '已应用' : '未应用'}
                </span>
                <span className="x-成长题">{记录.title}</span>
                <span className="x-小字 x-成长右">{取时间(记录.createdAt)}</span>
              </div>
              {开 ? <pre className="x-成长日志">{记录.content}</pre> : null}
              <div className="x-成长脚">
                <span className="x-小字">{记录.type}</span>
                <button type="button" className="x-按钮 x-小钮" onClick={() => 设展开(开 ? 0 : 记录.id)}>
                  {开 ? '收起' : '查看全文'}
                </button>
              </div>
            </div>
          )
        })}
      </div>
        </>
      ) : null}
    </div>
  )
}

/* ============================== 待办 ============================== */

function 待办页(属性: { on变更: () => void }) {
  const [列表, 设列表] = useState<提醒条目[]>([])
  const [标题, 设标题] = useState('')
  const [备注, 设备注] = useState('')
  const [到期, 设到期] = useState(默认到期())
  // 反馈统一走全局提示条
  const 设提示 = (文本: string) => 反馈提示(文本)
  const [忙, 设忙] = useState(false)
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const 请求序号 = useRef(0)

  const 刷新 = async (显示载入 = false) => {
    const 序 = 请求序号.current + 1
    请求序号.current = 序
    if (显示载入) 设载入(true)
    设载入错误('')
    try {
      const 新列表 = await window.小M.提醒.列表()
      if (请求序号.current !== 序) return
      设列表(新列表)
      设提示('')
    } catch (错误) {
      if (请求序号.current === 序) 设载入错误(错误文本(错误))
    } finally {
      if (请求序号.current === 序) 设载入(false)
    }
  }

  useEffect(() => {
    void 刷新()
    const 停 = window.小M.事件.提醒(() => {
      设提示('有一条待办到期了')
      void 刷新()
    })
    return 停
  }, [])

  const 新增 = async () => {
    if (!标题.trim() || 忙) return
    设忙(true)
    try {
      await window.小M.提醒.新增(标题.trim(), 备注.trim(), 到期)
      设标题('')
      设备注('')
      设提示('待办已添加')
      await 刷新()
      属性.on变更()
    } catch (错误) {
      设提示(`添加失败：${错误文本(错误)}`)
    } finally {
      设忙(false)
    }
  }

  const 完成 = async (条目: 提醒条目) => {
    设忙(true)
    try {
      await window.小M.提醒.完成(条目.id)
      await 刷新()
      属性.on变更()
    } catch (错误) {
      设提示(`完成失败：${错误文本(错误)}`)
    } finally {
      设忙(false)
    }
  }

  const 删除 = async (条目: 提醒条目) => {
    if (!(await 确认(`删除待办「${条目.title}」？`, { 危险: true, 确认文字: '删除' }))) return
    设忙(true)
    try {
      await window.小M.提醒.删除(条目.id)
      await 刷新()
      属性.on变更()
    } catch (错误) {
      设提示(`删除失败：${错误文本(错误)}`)
    } finally {
      设忙(false)
    }
  }

  const 未完成 = 列表.filter((项) => !项.done).length

  return (
    <div className="x-成长页">
      <div className="x-成长工具条">
        <span className="x-小字">
          {载入 ? '正在读取待办…' : 载入错误 ? '待办读取失败' : `${未完成} 条未完成 · ${列表.length} 条总计`}
        </span>
      </div>

      <div className="x-成长卡 x-成长表单">
        <div className="x-成长表单行">
          <input className="x-输入小" placeholder="待办标题" value={标题} onChange={(事件) => 设标题(事件.target.value)} />
          <input
            className="x-输入小 x-成长日期"
            type="datetime-local"
            aria-label="待办到期时间"
            value={本地输入值(到期)}
            onChange={(事件) => {
              const 值 = new Date(事件.target.value).getTime()
              if (Number.isFinite(值)) 设到期(值)
            }}
          />
          <button type="button" className="x-按钮" data-主="是" disabled={忙 || !标题.trim()} onClick={() => void 新增()}>
            添加
          </button>
        </div>
        <input className="x-输入小" placeholder="备注（可选）" value={备注} onChange={(事件) => 设备注(事件.target.value)} />
      </div>

      {载入 && !载入错误 ? <载入占位 标题="正在读取待办…" 说明="复盘生成的待办和手动添加的提醒会一起回来。" 紧凑 /> : null}
      {!载入 && 载入错误 ? (
        <加载失败
          标题="待办读取失败"
          详情={载入错误}
          重试={() => void 刷新(true)}
          重试中={载入}
          紧凑
        />
      ) : null}

      <div className="x-成长列">
        {!载入 && !载入错误 && 列表.length === 0 ? <div className="x-成长空">还没有待办。复盘生成的待办会自动出现在这里。</div> : null}
        {列表.map((条目) => (
          <div key={条目.id} className="x-成长卡" data-完成={条目.done ? '是' : '否'}>
            <div className="x-成长卡头">
              <span className="x-徽标" data-态={条目.done ? '好' : 到期文案(条目.dueAt).startsWith('已逾期') ? '拒' : '具'}>
                {条目.done ? '已完成' : 到期文案(条目.dueAt)}
              </span>
              <span className="x-成长题" data-划线={条目.done ? '是' : '否'}>
                {条目.title}
              </span>
              <span className="x-小字 x-成长右">{取时间(条目.createdAt)}</span>
            </div>
            {条目.note ? <div className="x-小字">{条目.note}</div> : null}
            <div className="x-成长脚">
              <span className="x-小字">{条目.notified ? '已提醒' : 条目.done ? '已收口' : '未提醒'}</span>
              {!条目.done ? (
                <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={忙} onClick={() => void 完成(条目)}>
                  完成
                </button>
              ) : null}
              <button type="button" className="x-按钮 x-小钮" data-危="是" disabled={忙} onClick={() => void 删除(条目)}>
                删除
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ============================== 任务 ============================== */

export function 任务运行页(属性: { on变更?: () => void; 刷新键?: number }) {
  const [任务们, 设任务们] = useState<任务运行记录[]>([])
  const [统计, 设统计] = useState<任务统计 | null>(null)
  const [详情, 设详情] = useState<任务运行记录 | null>(null)
  // 反馈统一走全局提示条
  const 设提示 = (文本: string) => 反馈提示(文本)
  const [忙, 设忙] = useState('')
  const [筛选, 设筛选] = useState<'全部' | '成功' | '失败' | '运行中'>('全部')
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const [刷新中, 设刷新中] = useState(false)
  const [树, 设树] = useState<Record<string, 智能体调用树节点 | '载入' | '错误'>>({})
  const 刷新锁 = useRef(false)

  const 刷新 = async (通知 = true, 显示载入 = false) => {
    if (刷新锁.current) return
    刷新锁.current = true
    设刷新中(true)
    if (显示载入) 设载入(true)
    设载入错误('')
    try {
      const [列表, 统计值] = await Promise.all([window.小M.任务.列表(50), window.小M.任务.统计()])
      设任务们(列表)
      设统计(统计值)
      if (通知) 属性.on变更?.()
    } catch (错误) {
      设载入错误(错误文本(错误))
    } finally {
      刷新锁.current = false
      设刷新中(false)
      设载入(false)
    }
  }

  useEffect(() => {
    void 刷新(false, true)
  }, [属性.刷新键])

  const 打开详情 = async (任务: 任务运行记录) => {
    if (详情?.id === 任务.id) {
      设详情(null)
      return
    }
    设忙(任务.id)
    设详情(null)
    try {
      设详情(await window.小M.任务.详情(任务.id))
    } catch (错误) {
      设提示(`读取任务详情失败：${错误文本(错误)}`)
    } finally {
      设忙('')
    }
  }

  const 打开产物 = async (路径: string) => {
    try {
      await window.小M.系统.打开路径(路径)
    } catch (错误) {
      设提示(`打开产物失败：${错误文本(错误)}`)
    }
  }

  const 动作 = async (名称: string, 执行: () => Promise<{ ok: boolean; message: string }>) => {
    if (忙) return
    设忙(名称)
    设提示('')
    try {
      const 结果 = await 执行()
      设提示(结果.message)
      await 刷新()
    } catch (错误) {
      设提示(`${名称}失败：${错误文本(错误)}`)
    } finally {
      设忙('')
    }
  }

  const 显示 = 筛选 === '全部' ? 任务们 : 任务们.filter((项) => 状态文案(项.status) === 筛选)

  const 切换调用树 = async (任务: 任务运行记录) => {
    const 现有 = 树[任务.id]
    if (现有 && 现有 !== '错误') {
      设树((旧) => {
        const 新 = { ...旧 }
        delete 新[任务.id]
        return 新
      })
      return
    }
    设树((旧) => ({ ...旧, [任务.id]: '载入' }))
    try {
      const 根 = await window.小M.任务.调用树(任务.id)
      设树((旧) => ({ ...旧, [任务.id]: 根 }))
    } catch (错误) {
      设树((旧) => ({ ...旧, [任务.id]: '错误' }))
      设提示(`读取调用树失败：${错误文本(错误)}`)
    }
  }

  const 删除任务 = async (任务: 任务运行记录) => {
    if (忙) return
    const 确定 = await 确认(`删除任务记录「${取任务标题(任务)}」？`, {
      说明: '只删除本机运行记录、步骤与调用树，不影响会话和已产出的文件。',
      危险: true,
      确认文字: '删除'
    })
    if (!确定) return
    设忙('删除')
    try {
      await window.小M.任务.删除(任务.id)
      if (详情?.id === 任务.id) 设详情(null)
      设提示('任务记录已删除')
      await 刷新()
      属性.on变更?.()
    } catch (错误) {
      设提示(`删除任务失败：${错误文本(错误)}`)
    } finally {
      设忙('')
    }
  }

  return (
    <div className="x-成长页">
      <div className="x-成长工具条">
        {(['全部', '成功', '失败', '运行中'] as const).map((项) => (
          <button
            key={项}
            type="button"
            className="x-按钮 x-小钮"
            data-选={筛选 === 项 ? '是' : '否'}
            onClick={() => 设筛选(项)}
          >
            {项}
          </button>
        ))}
        <span className="x-小字">{刷新中 ? '正在刷新…' : 载入 ? '正在读取…' : `最近 ${任务们.length} 条`}</span>
      </div>


      {载入 && !载入错误 && !统计 ? <载入占位 标题="正在读取任务记录…" 说明="运行结果、步骤与统计会一起回来。" 紧凑 /> : null}
      {!载入 && 载入错误 ? (
        <加载失败
          标题="任务记录读取失败"
          详情={载入错误}
          重试={() => void 刷新(false, true)}
          重试中={刷新中}
          紧凑
        />
      ) : null}

      {统计 ? (
        <div className="x-成长统计">
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{统计.total}</span>
            <span className="x-小字">总任务</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{统计.success}</span>
            <span className="x-小字">成功</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{统计.failed}</span>
            <span className="x-小字">失败</span>
          </div>
          <div className="x-成长统计卡">
            <span className="x-成长统计数">{统计.successRate}%</span>
            <span className="x-小字">成功率</span>
          </div>
        </div>
      ) : null}

      <div className="x-成长列">
        {!载入 && !载入错误 && 显示.length === 0 ? <div className="x-成长空">这个筛选下没有任务。对话里触发工具调用后，任务会记录在这里。</div> : null}
        {显示.map((任务) => {
          const 开 = 详情?.id === 任务.id
          return (
            <div key={任务.id} className="x-成长卡" data-任务id={任务.id}>
              <div className="x-成长卡头">
                <span className="x-徽标" data-态={状态文案(任务.status)}>
                  {状态文案(任务.status)}
                </span>
                <span className="x-成长题">{任务.goal || 取任务标题(任务)}</span>
                <span className="x-小字 x-成长右">{取时间(任务.startedAt)}</span>
              </div>
              <div className="x-成长脚">
                <span className="x-小字">
                  {任务.stepsCount} 步 · 失败 {任务.failedSteps} · 产物 {任务.artifactsCount}
                  {任务.endedAt ? ` · 耗时 ${Math.max(1, Math.round((任务.endedAt - 任务.startedAt) / 1000))} 秒` : ''}
                </span>
                <button type="button" className="x-按钮 x-小钮" aria-expanded={开} disabled={忙 === 任务.id} onClick={() => void 打开详情(任务)}>
                  {开 ? '收起' : 忙 === 任务.id ? '读取中…' : '详情'}
                </button>
              </div>
              {开 ? (
                <div className="x-成长详情">
                  {任务.summary ? <div className="x-成长说明">{任务.summary}</div> : null}
                  {任务.plan?.length ? (
                    <div className="x-成长计划">
                      {任务.plan.map((步骤, 序号) => (
                        <div key={`${任务.id}_${序号}`} className="x-成长计划行" data-态={步骤.状态}>
                          <span className="x-步骤点" />
                          <span className="x-成长计划文">
                            {步骤.步骤}
                            {步骤.验收 ? <span className="x-小字">验收：{步骤.验收}</span> : null}
                          </span>
                          <span className="x-小字">{步骤.状态}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {任务.steps?.length ? (
                    <div className="x-成长步骤">
                      {任务.steps.slice(-8).map((步骤) => (
                        <div key={步骤.id} className="x-成长步骤行" data-态={步骤.status}>
                          <span>{步骤.seq}. {步骤.title || 步骤.tool}</span>
                          <span className="x-小字">{步骤.status}{步骤.error ? ` · ${步骤.error.slice(0, 80)}` : ''}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div className="x-成长分区">
                    <div className="x-成长分区题">产物 · {任务.artifacts?.length || 0}</div>
                    {任务.artifacts?.length ? (
                      <>
                        {任务.artifacts.map((产物) => (
                          <div key={产物.id} className="x-成长产物行">
                            <span className="x-成长产物名" title={产物.path}>{产物.kind} · {产物.path.split(/[\\/]/).pop() || 产物.path}</span>
                            <span className="x-小字">{产物.size ? `${Math.max(1, Math.round(产物.size / 1024))} KB` : ''}</span>
                            {产物.path ? (
                              <button type="button" className="x-按钮 x-小钮" onClick={() => void 打开产物(产物.path)}>
                                打开
                              </button>
                            ) : null}
                          </div>
                        ))}
                      </>
                    ) : (
                      <div className="x-成长空行">该任务没有产物；工具写出的文件会在这里列出。</div>
                    )}
                  </div>
                  <div className="x-成长分区">
                    <div className="x-成长分区题">权限决策 · {任务.permissions?.length || 0}</div>
                    {任务.permissions?.length ? (
                      <>
                        {任务.permissions.slice(-10).map((决策) => (
                          <div key={决策.id} className="x-成长权限行" data-决={决策.decision}>
                            <span className="x-成长权限动">{决策.action}</span>
                            <span className="x-成长权限标" title={决策.target}>{决策.target}</span>
                            <span className="x-小字">{决策.decision === 'allow' ? '允许' : '拒绝'} · {决策.scope}{决策.sandbox?.是否沙箱 === false ? ' · 未沙箱' : ''}</span>
                          </div>
                        ))}
                      </>
                    ) : (
                      <div className="x-成长空行">该任务没有触发权限门；允许/拒绝会逐条记录在这里。</div>
                    )}
                  </div>
                  <div className="x-成长分区">
                    <div className="x-成长分区题">Agent 事件 · {任务.agentEvents?.length || 0}</div>
                    {任务.agentEvents?.length ? (
                      <>
                        {任务.agentEvents.slice(-12).map((事件) => (
                          <div key={事件.id} className="x-成长事件行">
                            <span className="x-成长事件序">#{事件.seq}</span>
                            <span className="x-成长事件型">{事件.type}</span>
                            <span className="x-小字 x-成长事件文">{JSON.stringify(事件.payload).slice(0, 140)}</span>
                            <span className="x-小字">{取时间(事件.at)}</span>
                          </div>
                        ))}
                      </>
                    ) : (
                      <div className="x-成长空行">该任务没有 Agent 事件记录。</div>
                    )}
                  </div>
                  <div className="x-成长分区">
                    <div className="x-成长分区题">{任务.checkpoint ? `最近检查点 · #${任务.checkpoint.seq} · ${取时间(任务.checkpoint.at)}` : '最近检查点 · 暂无'}</div>
                    {任务.checkpoint ? (
                      <div className="x-成长检查点">{JSON.stringify(任务.checkpoint.state, null, 2).slice(0, 1200)}</div>
                    ) : (
                      <div className="x-成长空行">该任务还没有检查点，续跑和恢复暂不可用。</div>
                    )}
                  </div>
                  <div className="x-成长分区">
                    <div className="x-成长分区题">
                      调用树 · {树[任务.id] && 树[任务.id] !== '载入' && 树[任务.id] !== '错误' ? '已展开' : '未展开'}
                      <button type="button" className="x-按钮 x-小钮" onClick={() => void 切换调用树(任务)}>
                        {树[任务.id] === '载入' ? '读取中…' : 树[任务.id] && 树[任务.id] !== '错误' ? '收起' : '展开'}
                      </button>
                    </div>
                    {树[任务.id] === '载入' ? (
                      <div className="x-成长空行">正在读取调用树…</div>
                    ) : 树[任务.id] === '错误' ? (
                      <div className="x-成长空行">调用树读取失败，可再点一次重试。</div>
                    ) : 树[任务.id] ? (
                      <调用树支 节点={树[任务.id] as 智能体调用树节点} 深度={0} />
                    ) : (
                      <div className="x-成长空行">展开后查看本轮的 run / step / tool 层级与状态。</div>
                    )}
                  </div>
                  <div className="x-成长脚">
                    {任务.status === '失败' ? (
                      <button
                        type="button"
                        className="x-按钮 x-小钮"
                        disabled={Boolean(忙)}
                        onClick={async () => {
                          if (!(await 确认('重新发送该任务所在会话的最后一条消息？', { 确认文字: '重新发送' }))) return
                          void 动作('重试', () => window.小M.任务.重试(任务.id))
                        }}
                      >
                        重试
                      </button>
                    ) : null}
                    {任务.status === '已停止' ? (
                      <button
                        type="button"
                        className="x-按钮 x-小钮"
                        disabled={Boolean(忙)}
                        onClick={() => void 动作('继续', () => window.小M.任务.继续(任务.id))}
                      >
                        继续
                      </button>
                    ) : null}
                    <span className="x-小字">会话：{任务.conversationTitle || 任务.conversationId}</span>
                    <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 删除任务(任务)}>
                      {忙 === '删除' ? '删除中…' : '删除记录'}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** 调用树：run → step → tool，按层级缩进展示状态 */
function 调用树支({ 节点, 深度 }: { 节点: 智能体调用树节点; 深度: number }) {
  return (
    <div>
      <div className="x-成长事件行" style={{ paddingLeft: 深度 * 14 }}>
        <span className="x-成长事件序">{节点.kind}</span>
        <span className="x-成长事件型">{节点.label}</span>
        <span className="x-小字">{节点.status}</span>
      </div>
      {节点.children?.length
        ? 节点.children.map((子) => <调用树支 key={子.id} 节点={子} 深度={深度 + 1} />)
        : null}
    </div>
  )
}

function 取任务标题(任务: 任务运行记录): string {
  return 任务.conversationTitle || 任务.id.slice(0, 12)
}

/* ============================== 外壳 ============================== */

export function 成长面(属性?: { 嵌入?: boolean; 固定页?: 页签 }) {
  const [页, 设页] = useState<页签>('记忆')
  const [记忆数, 设记忆数] = useState(0)
  const [待办数, 设待办数] = useState(0)
  const 当前页 = 属性?.固定页 || 页
  const 嵌入 = Boolean(属性?.嵌入 || 属性?.固定页)

  const 刷新概览 = async () => {
    try {
      const [记忆, 提醒] = await Promise.all([window.小M.记忆.列表(), window.小M.提醒.列表()])
      设记忆数(记忆.length)
      设待办数(提醒.filter((项) => !项.done).length)
    } catch {
      // 概览失败不阻塞页面；各页自己会显示错误
    }
  }

  useEffect(() => {
    void 刷新概览()
  }, [当前页])

  useEffect(() => {
    const 停提醒 = window.小M.事件.提醒(() => void 刷新概览())
    return 停提醒
  }, [])

  return (
    <div className={嵌入 ? 'x-成长 x-嵌入' : 'x-成长'}>
      {嵌入 ? null : (
        <div className="x-页头">
          <div className="x-页头文">
            <h2 className="x-页头标题">成长</h2>
            <p className="x-页头副">
              记忆、进化、待办在一个地方收口：记忆 {记忆数} 条 · 未完成待办 {待办数} 条。任务运行记录请到「任务」页。
            </p>
          </div>
          <div className="x-页头操作">
            {(['记忆', '进化', '待办'] as 页签[]).map((项) => (
              <button
                key={项}
                type="button"
                className="x-成长页签"
                data-选={页 === 项 ? '是' : '否'}
                onClick={() => 设页(项)}
              >
                {项}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="x-成长体 x-滚动">
        {当前页 === '记忆' ? <记忆页 on变更={() => void 刷新概览()} /> : null}
        {当前页 === '进化' ? <进化页 /> : null}
        {当前页 === '待办' ? <待办页 on变更={() => void 刷新概览()} /> : null}
      </div>
    </div>
  )
}
