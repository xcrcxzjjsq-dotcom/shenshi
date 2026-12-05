import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { 定时任务, 定时重复, 定时能力, 定时运行记录 } from '../../共享/类型'
import { 错误文本 } from './反馈'

interface 定时任务面板属性 {
  打开: boolean
  on关闭: () => void
  on变更: () => Promise<void>
  常驻运行中: boolean
}

interface 草稿 {
  id: string
  标题: string
  提示词: string
  重复: 定时重复
  时间: string
  星期: number
  日期: number
  一次时间: number
  能力: 定时能力
  权限档: 定时任务['权限档']
  启用: boolean
}

const 重复们: 定时重复[] = ['一次', '每天', '每周', '每月']
const 能力们: 定时能力[] = ['对话', '只读', '标准', '高权限']
const 权限档们: Array<{ 值: 定时任务['权限档']; 名: string }> = [
  { 值: '', 名: '跟随全局门槛' },
  { 值: '始终', 名: '手动审批（只跑只读工具）' },
  { 值: '按需', 名: '自动审批（排除删除与命令）' },
  { 值: '全部', 名: '完全访问（放开路径，仍守硬阻断）' },
  { 值: 'ROOT', 名: 'ROOT（任何操作，硬阻断也不拦）' }
]
const 星期名 = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']

function 补零(值: number): string {
  return String(值).padStart(2, '0')
}

function 本地输入(时间戳: number): string {
  const 值 = 时间戳 > 0 ? new Date(时间戳) : new Date(Date.now() + 60 * 60 * 1000)
  return `${值.getFullYear()}-${补零(值.getMonth() + 1)}-${补零(值.getDate())}T${补零(值.getHours())}:${补零(值.getMinutes())}`
}

function 读输入(文本: string): number {
  const 值 = new Date(文本).getTime()
  return Number.isFinite(值) ? 值 : 0
}

function 新草稿(): 草稿 {
  return {
    id: '',
    标题: '',
    提示词: '',
    重复: '每天',
    时间: '09:00',
    星期: 1,
    日期: 1,
    一次时间: Date.now() + 60 * 60 * 1000,
    能力: '只读',
    权限档: '',
    启用: true
  }
}

function 来自任务(任务: 定时任务): 草稿 {
  return {
    id: 任务.id,
    标题: 任务.标题,
    提示词: 任务.提示词,
    重复: 任务.重复,
    时间: 任务.时间 || '09:00',
    星期: 任务.星期 || 1,
    日期: 任务.日期 || 1,
    一次时间: 任务.一次时间 || Date.now() + 60 * 60 * 1000,
    能力: 任务.能力,
    权限档: 任务.权限档 || '',
    启用: 任务.启用
  }
}

function 取时间(时间戳: number): string {
  if (!时间戳) return '未排期'
  const 值 = new Date(时间戳)
  return `${补零(值.getMonth() + 1)}-${补零(值.getDate())} ${补零(值.getHours())}:${补零(值.getMinutes())}`
}

function 规则(任务: 定时任务): string {
  if (任务.重复 === '一次') return `一次 · ${取时间(任务.一次时间)}`
  if (任务.重复 === '每周') return `每周${星期名[任务.星期] || ''} · ${任务.时间}`
  if (任务.重复 === '每月') {
    const 短月提示 = 任务.日期 > 28 ? '（短月按当月最后一天）' : ''
    return `每月 ${任务.日期} 日${短月提示} · ${任务.时间}`
  }
  return `每天 · ${任务.时间}`
}

const 状态色: Record<string, '在线' | '离线' | '警告'> = {
  成功: '在线',
  失败: '警告',
  运行中: '在线',
  未运行: '离线'
}

/** 标准/高权限在无人值守执行时会自动批准工具确认，必须在能力选择处写明 */
const 能力风险: Partial<Record<定时能力, string>> = {
  标准: '无人值守执行：到点后会自动批准标准工具的确认（含文件写入、覆盖、删除和命令），只拒绝自我改造类操作。',
  高权限:
    '无人值守执行：到点后会自动批准标准与高权限工具的确认（含安装目录写入、覆盖、删除、命令和桌面操作），只拒绝自我改造类操作。'
}

