import { useEffect, useState } from 'react'
import { 桥 } from '../../接口/桥接'
import { 确认 } from '../../组件/确认框'
import { 提示 } from '../../组件/提示框'
import { 错误文本 } from '../反馈'
import { 加载失败, 载入占位 } from '../状态块'
import type { 本地工具信息, 本地工具写入, 自改造状态, 改造版本 } from '../../../共享/类型'
import type { 推理后端状态, 兼容服务状态 } from '../../../共享/推理'
import { 卡, 行, 开关钮, 选择框 } from './零件'

/**
 * 设置 → 安全 / 模型页里的三张独立服务卡：本地工具、源码恢复点、推理服务。
 * 从设置窗口拆出，设置窗口只负责排版与导航。
 */
export function 推理服务卡() {
  const [后端, 设后端] = useState<推理后端状态 | null>(null)
  const [服务, 设服务] = useState<兼容服务状态 | null>(null)
  const [错误, 设错误] = useState('')
  const [忙, 设忙] = useState('')
  const [复制态, 设复制态] = useState('')

  const 复制令牌 = async () => {
    if (!服务?.令牌) return
    try {
      await 桥.交互.复制文本(服务.令牌)
      设复制态('已复制到剪贴板')
    } catch {
      设复制态('复制失败，请手动选中令牌')
    }
    window.setTimeout(() => 设复制态(''), 2000)
  }

  const 刷新 = async () => {
    try {
      const [新后端, 新服务] = await Promise.all([桥.推理.后端状态(), 桥.推理.服务状态()])
      设后端(新后端)
      设服务(新服务)
      设错误('')
    } catch (原因) {
      设错误(错误文本(原因))
    }
  }

  useEffect(() => {
    void 刷新()
    const 定时 = window.setInterval(() => {
      void 刷新()
    }, 4000)
    return () => window.clearInterval(定时)
  }, [])

  const 执行 = async (键: string, 动作: () => Promise<unknown>, 成功: string) => {
    if (忙) return
    设忙(键)
    try {
      await 动作()
      await 刷新()
      提示(成功, '成')
    } catch (原因) {
      提示(错误文本(原因), '错')
    } finally {
      设忙('')
    }
  }

  const 后端说明 = 后端?.运行中
    ? `运行中 · 端口 ${后端.端口} · ${后端.模型 || '未加载模型'} · 上下文 ${后端.上下文长度} · GPU 层 ${后端.GPU层数}${
        后端.驻留秒数 ? ` · 已驻留 ${后端.驻留秒数} 秒` : ''
      }`
    : '未运行；首次调用本地模型时会自动拉起。'

  const 服务说明 = 服务?.运行中
    ? `运行中 · ${服务.地址}${服务.需要令牌 ? ' · 需要令牌' : ''}${
        服务.接口.length ? ` · ${服务.接口.join('、')}` : ''
      }`
    : '未开放；开放后可被外部程序按 OpenAI 兼容协议调用。'

  return (
    <卡
      标题="推理服务"
      说明="本机推理后端与兼容接口的实际状态；停掉后本地模型与外部接入都会断开。"
      右={
        <button type="button" className="x-按钮 x-小钮" onClick={() => void 刷新()}>
          刷新状态
        </button>
      }
    >
      {错误 ? <div className="x-设置空">状态读取失败：{错误}</div> : null}
      <行
        标题="本地推理后端"
        说明={后端说明}
        控件={
          <button
            type="button"
            className="x-按钮 x-小钮"
            disabled={Boolean(忙) || !后端}
            onClick={() =>
              void 执行(
                '后端',
                后端?.运行中 ? () => 桥.推理.关掉后端() : () => 桥.推理.拉起后端(),
                后端?.运行中 ? '已关掉推理后端' : '已拉起推理后端'
              )
            }
          >
            {忙 === '后端' ? '处理中…' : 后端?.运行中 ? '关掉后端' : '拉起后端'}
          </button>
        }
      />
      {后端?.错误 ? <行 标题="后端错误" 说明={后端.错误} 控件={<span />} /> : null}
      <行
        标题="OpenAI 兼容接口"
        说明={服务说明}
        控件={
          <button
            type="button"
            className="x-按钮 x-小钮"
            disabled={Boolean(忙) || !服务}
            onClick={() =>
              void 执行(
                '服务',
                服务?.运行中 ? () => 桥.推理.关闭服务() : () => 桥.推理.打开服务(),
                服务?.运行中 ? '已关闭兼容接口' : '已打开兼容接口'
              )
            }
          >
            {忙 === '服务' ? '处理中…' : 服务?.运行中 ? '关闭接口' : '打开接口'}
          </button>
        }
      />
      {服务?.运行中 ? (
        <行
          标题="当前并发"
          说明={`进行中 ${服务.统计.进行中} · 排队 ${服务.统计.排队中} · 上限 ${服务.统计.并发上限}`}
          控件={<span />}
        />
      ) : null}
      <行
        标题="访问令牌"
        说明={
          服务?.令牌
            ? `外部程序接入时放进请求头 Authorization: Bearer ${服务.令牌}；更换后旧令牌立即失效。`
            : '正在生成访问令牌…'
        }
        控件={
          <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {复制态 ? <span className="x-小字">{复制态}</span> : null}
            <button type="button" className="x-按钮 x-小钮" disabled={!服务?.令牌} onClick={() => void 复制令牌()}>
              复制
            </button>
            <button
              type="button"
              className="x-按钮 x-小钮"
              disabled={Boolean(忙) || !服务}
              onClick={() => void 执行('令牌', () => 桥.推理.重置令牌(), '已更换访问令牌')}
            >
              {忙 === '令牌' ? '更换中…' : '更换令牌'}
            </button>
          </span>
        }
      />
    </卡>
  )
}

