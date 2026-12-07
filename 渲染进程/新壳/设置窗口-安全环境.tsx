/**
 * 主窗口内的设置抽屉。
 *
 * 不再创建独立 BrowserWindow：设置从主窗口右侧滑入，覆盖主内容但保留底层页面；
 * 左侧三组导航 + 右侧内容区，所有修改即时保存并广播。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import { 卡, 行, 开关钮, 选择框, 分段, 读设置缓存, 写设置缓存, 读设置路径, 逐项默认上下文, 数字设置, 文本设置, 密钥设置, 写路径补丁 } from './设置/零件'
import { 本地工具卡, 自改造卡 } from './设置/服务卡'
import { 错误文本 } from './反馈'
import { 忽略全局键 } from './按键范围'
import { 确认 } from '../组件/确认框'
import { 提示 } from '../组件/提示框'
import { 加载失败, 载入占位 } from './状态块'
import type {
  应用设置,
  工具权限项,
  应用信息,
  数据根信息,
  启动状态,
  自有网关状态,
  语音转写状态,
  快捷键设置,
  快捷键注册项,
  定时概览,
  沙箱可观测,
  本地工具信息,
  本地工具写入,
  自改造状态,
  改造版本,
  权限诊断结果,
  语音合成状态,
  审计统计,
  审计条目,
  审计校验结果,
  版本事件,
} from '../../共享/类型'
import { 模型中枢页 } from './模型中枢页'
import { 对话流设置 } from './对话流页'
import type { MCP连接日志项 } from '../../共享/推理'


import { 页面属性, 设置页 } from './设置窗口-共享'
import { 能力名 } from './设置窗口-数据'
import { 安全门槛启用 } from '../../共享/安全门槛'

function 权限自检卡(属性: { 项们: 工具权限项[]; 设: 应用设置 }) {
  const [工具, 设工具] = useState('')
  const [会话权限, 设会话权限] = useState<'只读' | '标准' | '高权限'>('标准')
  const [结果, 设结果] = useState<权限诊断结果 | null>(null)
  const [错误, 设错误] = useState('')
  const 工具键 = 属性.项们.map((项) => 项.名称).join('|')

  useEffect(() => {
    if (!工具) {
      const 首选 = 属性.项们.find((项) => 项.名称 === 'write_file') || 属性.项们[0]
      if (首选) 设工具(首选.名称)
      return
    }
    let 活 = true
    设错误('')
    void 桥.工具权限.诊断(工具, 会话权限)
      .then((值) => {
        if (活) 设结果(值)
      })
      .catch((原因) => {
        if (活) 设错误(错误文本(原因))
      })
    return () => {
      活 = false
    }
  }, [工具, 会话权限, 工具键, 属性.设.工具权限, 属性.设.操作询问级别, 属性.设.开放爪])

  return (
    <卡
      标题="权限自检"
      说明="选一个工具和会话权限，按真实判定顺序看到它会「直接执行 / 先问你 / 被拒绝」，以及是哪一层拦下的。"
      可折叠
      默认可={false}
    >
      <div className="x-权限自检控件">
        <选择框
          值={工具}
          选项={属性.项们.length ? 属性.项们.map((项) => ({ 值: 项.名称, 名: `${项.能力 ? `${项.能力} · ` : ''}${项.名称}` })) : [{ 值: '', 名: '正在读取工具清单…' }]}
          改={(值) => 设工具(值)}
        />
        <分段
          值={会话权限}
          选项={[
            { 值: '只读', 名: '只读' },
            { 值: '标准', 名: '标准' },
            { 值: '高权限', 名: '高权限' }
          ]}
          改={(值) => 设会话权限(值 as '只读' | '标准' | '高权限')}
        />
      </div>
      {错误 ? <div className="x-设置空">自检失败：{错误}</div> : null}
      {结果 ? (
        <>
          <div className="x-权限结论" data-态={结果.最终}>
            <b>{结果.最终}</b>
            <span>{结果.摘要}</span>
            <em>能力：{结果.能力}</em>
          </div>
          <div className="x-权限链">
            {结果.层们.map((层, 序) => (
              <div key={`${层.层}_${序}`} className="x-权限层" data-态={层.结果}>
                <span className="x-权限层序">{序 + 1}</span>
                <span className="x-权限层名">{层.层}</span>
                <span className="x-权限层态">{层.结果}</span>
                <span className="x-权限层注">{层.说明}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </卡>
  )
}

/** 判定链压成一条横向状态带，替代原来五行大段说明，降低首屏噪音 */
function 权限链带(属性: { 设: 应用设置 }) {
  const 设 = 属性.设
  const 开数 = Object.keys(能力名).filter((键) => 设.工具权限[键 as keyof 应用设置['工具权限']]).length
  const 步 = [
    { 名: '会话权限', 值: 设.defaultPermission, 注: '新会话默认' },
    { 名: '能力开关', 值: `${开数}/${Object.keys(能力名).length} 开`, 注: '按类别放行' },
    { 名: '确认策略', 值: 设.操作询问级别, 注: '四档之一' },
    {
      名: '执行环境',
      值: 设.开放爪.沙盒.操作系统沙箱 ? 'AppContainer' : '直连',
      注: '仅约束命令'
    }
  ]
  return (
    <div className="x-权限带" role="list" aria-label="权限作用链">
      {步.map((项, 序) => (
        <div key={项.名} className="x-权限带项" role="listitem">
          <span className="x-权限带序">{序 + 1}</span>
          <span className="x-权限带文">
            <span className="x-权限带名">{项.名}</span>
            <em>{项.注}</em>
          </span>
          <b>{项.值}</b>
        </div>
      ))}
    </div>
  )
}

