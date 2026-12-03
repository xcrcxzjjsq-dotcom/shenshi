/**
 * 连接器管理面。
 *
 * 能力页的连接器页签直接使用本组件；设置里不再保留重复入口。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { 桥 } from '../接口/桥接'
import type {
  连接器信息,
  连接器写入,
  连接器类型,
  连接器条目,
  连接器测试结果,
  连接器动作结果
} from '../../共享/类型'
import { 错误文本 } from './反馈'
import { 确认 } from '../组件/确认框'
import { 反馈提示 } from '../组件/提示框'
import { 加载失败 } from './状态块'

function 页面头(属性: { 标题: string; 副题: string }) {
  return (
    <div className="x-设置页头">
      <h1>{属性.标题}</h1>
      <p>{属性.副题}</p>
    </div>
  )
}

function 卡(属性: { 标题: string; 说明?: string; 右?: ReactNode; children?: ReactNode }) {
  return (
    <section className="x-设置卡">
      <div className="x-设置卡头">
        <div>
          <h3>{属性.标题}</h3>
          {属性.说明 ? <p>{属性.说明}</p> : null}
        </div>
        {属性.右 ? <div className="x-设置卡右">{属性.右}</div> : null}
      </div>
      <div className="x-设置卡体">{属性.children}</div>
    </section>
  )
}
const 连接器类型表: Array<{ 值: 连接器类型; 标签: string; 说明: string; 地址: string; 账号: string }> = [
  {
    值: 'RSS',
    标签: 'RSS / Atom',
    说明: '读取公开订阅源；不需要账号。',
    地址: 'https://example.com/feed.xml',
    账号: ''
  },
  {
    值: 'WebDAV',
    标签: 'WebDAV 网盘',
    说明: '列目录并缓存文件条目；需要账号密码。',
    地址: 'https://dav.example.com/remote.php/dav/files/用户名/',
    账号: '网盘用户名'
  },
  {
    值: 'CalDAV',
    标签: 'CalDAV 日历',
    说明: '列出日历资源；需要账号密码。',
    地址: 'https://cal.example.com/',
    账号: '日历账号'
  },
  {
    值: 'IMAP',
    标签: 'IMAP 邮箱',
    说明: '读取 INBOX 最近 5 封邮件的主题、发件人、时间与正文前 4KB；只支持 TLS 993。',
    地址: 'imap.example.com:993',
    账号: '邮箱地址'
  },
  {
    值: 'SMTP',
    标签: 'SMTP 发信',
    说明: '支持 465 隐式 TLS 或 587/25 STARTTLS；可真实发送纯文本邮件，不再只测连通。',
    地址: 'smtp.example.com:587',
    账号: '邮箱地址'
  },
  {
    值: '自定义HTTP',
    标签: '自定义 HTTP',
    说明: '读取返回 JSON 或 RSS 的接口；参数里的请求头支持 Authorization、Cookie 等任意头。',
    地址: 'https://api.example.com/items',
    账号: '可选用户名'
  },
  {
    值: '飞书',
    标签: '飞书机器人',
    说明: '用自建应用 App ID / App Secret 换 tenant_access_token，读取机器人所在群；不需要开发者审核回调。',
    地址: 'https://open.feishu.cn/open-apis',
    账号: 'App ID'
  },
  {
    值: 'Slack',
    标签: 'Slack 机器人',
    说明: '用 Bot Token 读取可见频道与主题；Token 只保存在本机。',
    地址: 'https://slack.com/api',
    账号: '可留空'
  }
]

function 连接器草稿(): 连接器写入 {
  return {
    名称: '',
    类型: 'RSS',
    地址: '',
    用户名: '',
    密码: '',
    清空密码: false,
    启用: true,
    参数: {},
    同步间隔分钟: 0
  }
}

function 连接器转草稿(项: 连接器信息): 连接器写入 {
  return {
    id: 项.id,
    名称: 项.名称,
    类型: 项.类型,
    地址: 项.地址,
    用户名: 项.用户名 ?? '',
    密码: '',
    清空密码: false,
    启用: 项.启用,
    参数: { ...(项.参数 ?? {}) },
    同步间隔分钟: 项.同步间隔分钟
  }
}

function 连接器类型文案(类型: 连接器类型) {
  return 连接器类型表.find((项) => 项.值 === 类型) ?? 连接器类型表[0]
}

function 连接器时间(值?: number): string {
  if (!值) return '还没同步'
  return new Date(值).toLocaleString('zh-CN', { hour12: false })
}

export function 连接器面(属性: { 嵌入?: boolean; on列表变化?: (列表: 连接器信息[]) => void; 刷新信号?: number } = {}) {
  const [列表, 设列表] = useState<连接器信息[]>([])
  const [选中id, 设选中id] = useState('')
  const [条目, 设条目] = useState<连接器条目[]>([])
  const [编辑, 设编辑] = useState<连接器写入 | null>(null)
  const [密码, 设密码] = useState('')
  const [清空密码, 设清空密码] = useState(false)
  const [请求头, 设请求头] = useState('')
  const [保存中, 设保存中] = useState(false)
  const [测试中, 设测试中] = useState(false)
  const [同步中id, 设同步中id] = useState('')
  const [测试结果, 设测试结果] = useState<连接器测试结果 | null>(null)
  // 反馈统一走全局提示条
  const 设提示 = (文本: string) => 反馈提示(文本)
  const [载入, 设载入] = useState(true)
  const [载入错误, 设载入错误] = useState('')
  const [动作中, 设动作中] = useState(false)
  const [动作结果, 设动作结果] = useState<连接器动作结果 | null>(null)
  const [上传文件, 设上传文件] = useState('')
  const [上传远程名, 设上传远程名] = useState('')
  const [邮件, 设邮件] = useState({ 收件人: '', 主题: '', 正文: '' })
  const [日历, 设日历] = useState({ 标题: '', 开始: '', 结束: '', 地点: '', 说明: '' })
  const 选中id参考 = useRef('')
  const 同步中参考 = useRef('')

  const 刷新 = async (保留 = 选中id, 显示载入 = false) => {
    if (显示载入) 设载入(true)
    设载入错误('')
    try {
      const 数据 = await 桥.连接器.列表()
      设列表(数据)
      属性.on列表变化?.(数据)
      if (保留 && 数据.some((项) => 项.id === 保留)) {
        设选中id(保留)
        设条目(await 桥.连接器.条目(保留))
      } else if (!保留 && 数据[0]) {
        设选中id(数据[0].id)
        设条目(await 桥.连接器.条目(数据[0].id))
      } else {
        设选中id('')
        设条目([])
      }
    } catch (错误) {
      设载入错误(错误文本(错误))
    } finally {
      设载入(false)
    }
  }

  useEffect(() => {
    void 刷新('')
  }, [])

  useEffect(() => {
    if (!属性.刷新信号) return
    void 刷新(选中id参考.current, true)
    // 只在外部刷新信号变化时重拉，选中项保持不变
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性.刷新信号])

  useEffect(() => {
    选中id参考.current = 选中id
  }, [选中id])

  useEffect(() => {
    同步中参考.current = 同步中id
  }, [同步中id])

  useEffect(() => {
    const 取消 = 桥.事件.连接器更新((数据) => {
      const 保留 = 选中id参考.current
      void 刷新(保留).then(() => {
        if (!同步中参考.current) {
          设提示(数据.ok ? `后台同步：${数据.message}` : `后台同步失败：${数据.message.replace(/^同步失败[：:]?\s*/, '')}`)
        }
      })
    })
    return 取消
  }, [])

  const 选中 = 列表.find((项) => 项.id === 选中id)

  const 打开新建 = () => {
    设编辑(连接器草稿())
    设密码('')
    设清空密码(false)
    设请求头('')
    设测试结果(null)
    设提示('')
  }

  const 打开编辑 = (项: 连接器信息) => {
    设编辑(连接器转草稿(项))
    设密码('')
    设清空密码(false)
    设请求头(项.参数?.请求头 || '')
    设测试结果(null)
    设提示('')
  }

  const 关闭编辑 = () => {
    if (保存中 || 测试中) return
    设编辑(null)
    设测试结果(null)
  }

  const 拼草稿 = (): 连接器写入 | null => {
    if (!编辑) return null
    return {
      ...编辑,
      名称: String(编辑.名称 || '').trim(),
      地址: String(编辑.地址 || '').trim(),
      用户名: String(编辑.用户名 || '').trim(),
      密码: 密码,
      清空密码,
      参数:
        编辑.类型 === '自定义HTTP'
          ? { ...(编辑.参数 ?? {}), 请求头 }
          : { ...(编辑.参数 ?? {}) }
    }
  }

  const 保存 = async () => {
    const 草稿 = 拼草稿()
    if (!草稿 || 保存中) return
    if (!草稿.名称) return 设提示('灵脉名称不能为空')
    if (!草稿.地址) return 设提示('灵脉地址不能为空')
    设保存中(true)
    设提示('')
    try {
      const 已存 = await 桥.连接器.保存(草稿)
      设编辑(null)
      设测试结果(null)
      设提示(`已保存「${已存.名称}」`)
      await 刷新(已存.id)
    } catch (错误) {
      设提示(`保存失败：${错误文本(错误)}`)
    } finally {
      设保存中(false)
    }
  }

  const 测试 = async () => {
    const 草稿 = 拼草稿()
    if (!草稿 || 测试中) return
    设测试中(true)
    设测试结果(null)
    try {
      设测试结果(await 桥.连接器.测试(草稿))
    } catch (错误) {
      设测试结果({ ok: false, message: `测试失败：${错误文本(错误)}`, 耗时ms: 0 })
    } finally {
      设测试中(false)
    }
  }

  const 同步 = async (项: 连接器信息) => {
    if (同步中id) return
    设同步中id(项.id)
    设提示('')
    try {
      const 结果 = await 桥.连接器.同步(项.id)
      设提示(结果.message)
      await 刷新(项.id)
      设选中id(项.id)
      设条目(await 桥.连接器.条目(项.id))
    } catch (错误) {
      设提示(`同步失败：${错误文本(错误)}`)
    } finally {
      设同步中id('')
    }
  }

  const 删除 = async (项: 连接器信息) => {
    if (!(await 确认(`删除灵脉「${项.名称}」？本机缓存条目和已保存凭据会一起删除。`, { 危险: true, 确认文字: '删除' }))) return
    try {
      const 剩余 = await 桥.连接器.删除(项.id)
      设列表(剩余)
      属性.on列表变化?.(剩余)
      设选中id('')
      设条目([])
      设提示('灵脉已删除')
    } catch (错误) {
      设提示(`删除失败：${错误文本(错误)}`)
    }
  }

  const 选择 = async (id: string) => {
    设选中id(id)
    设提示('')
    try {
      设条目(await 桥.连接器.条目(id))
    } catch (错误) {
      设提示(`读取条目失败：${错误文本(错误)}`)
    }
  }

  const 选择上传文件 = async () => {
    try {
      const 路径 = await 桥.连接器.选择上传文件()
      if (路径) {
        设上传文件(路径)
        if (!上传远程名) 设上传远程名(路径.split(/[\\/]/).pop() || '')
      }
    } catch (错误) {
      设提示(`选择文件失败：${错误文本(错误)}`)
    }
  }

  const 上传 = async () => {
    if (!选中 || 动作中) return
    if (!上传文件) return 设提示('先选择要上传的本地文件')
    设动作中(true)
    设动作结果(null)
    try {
      const 结果 = await 桥.连接器.上传(选中.id, { 本地路径: 上传文件, 远程路径: 上传远程名 })
      设动作结果(结果)
      设提示(结果.message)
    } catch (错误) {
      设提示(`上传失败：${错误文本(错误)}`)
    } finally {
      设动作中(false)
    }
  }

  const 发信 = async () => {
    if (!选中 || 动作中) return
    设动作中(true)
    设动作结果(null)
    try {
      const 结果 = await 桥.连接器.发信(选中.id, 邮件)
      设动作结果(结果)
      设提示(结果.message)
    } catch (错误) {
      设提示(`发信失败：${错误文本(错误)}`)
    } finally {
      设动作中(false)
    }
  }

  const 建日历 = async () => {
    if (!选中 || 动作中) return
    设动作中(true)
    设动作结果(null)
    try {
      const 结果 = await 桥.连接器.建日历(选中.id, {
        标题: 日历.标题,
        开始: 日历.开始 ? new Date(日历.开始).toISOString() : '',
        结束: 日历.结束 ? new Date(日历.结束).toISOString() : '',
        地点: 日历.地点,
        说明: 日历.说明
      })
      设动作结果(结果)
      设提示(结果.message)
    } catch (错误) {
      设提示(`创建事件失败：${错误文本(错误)}`)
    } finally {
      设动作中(false)
    }
  }

  return (
    <>
      {属性.嵌入 ? null : <页面头 标题="灵脉" 副题="把 RSS、网盘、日历、邮箱和自定义 HTTP 的数据同步到本机；账号密码只保存系统加密后的密文。" />}
      <卡
        标题="本机灵脉"
        说明="灵脉只读拉取外部数据；同步后的条目可以用「检索灵脉」工具查找，客卿团也把它当作只读查证来源。"
        右={
          <div className="x-行组">
            {属性.嵌入 ? null : (
              <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新(选中id, true)} disabled={载入}>{载入 ? '读取中…' : '刷新'}</button>
            )}
            {列表.length > 0 ? (
              <button type="button" className="x-按钮 x-小钮" data-主="是" onClick={打开新建}>新建灵脉</button>
            ) : null}
          </div>
        }
      >
        {载入 && !载入错误 ? (
          <div className="x-设置空">正在读取灵脉…</div>
        ) : 载入错误 ? (
          <加载失败
            标题="灵脉读取失败"
            详情={载入错误}
            重试={() => void 刷新(选中id, true)}
            重试中={载入}
            紧凑
          />
        ) : 列表.length === 0 ? (
          <div className="x-设置空">
            <span>还没有灵脉。先添加一个 RSS 订阅，或填写网盘、日历、邮箱的服务器地址。</span>
            <button type="button" className="x-按钮 x-小钮" onClick={打开新建}>新建灵脉</button>
          </div>
        ) : (
          <div className="x-连接器列表">
            {列表.map((项) => (
              <div key={项.id} className="x-连接器行" data-选中={项.id === 选中id ? '是' : '否'} data-停={项.启用 ? '否' : '是'}>
                <button type="button" className="x-连接器主体" onClick={() => void 选择(项.id)}>
                  <span className="x-连接器名称">{项.名称}</span>
                  <span className="x-内库源标" data-源="本地">本地</span>
                  <span className="x-连接器标签">{项.类型}</span>
                  <span className="x-连接器标签" data-态={项.启用 ? '启用' : '停用'}>{项.启用 ? '启用' : '停用'}</span>
                  <span className="x-连接器地址" title={项.地址}>{项.地址}</span>
                  <span className="x-连接器元">
                    {项.条目数} 条缓存 · {项.有密码 ? '已保存凭据' : '无凭据'} · 上次成功 {连接器时间(项.最近同步)}
                  </span>
                  {项.最近错误 ? <span className="x-连接器错误">上次失败：{项.最近错误}</span> : null}
                </button>
                <div className="x-连接器操作">
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    disabled={同步中id === 项.id || !项.启用 || 项.类型 === 'SMTP'}
                    onClick={() => void 同步(项)}
                  >
                    {同步中id === 项.id ? '同步中…' : 项.类型 === 'SMTP' ? '仅测试' : '同步'}
                  </button>
                  <button type="button" className="x-按钮 x-小钮" onClick={() => 打开编辑(项)}>编辑</button>
                  <button type="button" className="x-按钮 x-小钮" onClick={() => void 删除(项)}>删除</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </卡>

      <卡
        标题={选中 ? `${选中.名称} · 最近条目` : '最近条目'}
        说明={选中 ? (选中.类型 === 'SMTP' ? 'SMTP 只验证登录，不产生缓存条目。' : `缓存 ${选中.条目数} 条；只显示最近 20 条。`) : '从上方选一个灵脉查看缓存。'}
      >
        {!选中 ? (
          <div className="x-设置空">还没有选中的灵脉。</div>
        ) : 条目.length === 0 ? (
          <div className="x-设置空">
            {选中.类型 === 'SMTP' ? 'SMTP 只验证登录；点「仅测试」重新验证。' : '还没有缓存条目；点「同步」拉取一次。'}
          </div>
        ) : (
          <div className="x-连接器条目列表">
            {条目.slice(0, 20).map((项) => (
              <article key={项.id} className="x-连接器条目">
                <div className="x-连接器条目头">
                  <span className="x-连接器条目标题">{项.标题}</span>
                  {项.时间 ? <span className="x-连接器条目时间">{连接器时间(项.时间)}</span> : null}
                </div>
                {项.摘要 ? <p>{项.摘要}</p> : null}
                <div className="x-连接器条目脚">
                  <span>{项.来源 || 选中.类型}{项.作者 ? ` · ${项.作者}` : ''}</span>
                  {项.链接 ? (
                    <button type="button" className="x-按钮 x-小钮" onClick={() => void 桥.系统.复制文本(项.链接 || '')}>复制链接</button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </卡>

      {选中 && ['SMTP', 'WebDAV', 'CalDAV'].includes(选中.类型) ? (
        <卡
          标题={选中.类型 === 'SMTP' ? '真实发信' : 选中.类型 === 'WebDAV' ? '上传文件' : '创建日历事件'}
          说明={
            选中.类型 === 'SMTP'
              ? '通过已保存的 SMTP 账号真实投递纯文本邮件；成功后不保留正文缓存。'
              : 选中.类型 === 'WebDAV'
                ? '把本机文件 PUT 到连接器根地址下的相对路径；同名会覆盖。'
                : '向 CalDAV 日历根地址写入 .ics 事件；时间使用本机时区。'
          }
        >
          {选中.类型 === 'SMTP' ? (
            <div className="x-连接器动作表">
              <label><span>收件人</span><input className="x-输入小" value={邮件.收件人} placeholder="name@example.com" onChange={(事件) => 设邮件((旧) => ({ ...旧, 收件人: 事件.target.value }))} /></label>
              <label><span>主题</span><input className="x-输入小" value={邮件.主题} placeholder="邮件主题" onChange={(事件) => 设邮件((旧) => ({ ...旧, 主题: 事件.target.value }))} /></label>
              <label><span>正文</span><textarea className="x-输入小 x-连接器正文" value={邮件.正文} placeholder="纯文本正文" onChange={(事件) => 设邮件((旧) => ({ ...旧, 正文: 事件.target.value }))} /></label>
              <div className="x-行组">
                <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={动作中} onClick={() => void 发信()}>{动作中 ? '发送中…' : '发送邮件'}</button>
              </div>
            </div>
          ) : null}
          {选中.类型 === 'WebDAV' ? (
            <div className="x-连接器动作表">
              <label><span>本地文件</span><div className="x-行组"><input className="x-输入小" value={上传文件} readOnly placeholder="尚未选择" /><button type="button" className="x-按钮 x-小钮" onClick={() => void 选择上传文件()}>选择</button></div></label>
              <label><span>远程文件名</span><input className="x-输入小" value={上传远程名} placeholder="例如 报告.pdf" onChange={(事件) => 设上传远程名(事件.target.value)} /></label>
              <div className="x-行组">
                <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={动作中} onClick={() => void 上传()}>{动作中 ? '上传中…' : '上传'}</button>
              </div>
            </div>
          ) : null}
          {选中.类型 === 'CalDAV' ? (
            <div className="x-连接器动作表">
              <label><span>标题</span><input className="x-输入小" value={日历.标题} placeholder="事件标题" onChange={(事件) => 设日历((旧) => ({ ...旧, 标题: 事件.target.value }))} /></label>
              <div className="x-连接器双列">
                <label><span>开始</span><input className="x-输入小" type="datetime-local" value={日历.开始} onChange={(事件) => 设日历((旧) => ({ ...旧, 开始: 事件.target.value }))} /></label>
                <label><span>结束</span><input className="x-输入小" type="datetime-local" value={日历.结束} onChange={(事件) => 设日历((旧) => ({ ...旧, 结束: 事件.target.value }))} /></label>
              </div>
              <label><span>地点</span><input className="x-输入小" value={日历.地点} placeholder="可选" onChange={(事件) => 设日历((旧) => ({ ...旧, 地点: 事件.target.value }))} /></label>
              <label><span>说明</span><textarea className="x-输入小 x-连接器正文" value={日历.说明} placeholder="可选" onChange={(事件) => 设日历((旧) => ({ ...旧, 说明: 事件.target.value }))} /></label>
              <div className="x-行组">
                <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={动作中} onClick={() => void 建日历()}>{动作中 ? '创建中…' : '创建事件'}</button>
              </div>
            </div>
          ) : null}
          {动作结果 ? <div className="x-连接器提示" data-错={动作结果.ok ? '否' : '是'}>{动作结果.ok ? '成功' : '失败'}：{动作结果.message}{动作结果.地址 ? `（${动作结果.地址}）` : ''}</div> : null}
        </卡>
      ) : null}

      <卡 标题="怎么用" 说明="灵脉是账号中心的最小可用版本；不会代替你登录，也不会在后台改外部数据。">
        <div className="x-连接器说明">
          <p>RSS 与自定义 HTTP 适合公开信息；WebDAV、CalDAV、IMAP、SMTP 需要服务器地址和账号密码。</p>
          <p>密码经 Windows 凭据加密后写入数据根的「连接器」目录，设置页面和 IPC 都不会返回明文。</p>
          <p>同步后，对话里的「检索连接器」工具和专家团只读工具可以直接检索缓存条目。</p>
          <p>IMAP 读取 INBOX 最近 5 封邮件头与正文前 4KB；SMTP 支持 465 隐式 TLS 与 587/25 STARTTLS，并可真实发送纯文本邮件。</p>
          <p>WebDAV 可上传本机文件；CalDAV 可创建 .ics 事件；自定义 HTTP 的请求头支持 Authorization / Cookie。飞书与 Slack 用 App 凭据或 Bot Token 接入，不依赖 OAuth 回调地址。</p>
        </div>
      </卡>

      {编辑 ? (
        <div className="x-ExpertHubMask" role="presentation" onMouseDown={(事件) => { if (事件.target === 事件.currentTarget) 关闭编辑() }}>
          <div className="x-ExpertHubEditor x-连接器编辑" role="dialog" aria-modal="true" aria-labelledby="灵脉编辑标题">
            <header className="x-ExpertHubEditorHead">
              <div>
                <h2 id="灵脉编辑标题">{编辑.id ? '编辑灵脉' : '新建灵脉'}</h2>
                <p>{连接器类型文案(编辑.类型).说明}</p>
              </div>
              <button type="button" className="x-ExpertHubEditorClose" aria-label="关闭灵脉编辑" onClick={关闭编辑}>✕</button>
            </header>
            <div className="x-ExpertHubEditorBody x-连接器表单">
              <div className="x-连接器表单网格">
                <label className="x-团队字段">
                  <span className="x-设置行标题">名称</span>
                  <input
                    className="x-输入小"
                    value={编辑.名称}
                    maxLength={40}
                    placeholder="例如 技术周刊"
                    autoFocus
                    onChange={(事件) => 设编辑({ ...编辑, 名称: 事件.target.value })}
                  />
                  <span className="x-设置行说明">{编辑.名称.length}/40 字</span>
                </label>
                <label className="x-团队字段">
                  <span className="x-设置行标题">类型</span>
                  <select
                    className="x-输入小"
                    value={编辑.类型}
                    onChange={(事件) => {
                      const 类型 = 事件.target.value as 连接器类型
                      设编辑({ ...编辑, 类型 })
                      设测试结果(null)
                    }}
                  >
                    {连接器类型表.map((项) => (
                      <option key={项.值} value={项.值}>{项.标签}</option>
                    ))}
                  </select>
                  <span className="x-设置行说明">{连接器类型文案(编辑.类型).说明}</span>
                </label>
              </div>

              <label className="x-团队字段">
                <span className="x-设置行标题">服务器地址</span>
                <input
                  className="x-输入小"
                  value={编辑.地址}
                  placeholder={连接器类型文案(编辑.类型).地址}
                  onChange={(事件) => 设编辑({ ...编辑, 地址: 事件.target.value })}
                />
                <span className="x-设置行说明">RSS / 网盘 / 日历 / HTTP 填完整 URL；IMAP / SMTP 填 host:端口。</span>
              </label>

              {编辑.类型 !== 'RSS' ? (
                <div className="x-连接器表单网格">
                  <label className="x-团队字段">
                    <span className="x-设置行标题">用户名 / 账号</span>
                    <input
                      className="x-输入小"
                      value={编辑.用户名 || ''}
                      placeholder={连接器类型文案(编辑.类型).账号}
                      onChange={(事件) => 设编辑({ ...编辑, 用户名: 事件.target.value })}
                    />
                    <span className="x-设置行说明">不需要账号时可留空。</span>
                  </label>
                  <label className="x-团队字段">
                    <span className="x-设置行标题">密码 / 应用专用密码</span>
                    <input
                      className="x-输入小"
                      type="password"
                      value={密码}
                      placeholder={编辑.id ? '留空表示不修改已保存密码' : '只保存在本机'}
                      onChange={(事件) => {
                        设密码(事件.target.value)
                        if (事件.target.value) 设清空密码(false)
                      }}
                    />
                    <span className="x-设置行说明">
                      <label className="x-团队开关">
                        <input type="checkbox" checked={清空密码} onChange={(事件) => 设清空密码(事件.target.checked)} />
                        <span>清除已保存密码</span>
                      </label>
                    </span>
                  </label>
                </div>
              ) : null}

              {编辑.类型 === '自定义HTTP' ? (
                <label className="x-团队字段">
                  <span className="x-设置行标题">请求头</span>
                  <textarea
                    className="x-文本域 x-设置文本域"
                    value={请求头}
                    placeholder={'可选。支持 JSON：{"X-Api-Key":"…"}\n或逐行：X-Api-Key: …'}
                    onChange={(事件) => 设请求头(事件.target.value)}
                  />
                  <span className="x-设置行说明">Authorization 与 Cookie 不允许在这里手写，避免把凭据散落到普通参数里。</span>
                </label>
              ) : null}

              <div className="x-连接器表单网格">
                <label className="x-团队字段">
                  <span className="x-设置行标题">同步间隔（分钟）</span>
                  <input
                    className="x-输入小"
                    type="number"
                    min={0}
                    max={1440}
                    value={编辑.同步间隔分钟 ?? 0}
                    onChange={(事件) => 设编辑({ ...编辑, 同步间隔分钟: Math.max(0, Number(事件.target.value) || 0) })}
                  />
                  <span className="x-设置行说明">0 表示只手动同步；大于 0 时应用运行期间按该间隔自动同步。</span>
                </label>
                <label className="x-团队字段">
                  <span className="x-设置行标题">状态</span>
                  <label className="x-团队开关">
                    <input
                      type="checkbox"
                      checked={Boolean(编辑.启用)}
                      onChange={(事件) => 设编辑({ ...编辑, 启用: 事件.target.checked })}
                    />
                    <span>启用；停用后不能手动同步</span>
                  </label>
                </label>
              </div>

              {测试结果 ? (
                <div className="x-连接器测试" data-态={测试结果.ok ? '成功' : '失败'}>
                  <b>{测试结果.ok ? '连接成功' : '连接失败'}</b>
                  <span>{测试结果.message}</span>
                  <small>{测试结果.耗时ms} ms{测试结果.条目数 !== undefined ? ` · ${测试结果.条目数} 条样例` : ''}</small>
                </div>
              ) : null}
            </div>
            <footer className="x-ExpertHubEditorFoot">
              <span />
              <div className="x-ExpertHubEditorButtons">
                <button type="button" className="x-按钮 x-小钮" disabled={测试中 || 保存中} onClick={() => void 测试()}>
                  {测试中 ? '测试中…' : '测试连接'}
                </button>
                <button type="button" className="x-按钮 x-小钮" disabled={保存中} onClick={关闭编辑}>取消</button>
                <button type="button" className="x-按钮 x-小钮" data-主="是" disabled={保存中} onClick={() => void 保存()}>
                  {保存中 ? '保存中…' : '保存'}
                </button>
              </div>
            </footer>
          </div>
        </div>
      ) : null}
    </>
  )
}