export function 本地工具卡() {
  const [工具们, 设工具们] = useState<本地工具信息[]>([])
  const [载入中, 设载入中] = useState(true)
  const [错误, 设错误] = useState('')
  const [忙, 设忙] = useState('')
  const [草稿, 设草稿] = useState<本地工具写入 | null>(null)
  const [筛, 设筛] = useState('全部')

  const 刷新 = async () => {
    设载入中(true)
    设错误('')
    try {
      设工具们(await 桥.本地工具.列表())
    } catch (原因) {
      设错误(错误文本(原因))
    } finally {
      设载入中(false)
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  const 执行 = async (键: string, 动作: () => Promise<unknown>, 成功: string) => {
    if (忙) return
    设忙(键)
    try {
      await 动作()
      await 刷新()
      提示(成功, '成')
    } catch (原因) {
      提示(错误文本(原因), '错')
    } finally {
      设忙('')
    }
  }

  const 删除 = async (项: 本地工具信息) => {
    const 确定 = await 确认(`彻底删除本地工具「${项.name}」？`, {
      说明: '会删除源清单、已安装文件与程序绑定，之后需要重新提供源才能再安装。',
      危险: true,
      确认文字: '彻底删除'
    })
    if (!确定) return
    await 执行(`删:${项.id}`, () => 桥.本地工具.删除(项.id), `已彻底删除「${项.name}」`)
  }

  const 保存草稿 = async () => {
    if (!草稿) return
    if (!草稿.name.trim()) {
      提示('工具名称不能为空', '错')
      return
    }
    await 执行(`存:${草稿.id}`, () => 桥.本地工具.保存(草稿), `已保存「${草稿.name}」`)
    设草稿(null)
  }

  return (
    <卡
      标题="本地工具"
      说明="神识内置的工具包，可安装、卸载与启停；变更会立即影响模型可调用的工具清单。"
      可折叠
      默认可={false}
      右={
        <button type="button" className="x-按钮 x-小钮" disabled={载入中} onClick={() => void 刷新()}>
          {载入中 ? '刷新中…' : '刷新'}
        </button>
      }
    >
      {草稿 ? (
        <div className="x-本工编辑">
          <header className="x-本工编辑头">
            <span>编辑「{草稿.name || '未命名'}」</span>
            <button type="button" className="x-按钮 x-小钮" onClick={() => 设草稿(null)}>关闭</button>
          </header>
          <div className="x-本工表单">
            <label>
              <span>名称</span>
              <input className="x-输入小" value={草稿.name} onChange={(事件) => 设草稿({ ...草稿, name: 事件.target.value })} />
            </label>
            <label>
              <span>图标</span>
              <input className="x-输入小" value={草稿.icon || ''} placeholder="一个 emoji" onChange={(事件) => 设草稿({ ...草稿, icon: 事件.target.value })} />
            </label>
            <label className="x-本工表单宽">
              <span>描述</span>
              <input className="x-输入小" value={草稿.description} onChange={(事件) => 设草稿({ ...草稿, description: 事件.target.value })} />
            </label>
            <label className="x-本工表单宽">
              <span>标签</span>
              <input className="x-输入小" value={草稿.tags || ''} placeholder="用逗号分隔，用于检索与分类" onChange={(事件) => 设草稿({ ...草稿, tags: 事件.target.value })} />
            </label>
          </div>
          <footer className="x-本工编辑脚">
            <span className="x-小字">工具 ID：{草稿.id}；工具函数由内置实现决定，不能在这里修改。</span>
            <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙)} onClick={() => void 保存草稿()}>
              {忙 === `存:${草稿.id}` ? '保存中…' : '保存修改'}
            </button>
          </footer>
        </div>
      ) : null}

      {载入中 && !工具们.length ? (
        <载入占位 标题="正在读取本地工具…" 说明="读取已安装与可安装的工具包。" 紧凑 />
      ) : 错误 ? (
        <加载失败 标题="本地工具读取失败" 详情={错误} 重试={() => void 刷新()} 紧凑 />
      ) : 工具们.length === 0 ? (
        <div className="x-设置空">还没有可用的本地工具。</div>
      ) : (
        <>
          <div className="x-本工筛">
            {([
              ['全部', 工具们.length],
              ['运行中', 工具们.filter((项) => 项.installed && 项.enabled).length],
              ['已停用', 工具们.filter((项) => 项.installed && !项.enabled).length],
              ['未安装', 工具们.filter((项) => !项.installed).length]
            ] as Array<[string, number]>).map(([名, 数]) => (
              <button
                key={名}
                type="button"
                data-活={筛 === 名 ? '是' : '否'}
                onClick={() => 设筛(名)}
              >
                {名}
                <i>{数}</i>
              </button>
            ))}
          </div>
          <div className="x-本工列">
            {工具们
              .filter((项) => {
                if (筛 === '运行中') return 项.installed && 项.enabled
                if (筛 === '已停用') return 项.installed && !项.enabled
                if (筛 === '未安装') return !项.installed
                return true
              })
              .map((项) => {
                const 态 = !项.installed ? '未安装' : 项.enabled ? '运行中' : '已停用'
                return (
                  <article key={项.id} className="x-本工" data-态={态}>
                    <header className="x-本工头">
                      <span className="x-本工图标" aria-hidden="true">{项.icon || '🔧'}</span>
                      <span className="x-本工名">{项.name}</span>
                      <span className="x-本工态" data-态={态}>{态}</span>
                      {项.installed ? (
                        <开关钮
                          开={项.enabled}
                          改={(值) =>
                            void 执行(
                              `启:${项.id}`,
                              () => 桥.本地工具.启用(项.id, 值),
                              值 ? `已启用「${项.name}」` : `已停用「${项.name}」`
                            )
                          }
                        />
                      ) : null}
                    </header>
                    <p className="x-本工说">{项.description || '没有描述'}</p>
                    {项.tags ? (
                      <div className="x-本工签">
                        {项.tags.split(/[,，]/).filter(Boolean).slice(0, 6).map((标) => (
                          <span key={标.trim()}>{标.trim()}</span>
                        ))}
                      </div>
                    ) : null}
                    <div className="x-本工函">
                      <span className="x-本工函标">工具函数</span>
                      {项.tools.length ? (
                        <>
                          {项.tools.slice(0, 4).map((函) => (
                            <code key={函}>{函}</code>
                          ))}
                          {项.tools.length > 4 ? <em>+{项.tools.length - 4}</em> : null}
                        </>
                      ) : (
                        <span className="x-小字">无</span>
                      )}
                    </div>
                    <footer className="x-本工脚">
                      <button
                        type="button"
                        className="x-按钮 x-小钮"
                        disabled={Boolean(忙)}
                        onClick={() =>
                          void 执行(
                            `装:${项.id}`,
                            项.installed ? () => 桥.本地工具.卸载(项.id) : () => 桥.本地工具.安装(项.id),
                            项.installed ? `已卸载「${项.name}」` : `已安装「${项.name}」`
                          )
                        }
                      >
                        {忙 === `装:${项.id}` ? '处理中…' : 项.installed ? '卸载' : '安装'}
                      </button>
                      <button
                        type="button"
                        className="x-按钮 x-小钮"
                        onClick={() => 设草稿({ id: 项.id, name: 项.name, description: 项.description, tags: 项.tags, icon: 项.icon })}
                      >
                        编辑
                      </button>
                      <button type="button" className="x-按钮 x-小钮" data-危="是" disabled={Boolean(忙)} onClick={() => void 删除(项)}>
                        删除
                      </button>
                    </footer>
                  </article>
                )
              })}
          </div>
        </>
      )}
    </卡>
  )
}