/** 安全页内的分组标题：把九张同权重卡片收成四组 */
function 设置分组(属性: { 标题: string; 说明?: string; children: ReactNode }) {
  return (
    <section className="x-设置分组">
      <div className="x-设置分组题">
        <span>{属性.标题}</span>
        {属性.说明 ? <em>{属性.说明}</em> : null}
      </div>
      {属性.children}
    </section>
  )
}

export function 安全页(属性: 页面属性 & { 权限项: 工具权限项[] }) {
  const 设 = 属性.设
  const 沙盒 = 设.开放爪.沙盒
  const 改沙盒 = (补丁: Partial<typeof 沙盒>) =>
    属性.保存({ 开放爪: { ...设.开放爪, 沙盒: { ...沙盒, ...补丁 } } })
  return (
    <>
      {!安全门槛启用 ? (
        <div className="x-设置空" role="status">
          当前版本已关闭安全门槛：下列权限与沙盒配置会保存，但不会实际拦截工具调用；这里仅用于查看授权关系和审计记录。
        </div>
      ) : null}
      <设置分组 标题="权限总览" 说明="一次工具调用依次经过四层，任何一层拦截都生效">
        <卡 标题="作用链" 说明="数字顺序就是判定顺序，展开下方「权限自检」可试算任意工具。" 可折叠 默认可={false}>
          <权限链带 设={设} />
        </卡>
        <权限自检卡 项们={属性.权限项} 设={设} />
      </设置分组>

      <设置分组 标题="能力授权" 说明="按类别放行；关闭后该类工具不会下发给模型">
        <卡 标题="工具能力" 说明="关闭后该类工具不会下发给模型。" 可折叠 默认可={false}>
          <div className="x-能力网格">
            {Object.entries(能力名).map(([键, 名称]) => {
              const 受影响 = 属性.权限项.filter((项) => 项.能力 === 键).map((项) => 项.名称)
              const 开 = Boolean(设.工具权限[键 as keyof 应用设置['工具权限']])
              return (
                <div key={键} className="x-能力项" data-开={开 ? '是' : '否'}>
                  <div className="x-能力项头">
                    <strong>{名称}</strong>
                    <开关钮 开={开} 改={(值) => void 属性.保存({ 工具权限: { ...设.工具权限, [键]: 值 } })} />
                  </div>
                  <span className="x-能力项注" title={受影响.join('、')}>
                    {受影响.length ? `含 ${受影响.length} 个工具，鼠标悬停看名字` : '当前没有工具属于这一类'}
                  </span>
                </div>
              )
            })}
          </div>
        </卡>
      </设置分组>

      <设置分组 标题="审计区" 说明="软件内核的只追加分区：工具调用、权限决定、设置变更全部落链，可校验、可回溯">
        <审计区卡 />
        <版本区卡 />
      </设置分组>

      <设置分组 标题="系统与沙盒" 说明="命令隔离与本机工具；硬件调用由内核按需放行，不再单独设置">
        <卡 标题="沙盒策略" 说明="约束命令执行环境；与 AI 的联网搜索工具互不影响。" 可折叠 默认可={false}>
          <行 标题="操作系统沙箱" 说明="使用系统级隔离运行高风险命令。" 控件={<开关钮 开={Boolean(沙盒.操作系统沙箱)} 改={(值) => void 改沙盒({ 操作系统沙箱: 值 })} />} />
          <行
            标题="剪贴板"
            说明="禁止、只读或读写。"
            控件={
              <选择框
                值={沙盒.剪贴板}
                选项={[
                  { 值: '禁止', 名: '禁止' },
                  { 值: '只读', 名: '只读' },
                  { 值: '读写', 名: '读写' }
                ]}
                改={(值) => void 改沙盒({ 剪贴板: 值 as '禁止' | '只读' | '读写' })}
              />
            }
          />
        </卡>
        <本地工具卡 />
      </设置分组>

      <设置分组 标题="源码改造" 说明="AI 可改自身源码；校验失败自动回滚由内核执行">
        <卡 标题="自我改造" 说明="自我改造能力由内核默认开启，可通过上方「工具能力」关闭该类工具。" 可折叠 默认可={false}>
          <行 标题="改源码前人工确认" 说明="建议保持开启。" 控件={<开关钮 开={Boolean(设.selfModifyRequireApproval)} 改={(值) => void 属性.保存({ selfModifyRequireApproval: 值 })} />} />
          <行 标题="校验失败自动回滚" 说明="避免留下不可启动的版本。" 控件={<开关钮 开={Boolean(设.selfModifyAutoRollback)} 改={(值) => void 属性.保存({ selfModifyAutoRollback: 值 })} />} />
          <行 标题="保留改造版本数" 说明="1–50。" 控件={<数字设置 值={Number(设.selfModifyMaxVersions)} 最小={1} 最大={50} 保存={(值) => void 属性.保存({ selfModifyMaxVersions: 值 })} />} />
        </卡>
        <自改造卡 />
      </设置分组>
    </>
  )
}