export function 定时任务面板(属性: 定时任务面板属性) {
  const [任务们, 设任务们] = useState<定时任务[]>([])
  const [草稿, 设草稿] = useState<草稿>(新草稿())
  const [载入中, 设载入中] = useState(false)
  const [保存中, 设保存中] = useState(false)
  const [操作中, 设操作中] = useState('')
  const [提示, 设提示] = useState('')
  const [重读键, 设重读键] = useState(0)
  const [待删除, 设待删除] = useState('')
  const [运行记录, 设运行记录] = useState<定时运行记录[]>([])

  const 刷新运行记录 = async (任务id?: string) => {
    if (!任务id) {
      设运行记录([])
      return
    }
    try {
      设运行记录(await window.小M.定时.运行记录(任务id, 8))
    } catch {
      设运行记录([])
    }
  }

  const 刷新 = async (选中?: string, 保留草稿 = false) => {
    const 概览 = await window.小M.定时.概览()
    设任务们(概览.列表)
    const 目标 =
      概览.列表.find((项) => 项.id === 选中) ||
      概览.列表.find((项) => 项.id === 草稿.id) ||
      概览.列表[0]
    // 切换别的任务开关时只刷新列表，不重置用户正在编辑的草稿
    if (!保留草稿) {
      if (目标) 设草稿(来自任务(目标))
      else 设草稿(新草稿())
    }
    await 刷新运行记录(目标?.id)
    await 属性.on变更()
  }

  useEffect(() => {
    if (!属性.打开) return
    let 有效 = true
    设载入中(true)
    设提示('')
    设待删除('')
    void (async () => {
      try {
        const 概览 = await window.小M.定时.概览()
        if (!有效) return
        设任务们(概览.列表)
        if (概览.列表[0]) {
          设草稿(来自任务(概览.列表[0]))
          await 刷新运行记录(概览.列表[0].id)
        } else {
          设草稿(新草稿())
          设运行记录([])
        }
      } catch (错误) {
        设提示(`读取任务失败：${错误文本(错误)}`)
      } finally {
        if (有效) 设载入中(false)
      }
    })()
    return () => {
      有效 = false
    }
    // 草稿只在打开时初始化，故意不随草稿变化重跑
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [属性.打开, 重读键])

  if (!属性.打开) return null

  const 保存 = async () => {
    const 标题 = 草稿.标题.trim()
    const 提示词 = 草稿.提示词.trim()
    if (!标题) {
      设提示('标题不能为空')
      return
    }
    if (!提示词) {
      设提示('要执行的内容不能为空')
      return
    }
    if (草稿.重复 === '一次' && 草稿.一次时间 <= Date.now()) {
      设提示('一次性任务的执行时间必须晚于当前时间')
      return
    }
    设保存中(true)
    设提示('正在保存…')
    try {
      const 新任务 = await window.小M.定时.保存({
        ...(草稿.id ? { id: 草稿.id } : {}),
        标题,
        提示词,
        重复: 草稿.重复,
        时间: 草稿.时间 || '09:00',
        星期: 草稿.星期,
        日期: 草稿.日期,
        一次时间: 草稿.一次时间,
        能力: 草稿.能力,
        权限档: 草稿.权限档,
        启用: 草稿.启用
      })
      设草稿(来自任务(新任务))
      设提示('已保存，正在同步后台执行…')
      const 同步 = await window.小M.定时.同步(新任务.id)
      const 消息 = 同步.ok ? `已保存：${同步.message}` : `已保存；后台登记结果：${同步.message}`
      await 刷新(新任务.id)
      设提示(消息)
    } catch (错误) {
      设提示(`保存失败：${错误文本(错误)}`)
    } finally {
      设保存中(false)
    }
  }

  const 切换启用 = async (任务: 定时任务) => {
    设操作中(任务.id)
    设提示('正在更新启用状态…')
    try {
      // 只提交启用状态，避免用列表快照覆盖用户正在编辑的标题/提示词等字段
      const 新任务 = await window.小M.定时.保存({ id: 任务.id, 启用: !任务.启用 })
      const 同步 = await window.小M.定时.同步(新任务.id)
      if (草稿.id === 任务.id) 设草稿((当前) => ({ ...当前, 启用: 新任务.启用 }))
      const 消息 =
        同步.ok
          ? `${新任务.启用 ? '已启用' : '已停用'}：${新任务.标题}`
          : `${新任务.启用 ? '已启用' : '已停用'}；后台登记结果：${同步.message}`
      await 刷新(新任务.id, true)
      设提示(消息)
    } catch (错误) {
      设提示(`更新失败：${错误文本(错误)}`)
    } finally {
      设操作中('')
    }
  }

  const 立即运行 = async (任务id = 草稿.id) => {
    if (!任务id) {
      设提示('先保存这条任务，再立即运行')
      return
    }
    设操作中(任务id)
    设提示('正在运行；这会真实调用当前模型，可能需要一会儿…')
    try {
      const 结果 = (await window.小M.定时.立即运行(任务id)) as {
        ok: boolean
        message: string
        会话id?: string
      }
      const 消息 = 结果.message + (结果.会话id ? '（已新建一次运行会话）' : '')
      await 刷新(任务id)
      设提示(消息)
    } catch (错误) {
      设提示(`运行失败：${错误文本(错误)}`)
    } finally {
      设操作中('')
    }
  }

  const 删除 = async () => {
    if (!草稿.id) return
    if (待删除 !== 草稿.id) {
      设待删除(草稿.id)
      设提示('再点一次「确认删除」才会删除这条任务')
      return
    }
    设保存中(true)
    设提示('正在删除…')
    try {
      const 结果 = await window.小M.定时.删除(草稿.id)
      设待删除('')
      await 刷新()
      设提示(结果.message)
    } catch (错误) {
      设提示(`删除失败：${错误文本(错误)}`)
    } finally {
      设保存中(false)
    }
  }

  const 忙碌 = 保存中 || Boolean(操作中)
  const 上次任务 = 任务们.find((项) => 项.id === 草稿.id)

  return createPortal(
    <div className="x-定时遮罩" onClick={属性.on关闭}>
      <div
        className="x-定时面板"
        role="dialog"
        aria-modal="true"
        aria-label="定时任务管理"
        onClick={(事件) => 事件.stopPropagation()}
      >
        <div className="x-定时头">
          <div>
            <div className="x-定时题">定时任务</div>
            <div className="x-小字">
              保存即写入本机任务表，并尝试登记后台执行；失败会如实显示，不会假装排期成功。
            </div>
          </div>
          <div className="x-定时头钮">
            <button
              type="button"
              className="x-按钮"
              disabled={忙碌}
              onClick={() => {
                设草稿(新草稿())
                设待删除('')
                设运行记录([])
                设提示('正在填写新任务')
              }}
            >
              新建
            </button>
            <button type="button" className="x-按钮" onClick={属性.on关闭}>
              关闭
            </button>
          </div>
        </div>

        <div className="x-定时主体">
          <aside className="x-定时左">
            <div className="x-定时列表">
              {任务们.map((任务) => (
                <div
                  key={任务.id}
                  className="x-定时条目"
                  data-选={任务.id === 草稿.id ? '是' : '否'}
                  onClick={() => {
                    设草稿(来自任务(任务))
                    设待删除('')
                    设提示('')
                    void 刷新运行记录(任务.id)
                  }}
                >
                  <div className="x-定时条目头">
                    <span className="x-定时条目名" title={任务.标题}>
                      {任务.标题}
                    </span>
                    <button
                      type="button"
                      className="x-开关"
                      data-开={任务.启用 ? '是' : '否'}
                      aria-label={`${任务.标题} 启用`}
                      disabled={忙碌 || 任务.上次状态 === '运行中'}
                      onClick={(事件) => {
                        事件.stopPropagation()
                        void 切换启用(任务)
                      }}
                    />
                  </div>
                  <div className="x-定时条目下">
                    <span>{规则(任务)}</span>
                    <span className="x-定时条目态" data-态={状态色[任务.上次状态] || '离线'}>
                      {任务.上次状态}
                    </span>
                  </div>
                  <div className="x-定时条目下">
                    <span>{任务.启用 ? `下次 ${取时间(任务.下次运行)}` : '已停用'}</span>
                    <span>{任务.运行次数} 次</span>
                  </div>
                </div>
              ))}
              {!任务们.length && !载入中 && !提示.startsWith('读取任务失败') ? <div className="x-小字">还没有定时任务。点右上角「新建」。</div> : null}
              {载入中 ? <div className="x-小字">读取中…</div> : null}
            </div>
            <div className="x-小字">
              共 {任务们.length} 条 · 启用 {任务们.filter((项) => 项.启用).length} 条
              {属性.常驻运行中 ? ' · 常驻在跑' : ' · 常驻未运行'}
            </div>
          </aside>

          <main className="x-定时右">
            <div className="x-定时编辑头">
              <span className="x-字段值">{草稿.id ? '编辑任务' : '新建任务'}</span>
              {上次任务 ? (
                <span className="x-定时条目态" data-态={状态色[上次任务.上次状态] || '离线'}>
                  {上次任务.上次状态}
                </span>
              ) : null}
            </div>

            <label className="x-定时字段">
              <span className="x-字段名">标题</span>
              <input
                className="x-输入小"
                value={草稿.标题}
                maxLength={80}
                placeholder="例如：晨间简报"
                onChange={(事件) => 设草稿({ ...草稿, 标题: 事件.target.value })}
              />
            </label>

            <label className="x-定时字段">
              <span className="x-字段名">要执行的内容</span>
              <textarea
                className="x-文本域 x-定时提示词"
                value={草稿.提示词}
                maxLength={4000}
                placeholder="写给模型的具体任务；到点后会用当前模型和选定能力执行"
                onChange={(事件) => 设草稿({ ...草稿, 提示词: 事件.target.value })}
              />
            </label>

            <div className="x-定时两列">
              <label className="x-定时字段">
                <span className="x-字段名">重复</span>
                <select
                  className="x-下拉小"
                  value={草稿.重复}
                  onChange={(事件) => {
                    const 重复 = 事件.target.value as 定时重复
                    设草稿({
                      ...草稿,
                      重复,
                      时间: 草稿.时间 || '09:00',
                      一次时间: 草稿.一次时间 || Date.now() + 60 * 60 * 1000
                    })
                  }}
                >
                  {重复们.map((项) => (
                    <option key={项} value={项}>
                      {项}
                    </option>
                  ))}
                </select>
              </label>

              <label className="x-定时字段">
                <span className="x-字段名">能力</span>
                <select
                  className="x-下拉小"
                  value={草稿.能力}
                  onChange={(事件) => 设草稿({ ...草稿, 能力: 事件.target.value as 定时能力 })}
                >
                  {能力们.map((项) => (
                    <option key={项} value={项}>
                      {项}
                    </option>
                  ))}
                </select>
                {能力风险[草稿.能力] ? (
                  <div className="x-小字" data-危="是">
                    {能力风险[草稿.能力]}
                  </div>
                ) : null}
              </label>
            </div>

            <label className="x-定时字段">
              <span className="x-字段名">执行门槛</span>
              <select
                className="x-下拉小"
                value={草稿.权限档}
                onChange={(事件) => 设草稿({ ...草稿, 权限档: 事件.target.value as 定时任务['权限档'] })}
              >
                {权限档们.map((项) => (
                  <option key={项.名} value={项.值}>
                    {项.名}
                  </option>
                ))}
              </select>
              <div className="x-小字" data-危={草稿.权限档 === '全部' || 草稿.权限档 === 'ROOT' ? '是' : undefined}>
                只影响这一个任务；到点无人值守执行时按这里选的档位放行工具，不写权限就跟随全局门槛。
              </div>
            </label>

            {草稿.重复 === '一次' ? (
              <label className="x-定时字段">
                <span className="x-字段名">执行时间</span>
                <input
                  className="x-输入小"
                  type="datetime-local"
                  value={本地输入(草稿.一次时间)}
                  onChange={(事件) => 设草稿({ ...草稿, 一次时间: 读输入(事件.target.value) })}
                />
              </label>
            ) : (
              <div className="x-定时两列">
                <label className="x-定时字段">
                  <span className="x-字段名">时间</span>
                  <input
                    className="x-输入小"
                    type="time"
                    value={草稿.时间}
                    onChange={(事件) => 设草稿({ ...草稿, 时间: 事件.target.value })}
                  />
                </label>
                {草稿.重复 === '每周' ? (
                  <label className="x-定时字段">
                    <span className="x-字段名">星期</span>
                    <select
                      className="x-下拉小"
                      value={草稿.星期}
                      onChange={(事件) => 设草稿({ ...草稿, 星期: Number(事件.target.value) })}
                    >
                      {[1, 2, 3, 4, 5, 6, 7].map((项) => (
                        <option key={项} value={项}>
                          {星期名[项]}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {草稿.重复 === '每月' ? (
                  <label className="x-定时字段">
                    <span className="x-字段名">日期</span>
                    <select
                      className="x-下拉小"
                      value={草稿.日期}
                      onChange={(事件) => 设草稿({ ...草稿, 日期: Number(事件.target.value) })}
                    >
                      {Array.from({ length: 31 }, (_, 序) => 序 + 1).map((项) => (
                        <option key={项} value={项}>
                          {项} 日
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
            )}
            <div className="x-小字">
              {草稿.重复 === '一次'
                ? '只执行一次；执行时间必须晚于现在。'
                : `按本机时区执行；保存后会自动算下一次：${
                    草稿.重复 === '每天'
                      ? `每天 ${草稿.时间}`
                      : 草稿.重复 === '每周'
                        ? `每周${星期名[草稿.星期]} ${草稿.时间}`
                        : `每月 ${草稿.日期} 日 ${草稿.时间}`
                  }`}
            </div>

            <div className="x-开关行">
              <div>
                <div className="x-字段值">启用</div>
                <div className="x-小字">停用后不再排下次运行，已有的后台计划会在保存时清理</div>
              </div>
              <button
                type="button"
                className="x-开关"
                data-开={草稿.启用 ? '是' : '否'}
                aria-label="任务启用"
                onClick={() => 设草稿({ ...草稿, 启用: !草稿.启用 })}
              />
            </div>

            {上次任务 ? (
              <div className="x-定时上次">
                <div className="x-定时上次头">
                  <span>上次运行 {上次任务.上次运行 ? 取时间(上次任务.上次运行) : '从未'}</span>
                  <span>
                    {上次任务.运行次数} 次 · 失败 {上次任务.失败次数} 次
                  </span>
                </div>
                <div className="x-定时上次果">{上次任务.上次结果 || '还没有运行结果。'}</div>
                {上次任务.上次状态 === '失败' ? (
                  <button
                    type="button"
                    className="x-按钮 x-小钮"
                    disabled={忙碌}
                    onClick={() => void 立即运行(上次任务.id)}
                  >
                    重跑失败任务
                  </button>
                ) : null}
                {上次任务.启用 ? <div className="x-小字">下次 {取时间(上次任务.下次运行)}</div> : null}
              </div>
            ) : null}

            {上次任务 ? (
              <div className="x-定时上次">
                <div className="x-定时上次头">
                  <span>运行记录 {运行记录.length} 条</span>
                  <span>只保留最近 100 条</span>
                </div>
                {运行记录.length === 0 ? (
                  <div className="x-小字">还没有运行记录；自动执行或点「立即运行」后在这里留下详情。</div>
                ) : (
                  <div className="x-运行列">
                    {运行记录.map((项) => (
                      <div className="x-运行行" key={项.id}>
                        <span className="x-运行名">
                          {项.状态} · {项.来源}
                        </span>
                        <span className="x-运行值">
                          {取时间(项.时间)} · {(项.耗时毫秒 / 1000).toFixed(1)}s
                        </span>
                        {项.状态 === '失败' ? (
                          <button
                            type="button"
                            className="x-按钮 x-小钮"
                            disabled={忙碌}
                            onClick={() => void 立即运行(上次任务.id)}
                          >
                            重跑
                          </button>
                        ) : null}
                      </div>
                    ))}
                    {运行记录.map((项) =>
                      项.摘要 ? (
                        <div className="x-运行细" key={`${项.id}_摘要`}>
                          {项.摘要}
                        </div>
                      ) : null
                    )}
                  </div>
                )}
              </div>
            ) : null}

            <div className="x-定时提示" data-态={/失败|错误|不能为空|必须|不可用|无法/.test(提示) ? '错' : '成'} aria-live="polite">
              <span>{提示 || '编辑后点保存；保存会尝试登记后台执行。'}</span>
              {提示.startsWith('读取任务失败') ? (
                <button type="button" className="x-按钮 x-小钮" onClick={() => 设重读键((旧) => 旧 + 1)}>
                  重试
                </button>
              ) : null}
            </div>

            <div className="x-定时脚">
              <div className="x-定时脚左">
                {草稿.id ? (
                  <button
                    type="button"
                    className="x-按钮"
                    data-危="是"
                    disabled={保存中}
                    onClick={() => void 删除()}
                  >
                    {待删除 === 草稿.id ? '确认删除' : '删除'}
                  </button>
                ) : null}
              </div>
              <div className="x-定时脚右">
                {草稿.id ? (
                  <button type="button" className="x-按钮" disabled={忙碌} onClick={() => void 立即运行()}>
                    {操作中 === 草稿.id ? '运行中…' : '立即运行'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="x-按钮"
                  data-主="是"
                  disabled={忙碌}
                  onClick={() => void 保存()}
                >
                  {保存中 ? '保存中…' : '保存'}
                </button>
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>,
    document.documentElement,
  )
}