/** 自改造：把后端已有的版本快照、校验与回滚能力暴露出来，解决"改坏了怎么办" */
export function 自改造卡() {
  const [态, 设态] = useState<自改造状态 | null>(null)
  const [原因, 设原因] = useState('')
  const [载入中, 设载入中] = useState(true)
  const [错误, 设错误] = useState('')
  const [忙, 设忙] = useState('')

  const 刷新 = async () => {
    设载入中(true)
    设错误('')
    try {
      设态(await 桥.自改造.状态())
    } catch (问题) {
      设错误(错误文本(问题))
    } finally {
      设载入中(false)
    }
  }

  useEffect(() => {
    void 刷新()
  }, [])

  const 创建 = async () => {
    if (忙) return
    const 说明 = 原因.trim() || '手动创建恢复点'
    设忙('创建')
    try {
      await 桥.自改造.创建(说明)
      await 刷新()
      设原因('')
      提示(`已创建恢复点：${说明}`, '成')
    } catch (问题) {
      提示(错误文本(问题), '错')
    } finally {
      设忙('')
    }
  }

  const 校验 = async (版本: 改造版本) => {
    if (忙) return
    设忙(`验:${版本.id}`)
    try {
      const 结果 = (await 桥.自改造.校验(版本.id)) as { ok?: boolean; message?: string } | undefined
      const 文案 = 结果?.message || (结果?.ok === false ? '校验未通过' : '校验通过')
      await 刷新()
      提示(文案, 结果?.ok === false ? '错' : '成')
    } catch (问题) {
      提示(错误文本(问题), '错')
    } finally {
      设忙('')
    }
  }

  const 回滚 = async (版本: 改造版本) => {
    if (忙) return
    const 时间 = new Date(版本.createdAt).toLocaleString()
    const 确定 = await 确认(`回滚到 ${时间} 的恢复点？`, {
      说明: `原因：${版本.reason}。会重写 ${版本.files.length} 个源码文件${
        版本.addedFiles.length ? `、删除 ${版本.addedFiles.length} 个新增文件` : ''
      }，当前未快照的改动会丢失。`,
      危险: true,
      确认文字: '确认回滚'
    })
    if (!确定) return
    设忙(`回:${版本.id}`)
    try {
      await 桥.自改造.回滚(版本.id)
      await 刷新()
      提示('回滚完成', '成')
    } catch (问题) {
      提示(错误文本(问题), '错')
    } finally {
      设忙('')
    }
  }

  return (
    <卡
      标题="源码恢复点"
      说明="每次改动源码前会自动留快照；这里可以补建恢复点、校验快照完整性并一键回滚。"
      可折叠
      默认可={false}
      右={
        <button type="button" className="x-按钮 x-小钮" disabled={载入中} onClick={() => void 刷新()}>
          {载入中 ? '刷新中…' : '刷新'}
        </button>
      }
    >
      {载入中 && !态 ? (
        <载入占位 标题="正在读取自改造状态…" 说明="读取源码目录、版本清单与完整性。" 紧凑 />
      ) : 错误 ? (
        <加载失败 标题="自改造状态读取失败" 详情={错误} 重试={() => void 刷新()} 紧凑 />
      ) : 态 ? (
        <>
          <行
            标题="当前状态"
            说明={`${态.enabled ? '已允许自我改造' : '自我改造已关闭'} · 源码目录：${态.sourceDir || '未配置'}${
              态.activeVersion ? ` · 进行中版本：${态.activeVersion}` : ''
            }`}
            控件={<span />}
          />
          {态.unavailableReason ? <行 标题="不可用原因" 说明={态.unavailableReason} 控件={<span />} /> : null}
          <行
            标题="手动创建恢复点"
            说明="先用一句话说明这次要改什么，回滚时能认出对应版本。"
            控件={
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  className="x-输入小 x-设置输入"
                  placeholder="例如：调整工具权限校验"
                  value={原因}
                  maxLength={80}
                  onChange={(事件) => 设原因(事件.target.value)}
                />
                <button type="button" className="x-按钮 x-小钮" disabled={Boolean(忙) || !态.available} onClick={() => void 创建()}>
                  {忙 === '创建' ? '创建中…' : '创建'}
                </button>
              </span>
            }
          />
          {态.versions.length === 0 ? (
            <div className="x-设置空">还没有恢复点。</div>
          ) : (
            <div className="x-授权列表">
              {态.versions.map((版本) => (
                <div key={版本.id} className="x-授权行">
                  <div>
                    <span className="x-设置行标题">
                      {new Date(版本.createdAt).toLocaleString()} · {版本.reason}
                    </span>
                    <span className="x-设置行说明">
                      {版本.status} · {版本.files.length} 个文件
                      {版本.addedFiles.length ? ` · 新增 ${版本.addedFiles.length}` : ''}
                      {版本.差异 ? ` · 差异 +${版本.差异.新增行}/-${版本.差异.删除行}` : ''}
                      {版本.完整性 ? ` · ${版本.完整性}` : ''}
                      {版本.存储 ? ` · ${版本.存储}` : ''}
                    </span>
                    {版本.message ? <span className="x-设置行说明">{版本.message}</span> : null}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="x-按钮 x-小钮"
                      disabled={Boolean(忙)}
                      onClick={() => void 校验(版本)}
                    >
                      {忙 === `验:${版本.id}` ? '校验中…' : '校验'}
                    </button>
                    <button
                      type="button"
                      className="x-按钮 x-小钮"
                      disabled={Boolean(忙) || !态.available || 版本.status === '已回滚'}
                      onClick={() => void 回滚(版本)}
                    >
                      {忙 === `回:${版本.id}` ? '回滚中…' : '回滚'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : null}
    </卡>
  )
}