/* ------------------------------ 审计区 ------------------------------ */

function 格式化审计时间(时间: number): string {
  if (!时间) return '—'
  const 日期 = new Date(时间)
  return `${日期.getMonth() + 1}-${String(日期.getDate()).padStart(2, '0')} ${String(日期.getHours()).padStart(2, '0')}:${String(日期.getMinutes()).padStart(2, '0')}:${String(日期.getSeconds()).padStart(2, '0')}`
}

function 审计区卡() {
  const [统计, 设统计] = useState<审计统计 | null>(null)
  const [条目, 设条目] = useState<审计条目[]>([])
  const [校验, 设校验] = useState<审计校验结果 | null>(null)
  const [忙, 设忙] = useState(false)
  const [错误, 设错误] = useState('')

  const 刷新 = async () => {
    设错误('')
    try {
      const [新统计, 新条目] = await Promise.all([桥.审计.统计(), 桥.审计.最近(12)])
      设统计(新统计)
      设条目(新条目)
    } catch (错) {
      设错误(错误文本(错))
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  const 校验链 = async () => {
    设忙(true)
    try {
      设校验(await 桥.审计.校验())
      await 刷新()
    } catch (错) {
      设错误(错误文本(错))
    } finally {
      设忙(false)
    }
  }

  const 打开目录 = async () => {
    try {
      const 成功 = await 桥.审计.打开目录()
      if (!成功) 设错误('打开审计目录失败，可按下方路径手动进入')
    } catch (错) {
      设错误(错误文本(错))
    }
  }

  const 条数 = 统计?.条数 ?? 0
  const 末哈希 = 统计?.末哈希 || ''
  return (
    <卡
      标题="软件内核审计区"
      说明="只追加 + SHA-256 哈希链 + 双锚。本区没有修改/删除接口；任何一行被改动或整段被删，校验都会指出断裂位置。"
      可折叠
      默认可={false}
      右={
        <div className="x-授权头钮">
          <span className="x-小字">{条数 ? `${条数} 条` : '暂无记录'}</span>
          <button type="button" className="x-按钮 x-小钮" disabled={忙} onClick={() => void 校验链()}>
            {忙 ? '校验中…' : '校验链'}
          </button>
        </div>
      }
    >
      <行
        标题="链状态"
        说明={
          条数
            ? `末条哈希 ${末哈希.slice(0, 12)}… · ${统计?.锚一致 ? '双锚与链一致' : '双锚待核对'}`
            : '还没有写入任何条目；第一次工具调用会自动落链。'
        }
        控件={
          <div className="x-授权头钮">
            <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新()}>刷新</button>
            <button type="button" className="x-按钮 x-小钮" onClick={() => void 打开目录()}>打开目录</button>
          </div>
        }
      />
      {统计?.文件 ? <行 标题="存放位置" 说明={统计.文件} 控件={<span className="x-小字">{统计.字节 ? `${Math.round(统计.字节 / 1024)} KB` : '0 KB'}</span>} /> : null}
      {校验 ? (
        <div className="x-设置读取提示" data-态={校验.通过 ? '成' : '错'}>
          <span>{校验.说明}</span>
        </div>
      ) : null}
      {错误 ? (
        <div className="x-设置读取提示" data-态="错">
          <span>{错误}</span>
        </div>
      ) : null}
      <div className="x-审计列表">
        {条目.length === 0 ? (
          <div className="x-设置空">审计链还没有记录。</div>
        ) : (
          条目
            .slice()
            .reverse()
            .map((项) => (
              <div key={项.序号} className="x-审计行">
                <span className="x-审计序">#{项.序号}</span>
                <span className="x-审计时间">{格式化审计时间(项.时间)}</span>
                <span className="x-审计类型">{项.类型}</span>
                <span className="x-审计动作" title={`${项.动作}｜${项.目标}`}>
                  {项.动作}
                  {项.目标 ? <em>{项.目标.slice(0, 40)}</em> : null}
                </span>
                <span className="x-审计结果" data-成={/成功|允许|已保存|完成/.test(项.结果) ? '是' : '否'}>
                  {项.结果}
                </span>
              </div>
            ))
        )}
      </div>
    </卡>
  )
}

/* ------------------------------ 时间点回溯 ------------------------------ */

function 版本区卡() {
  const [事件, 设事件] = useState<版本事件[]>([])
  const [忙, 设忙] = useState(false)
  const [消息, 设消息] = useState('')
  const [错误, 设错误] = useState('')

  const 刷新 = async () => {
    try {
      设事件(await 桥.版本.最近(12))
    } catch (错) {
      设错误(错误文本(错))
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  const 回退单条 = async (项: 版本事件) => {
    const 同意 = await 确认(`把 ${项.相对} 恢复到这次改动之前？当前内容会先存成新版本，回退本身可再撤销。`, {
      危险: true,
      确认文字: '恢复'
    })
    if (!同意) return
    设忙(true)
    设错误('')
    设消息('')
    try {
      const 结果 = await 桥.版本.回到改动前(项.序号)
      设消息(结果.message)
      if (!结果.ok) 设错误(结果.message)
      await 刷新()
    } catch (错) {
      设错误(错误文本(错))
    } finally {
      设忙(false)
    }
  }

  const 回到此刻 = async (项: 版本事件) => {
    const 同意 = await 确认(
      `回到第 ${项.序号} 条记录对应的时刻？此前被改过的文件都会恢复成那一刻的状态，当前内容会逐个留档。`,
      { 危险: true, 确认文字: '回到这个时刻' }
    )
    if (!同意) return
    设忙(true)
    设错误('')
    设消息('')
    try {
      const 结果 = await 桥.版本.回到时间点(项.序号)
      设消息(结果.message)
      if (!结果.ok || 结果.失败.length) 设错误(结果.ok ? `部分失败：${结果.失败.join('、')}` : 结果.message)
      await 刷新()
    } catch (错) {
      设错误(错误文本(错))
    } finally {
      设忙(false)
    }
  }

  const 打开目录 = async () => {
    try {
      if (!(await 桥.版本.打开目录())) 设错误('打开版本目录失败')
    } catch (错) {
      设错误(错误文本(错))
    }
  }

  return (
    <卡
      标题="时间点回溯"
      说明="每次写、追加、删除都会把内容存进版本库并同步一条审计；可选单文件回到改动前，也可整点回到某个时刻。"
      右={
        <div className="x-授权头钮">
          <span className="x-小字">{事件.length ? `最近 ${事件.length} 次改动` : '暂无改动'}</span>
          <button type="button" className="x-按钮 x-小钮" onClick={() => void 打开目录()}>打开版本目录</button>
        </div>
      }
    >
      {消息 ? (
        <div className="x-设置读取提示" data-态="成">
          <span>{消息}</span>
        </div>
      ) : null}
      {错误 ? (
        <div className="x-设置读取提示" data-态="错">
          <span>{错误}</span>
        </div>
      ) : null}
      <div className="x-审计列表">
        {事件.length === 0 ? (
          <div className="x-设置空">还没有文件改动记录；AI 第一次写文件后这里会出现可回退的时间点。</div>
        ) : (
          事件.map((项) => (
            <div key={项.序号} className="x-审计行">
              <span className="x-审计序">#{项.序号}</span>
              <span className="x-审计时间">{格式化审计时间(项.时间)}</span>
              <span className="x-审计类型">{项.操作}</span>
              <span className="x-审计动作" title={项.相对}>
                {项.相对}
                <em>{项.字节} 字节</em>
              </span>
              <span className="x-版本钮">
                <button type="button" className="x-按钮 x-小钮" disabled={忙} onClick={() => void 回退单条(项)}>
                  回到改动前
                </button>
                <button type="button" className="x-按钮 x-小钮" disabled={忙} onClick={() => void 回到此刻(项)}>
                  回到此刻
                </button>
              </span>
            </div>
          ))
        )}
      </div>
    </卡>
  )
}

/* ------------------------------ 运行环境 ------------------------------ */

function 环境态(属性: { 态: '在线' | '离线' | '警告'; 文本: string }) {
  return (
    <span className="x-环境态" data-态={属性.态}>
      <i aria-hidden="true" />
      {属性.文本}
    </span>
  )
}

function 文件大小(字节: number): string {
  if (!Number.isFinite(字节) || 字节 <= 0) return '0 B'
  if (字节 < 1024) return `${字节} B`
  if (字节 < 1024 * 1024) return `${(字节 / 1024).toFixed(1)} KB`
  if (字节 < 1024 * 1024 * 1024) return `${(字节 / 1024 / 1024).toFixed(1)} MB`
  return `${(字节 / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function 运行环境页(属性: 页面属性) {
  const 活 = useRef(true)
  const 刷新号 = useRef(0)
  const [启动, 设启动] = useState<启动状态 | null>(null)
  const [网关, 设网关] = useState<自有网关状态 | null>(null)
  const [语音, 设语音] = useState<语音转写状态 | null>(null)
  const [定时, 设定时] = useState<定时概览 | null>(null)
  const [沙箱, 设沙箱] = useState<沙箱可观测 | null>(null)
  const [刷新中, 设刷新中] = useState(false)
  const [动作中, 设动作中] = useState('')

  const 刷新 = async (静默 = false) => {
    const 序号 = ++刷新号.current
    if (!静默) 设刷新中(true)
    const [启动果, 网关果, 语音果, 定时果, 沙箱果] = await Promise.allSettled([
      桥.启动.状态(),
      桥.自有网关.状态(),
      桥.开放爪.语音转写状态(),
      桥.定时.概览(),
      桥.沙箱.状态()
    ])
    if (!活.current || 序号 !== 刷新号.current) return
    设启动(启动果.status === 'fulfilled' ? 启动果.value : null)
    设网关(网关果.status === 'fulfilled' ? 网关果.value : null)
    设语音(语音果.status === 'fulfilled' ? 语音果.value : null)
    设定时(定时果.status === 'fulfilled' ? 定时果.value : null)
    设沙箱(沙箱果.status === 'fulfilled' ? 沙箱果.value : null)
    设刷新中(false)
  }

  useEffect(() => {
    活.current = true
    void 刷新()
    return () => {
      活.current = false
    }
  }, [])

  const 执行 = async (名: string, 动作: () => Promise<string>, 失败前缀: string) => {
    if (动作中) return
    设动作中(名)
    try {
      const 成功文 = await 动作()
      if (!活.current) return
      属性.提示('成功', 成功文)
      await 刷新(true)
    } catch (错误) {
      if (活.current) 属性.提示('错误', `${失败前缀}：${错误文本(错误)}`)
    } finally {
      if (活.current) 设动作中('')
    }
  }

  const 启动网关 = () => {
    const 是重启 = Boolean(网关?.运行中)
    return 执行(
      '网关启动',
      async () => {
        if (是重启) await 桥.自有网关.停止()
        const 值 = await 桥.自有网关.启动()
        设网关(值)
        if (值.运行中) return `${是重启 ? '网关已重启' : '网关已启动'} · ${值.地址}`
        return 值.错误 || '网关启动命令已发出'
      },
      是重启 ? '重启网关失败' : '启动网关失败'
    )
  }

  const 停止网关 = () =>
    执行(
      '网关停止',
      async () => {
        const 值 = await 桥.自有网关.停止()
        设网关(值)
        return '网关已手动停止，不会自动拉起'
      },
      '停止网关失败'
    )

  const 安装语音 = () =>
    执行(
      '语音安装',
      async () => {
        const 果 = await 桥.开放爪.安装语音转写()
        if (!果.ok) throw new Error(果.message || '安装失败')
        return 果.message || '语音转写组件已安装'
      },
      '安装语音组件失败'
    )

  const 启动常驻 = () =>
    执行(
      '常驻启动',
      async () => {
        const 果 = await 桥.定时.启动常驻()
        if (!果.ok) throw new Error(果.message || '启动失败')
        return 果.message || '常驻执行器已启动'
      },
      '启动常驻执行器失败'
    )

  const 停止常驻 = () =>
    执行(
      '常驻停止',
      async () => {
        const 果 = await 桥.定时.停止常驻()
        if (!果.ok) throw new Error(果.message || '停止失败')
        return 果.message || '常驻执行器已停止'
      },
      '停止常驻执行器失败'
    )

  const 语音就绪 = Boolean(语音?.二进制已就绪 && 语音?.模型已就绪)
  const 网关态: '在线' | '离线' | '警告' = 网关?.运行中 ? '在线' : 网关?.启动中 ? '警告' : '离线'
  const 启动态: '在线' | '离线' | '警告' = 启动?.阶段 === '就绪' ? '在线' : 启动?.阶段 === '部分失败' ? '警告' : '离线'
  const 最近操作 = 沙箱?.最近操作 || []
  const 常驻运行 = Boolean(定时?.后台执行器?.运行中)

  return (
    <div className="x-环境页">
      <卡
        标题="启动与自有网关"
        说明="主窗口先出现，模型同步与网关在后台推进；异常退出会退避重启，手动停止后不会偷偷拉起。"
        右={
          <button type="button" className="x-按钮 x-小钮" disabled={刷新中} onClick={() => void 刷新()}>
            {刷新中 ? '刷新中…' : '刷新'}
          </button>
        }
      >
        <行
          标题="启动阶段"
          说明={启动?.说明 || '正在读取启动进度'}
          控件={<环境态 态={启动态} 文本={启动?.阶段 || '未读取'} />}
        />
        <行
          标题="自有网关"
          说明={网关?.错误 || (网关?.运行中 ? `PID ${网关.进程ID} · ${网关.地址}` : '当前未运行；需要时可在本页启动')}
          控件={
            <div className="x-设置卡按钮组">
              <环境态 态={网关态} 文本={网关?.运行中 ? '运行中' : 网关?.启动中 ? '启动中' : '未运行'} />
              <button
                type="button"
                className="x-按钮 x-小钮"
                data-主="是"
                disabled={Boolean(动作中)}
                onClick={() => void 启动网关()}
              >
                {动作中 === '网关启动' ? '启动中…' : 网关?.运行中 ? '重启' : '启动'}
              </button>
              {网关?.运行中 || 网关?.启动中 ? (
                <button
                  type="button"
                  className="x-按钮 x-小钮"
                  data-危="是"
                  disabled={Boolean(动作中)}
                  onClick={() => void 停止网关()}
                >
                  {动作中 === '网关停止' ? '停止中…' : '停止'}
                </button>
              ) : null}
            </div>
          }
        />
        <行
          标题="自动重启"
          说明={网关?.最近退出 ? `最近退出：${网关.最近退出}` : '只针对异常退出；手动停止不会自动拉起'}
          控件={
            <环境态
              态={网关?.自动重启 ? '在线' : '离线'}
              文本={`${网关?.自动重启 ? '开启' : '关闭'} · 已排 ${网关?.重启次数 ?? 0} 次`}
            />
          }
        />
      </卡>

      <卡
        标题="语音转写"
        说明="对话输入框的语音输入只把 16k WAV 交给本机 whisper.cpp；安装或转写失败都在这里重试，不上传录音。"
        右={
          <button
            type="button"
            className="x-按钮 x-小钮"
            data-主={语音就绪 ? undefined : '是'}
            disabled={Boolean(动作中) || Boolean(语音?.安装中)}
            onClick={() => void 安装语音()}
          >
            {动作中 === '语音安装' ? '安装中…' : 语音就绪 ? '重装' : '安装 / 重试'}
          </button>
        }
      >
        <行
          标题="组件状态"
          说明={语音?.说明 || '检查 whisper-cli 与 ggml 模型是否已就绪'}
          控件={<环境态 态={语音就绪 ? '在线' : '警告'} 文本={语音 ? (语音就绪 ? '已就绪' : '未安装') : '读取中'} />}
        />
        <行
          标题="运行文件"
          说明="安装会从内置资源复制 whisper-cli，不联网下载可执行文件。"
          控件={<span className="x-设置行说明">{语音?.二进制已就绪 ? '已就绪' : '缺失'}</span>}
        />
        <行
          标题="转写模型"
          说明={语音?.模型路径 || '安装会按当前档位下载 ggml 模型'}
          控件={
            <span className="x-设置行说明">
              {语音?.模型已就绪 ? `${语音.模型档位} · ${文件大小(语音.模型字节)}` : '未就绪'}
            </span>
          }
        />
        {语音?.安装中 ? <行 标题="安装进度" 控件={<span className="x-设置行说明">{语音.进度}%</span>} /> : null}
      </卡>

      <卡 标题="定时与后台" 说明="这里只显示前台调度与常驻执行器的运行状态；新建、编辑和立即运行统一在主窗口「运行 → 定时」完成。">
        <行
          标题="前台调度"
          说明={定时?.调度?.最近错误 || (定时?.调度?.已启动 ? `已扫描 ${定时.调度.扫描次数} 次` : '前台调度尚未启动')}
          控件={<环境态 态={定时?.调度?.已启动 ? '在线' : '离线'} 文本={定时?.调度?.已启动 ? (定时.调度.运行中 ? '正在扫描' : '轮询中') : '未启动'} />}
        />
        <行
          标题="常驻执行器"
          说明={定时?.后台执行器?.说明 || '关闭应用后不会自动运行定时任务'}
          控件={
            <div className="x-设置卡按钮组">
              <环境态 态={常驻运行 ? '在线' : '离线'} 文本={常驻运行 ? '运行中' : '未运行'} />
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={Boolean(动作中) || 常驻运行}
                onClick={() => void 启动常驻()}
              >
                {动作中 === '常驻启动' ? '启动中…' : '启动'}
              </button>
              <button
                type="button"
                className="x-按钮 x-小钮"
                disabled={Boolean(动作中) || !常驻运行}
                onClick={() => void 停止常驻()}
              >
                {动作中 === '常驻停止' ? '停止中…' : '停止'}
              </button>
            </div>
          }
        />
      </卡>
    </div>
  )
}

/* ------------------------------ 设置索引 ------------------------------ */

export const 设置索引: { 名: string; 页: 设置页; 关键词: string }[] = [
  { 名: '字体大小', 页: '通用', 关键词: '字号 缩放 字体' },
  { 名: '锁屏运行', 页: '通用', 关键词: '锁屏 锁定 后台' },
  { 名: '防止系统休眠', 页: '通用', 关键词: '休眠 睡眠 显示器' },
  { 名: '开机自启', 页: '通用', 关键词: '开机 登录 自启动' },
  { 名: '网络代理', 页: '通用', 关键词: '代理 proxy 网络' },
  { 名: '传音与提示音', 页: '通用', 关键词: '传音 通知 声音 提醒' },
  { 名: '主题外观', 页: '外观', 关键词: '主题 浅色 深色 跟随系统 皮肤' },
  { 名: '界面字号与动效', 页: '外观', 关键词: '字号 缩放 动效 动画' },
  { 名: '全局快捷键', 页: '快捷键', 关键词: '快捷键 热键 键盘 ctrl' },
  { 名: '生成中继续发消息', 页: '对话流', 关键词: '发送 跟进 引导 队列 多条消息 继续发' },
  { 名: '自定义指令', 页: '对话流', 关键词: '提示词 风格 指令 system prompt 自定义' },
  { 名: '思考强度', 页: '对话流', 关键词: '思考 推理 强度 低中高' },
  { 名: '温度', 页: '对话流', 关键词: 'temperature 发散 稳定 随机性' },
  { 名: '显示工具调用', 页: '对话流', 关键词: '工具调用 展开 工具结果' },
  { 名: '显示思考过程', 页: '对话流', 关键词: '思考过程 思考片段 推理过程' },
  { 名: '显示区块圆点', 页: '对话流', 关键词: '区块 圆点 导航 指示器 滚动 定位' },
  { 名: '并发任务上限', 页: '对话流', 关键词: '并发 并发数 同时' },
  { 名: '排队上限', 页: '对话流', 关键词: '排队 队列 等待' },
  { 名: '推理排队上限', 页: '对话流', 关键词: '推理排队' },
  { 名: '自动折叠较早对话', 页: '对话流', 关键词: '折叠 上下文 摘要 较早' },
  { 名: '折叠保留轮数', 页: '对话流', 关键词: '保留轮数 折叠轮数' },
  { 名: 'AI 划词工具栏', 页: '对话流', 关键词: '划词 工具栏 选中文本 选中' },
  { 名: '知识库召回条数', 页: '对话流', 关键词: '召回 召回条数 知识库' },
  { 名: '自动朗读回复', 页: '对话流', 关键词: '朗读 语音 播报 自动朗读 朗读回复' },
  { 名: '音色', 页: '对话流', 关键词: '朗读音色 系统语音 语音' },
  { 名: '语速', 页: '对话流', 关键词: '朗读语速 快慢' },
  { 名: '音量', 页: '对话流', 关键词: '朗读音量 声音大小' },
  { 名: 'MCP 主机', 页: '智能体', 关键词: 'mcp 服务器 工具' },
  { 名: '工具权限与审计', 页: '权限', 关键词: '权限 工具 能力 授权 审计 沙盒 确认' },
  { 名: '网关聊天与路由', 页: '路由', 关键词: '网关 路由 分类 影子 级联 决策 模型选择' },
  { 名: '启动阶段与自有网关', 页: '运行环境', 关键词: '启动 网关 gateway 自启 自动重启' },
  { 名: '语音转写与 Whisper', 页: '运行环境', 关键词: '语音 whisper 安装 模型 录音' },
  { 名: '定时与常驻执行器', 页: '运行环境', 关键词: '定时 任务 常驻 后台 执行器 调度' },
  { 名: '模型中枢与供应商', 页: '模型', 关键词: '模型中枢 供应商 凭据 api key 本地模型 gguf 运行时 llama' },
  { 名: '文生图端点', 页: '模型', 关键词: '文生图 图像 绘图 seedream' },
  { 名: '上下文与折叠', 页: '模型', 关键词: '上下文 token 折叠 缓存' },
  { 名: '数据目录与备份', 页: '数据', 关键词: '数据 目录 备份 导出 诊断' },
  { 名: '程序版本与更新', 页: '数据', 关键词: '版本 更新 安装包' },
  { 名: '桌面伙伴', 页: '数据', 关键词: '桌宠 桌面伙伴 悬浮窗' }
]

/* ------------------------------ 窗口 ------------------------------ */

