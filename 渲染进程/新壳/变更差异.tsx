import { Fragment, useEffect, useMemo, useState } from 'react'
import type { 任务变更块结果, 任务变更文件 } from '../../共享/类型'
import { 计算文本差异, 划分差异块, 文本差异为文本 } from '../../共享/文本差异'
import type { 文本差异, 文本差异行, 文本差异块 } from '../../共享/文本差异'

export type 变更差异模式 = '统一' | '并排'

interface 变更文件属性 {
  项: 任务变更文件
  差异模式: 变更差异模式
  撤销中: boolean
  on编辑: () => void
  on撤销: () => void
  on复制: (文本: string, 标签: string) => void
  on拒绝块: (块序号们: number[], 期望后哈希: string) => Promise<任务变更块结果>
}

type 显示段 =
  | { 类型: '行'; 序: number; 行: 文本差异行 }
  | { 类型: '折叠'; 键: number; 数量: number }

function 拆原始行(内容: string | null): string[] {
  if (内容 === null) return []
  const 行 = 内容.replace(/\r\n?/g, '\n').split('\n')
  if (行.length > 0 && 行[行.length - 1] === '') 行.pop()
  return 行.slice(0, 1200)
}

function 行数(内容: string | null): number {
  if (内容 === null) return 0
  const 规整 = 内容.replace(/\r\n?/g, '\n')
  if (!规整) return 0
  return 规整.split('\n').length - (规整.endsWith('\n') ? 1 : 0)
}

function 大小(值: number | null): string {
  if (值 === null) return '—'
  if (值 < 1024) return `${值} B`
  if (值 < 1024 * 1024) return `${(值 / 1024).toFixed(1)} KB`
  return `${(值 / 1024 / 1024).toFixed(1)} MB`
}

/** 折叠长段未变化上下文，只保留两端各 3 行；其余行通过按钮展开。 */
function 构造显示段(行: 文本差异行[], 已展开: Set<number>): 显示段[] {
  const 段们: 显示段[] = []
  let 序 = 0
  while (序 < 行.length) {
    if (行[序].类型 !== '上下文') {
      段们.push({ 类型: '行', 序, 行: 行[序] })
      序 += 1
      continue
    }
    const 起 = 序
    while (序 < 行.length && 行[序].类型 === '上下文') 序 += 1
    const 数量 = 序 - 起
    if (数量 <= 6 || 已展开.has(起)) {
      for (let 内 = 起; 内 < 序; 内 += 1) 段们.push({ 类型: '行', 序: 内, 行: 行[内] })
      continue
    }
    for (let 内 = 起; 内 < 起 + 3; 内 += 1) 段们.push({ 类型: '行', 序: 内, 行: 行[内] })
    段们.push({ 类型: '折叠', 键: 起, 数量: 数量 - 6 })
    for (let 内 = 序 - 3; 内 < 序; 内 += 1) 段们.push({ 类型: '行', 序: 内, 行: 行[内] })
  }
  return 段们
}

function 块范围(块: 文本差异块): string {
  const 旧 = 块.旧行数 > 0 ? `${块.旧起 ?? 0},${块.旧行数}` : '0,0'
  const 新 = 块.新行数 > 0 ? `${块.新起 ?? 0},${块.新行数}` : '0,0'
  return `@@ -${旧} +${新} @@`
}

/** 代码变更里的单文件卡：摘要始终显示前后行数，展开后才计算行级 diff。 */
export function 变更文件({ 项, 差异模式, 撤销中, on编辑, on撤销, on复制, on拒绝块 }: 变更文件属性) {
  const [展开, 设展开] = useState(false)
  const [展开上下文, 设展开上下文] = useState<Set<number>>(() => new Set())
  const [拒绝块们, 设拒绝块们] = useState<Set<number>>(() => new Set())
  const [应用中, 设应用中] = useState(false)
  const [块操作错误, 设块操作错误] = useState('')
  useEffect(() => {
    设展开上下文(new Set())
    设拒绝块们(new Set())
    设块操作错误('')
  }, [项.相对路径, 项.后哈希])
  const 旧行数 = 行数(项.前内容)
  const 新行数 = 行数(项.后内容)
  const 差异 = useMemo(
    () => (展开 && !项.二进制 ? 计算文本差异(项.前内容, 项.后内容) : null),
    [展开, 项.二进制, 项.前内容, 项.后内容]
  )
  const 差异块们 = useMemo(() => (差异 ? 划分差异块(差异.行) : []), [差异])
  const 块首 = useMemo(() => {
    const 表 = new Map<number, 文本差异块>()
    for (const 块 of 差异块们) 表.set(块.行索引起, 块)
    return 表
  }, [差异块们])
  const 显示段们 = useMemo(
    () => (差异 ? 构造显示段(差异.行, 展开上下文) : []),
    [差异, 展开上下文]
  )
  const 可拒绝块 = Boolean(
    差异 &&
    !差异.截断 &&
    项.后哈希 &&
    项.类型 !== '删除' &&
    (项.类型 === '新增' ? 项.后内容 !== null : 项.前内容 !== null && 项.后内容 !== null)
  )

  function 标记保留(块序号: number): void {
    设拒绝块们((旧) => {
      if (!旧.has(块序号)) return 旧
      const 新 = new Set(旧)
      新.delete(块序号)
      return 新
    })
  }

  function 标记拒绝(块序号: number): void {
    设拒绝块们((旧) => {
      if (旧.has(块序号)) return 旧
      const 新 = new Set(旧)
      新.add(块序号)
      return 新
    })
  }

  function 全选拒绝(): void {
    设拒绝块们(new Set(差异块们.map((块) => 块.序号)))
  }

  function 清空选择(): void {
    设拒绝块们(new Set())
  }

  async function 应用拒绝(): Promise<void> {
    if (!项.后哈希) {
      设块操作错误('缺少文件校验值，请刷新变更列表后再试')
      return
    }
    if (拒绝块们.size === 0) return
    设块操作错误('')
    设应用中(true)
    try {
      const 结果 = await on拒绝块([...拒绝块们].sort((甲, 乙) => 甲 - 乙), 项.后哈希)
      if (!结果.ok) 设块操作错误(结果.message || '应用拒绝失败')
    } catch (错误) {
      设块操作错误(`应用拒绝失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
    } finally {
      设应用中(false)
    }
  }

  function 切换上下文(键: number): void {
    设展开上下文((旧) => {
      const 新 = new Set(旧)
      if (新.has(键)) 新.delete(键)
      else 新.add(键)
      return 新
    })
  }

  return (
    <details
      className="x-变更加-新"
      data-类={项.类型}
      onToggle={(事件) => 设展开(事件.currentTarget.open)}
    >
      <summary>
        <span className="x-变更标-新" data-类={项.类型}>{项.类型}</span>
        <span className="x-变更路-新" title={项.相对路径}>{项.相对路径}</span>
        <span className="x-变更行数" title={项.二进制 ? '二进制文件不展示文本差异' : '修改前 → 修改后行数'}>
          {项.二进制 ? `二进制 ${大小(项.前大小)} → ${大小(项.后大小)}` : `${旧行数} → ${新行数} 行`}
        </span>
        {!项.二进制 && 项.类型 !== '删除' ? (
          <button
            type="button"
            className="x-变更编辑-新"
            title={`在编辑器中打开 ${项.相对路径}`}
            onClick={(事件) => {
              事件.preventDefault()
              事件.stopPropagation()
              on编辑()
            }}
          >
            编辑
          </button>
        ) : null}
        <button
          type="button"
          className="x-变更撤销-新"
          title={`只撤销 ${项.相对路径} 本轮的改动`}
          disabled={撤销中}
          onClick={(事件) => {
            事件.preventDefault()
            事件.stopPropagation()
            on撤销()
          }}
        >
          {撤销中 ? '撤销中…' : '撤销'}
        </button>
      </summary>

      {项.二进制 ? (
        <div className="x-变更空-新">二进制文件只记录变化，不展示文本差异。</div>
      ) : (
        <div className="x-变更差-新">
          {差异 ? (
            <>
              <div className="x-变更差工具">
                <span className="x-变更统计">
                  <b data-类="新增">+{差异.统计.新增行}</b>
                  <b data-类="删除">−{差异.统计.删除行}</b>
                  <span>{差异.统计.旧总行数} → {差异.统计.新总行数} 行</span>
                </span>
                <button
                  type="button"
                  className="x-变更复制"
                  onClick={() => on复制(文本差异为文本(项.相对路径, 差异), '差异')}
                >
                  复制差异
                </button>
              </div>
              {差异.截断 ? (
                <div className="x-变更截断">内容较长，只对比每个文件的前 1200 行 / 30 万字符以内的部分。</div>
              ) : null}
              {可拒绝块 ? (
                <div className="x-变更审阅">
                  <span>逐块审阅：保留 {差异块们.length - 拒绝块们.size} · 拒绝 {拒绝块们.size}</span>
                  <span className="x-变更审阅操作">
                    <button
                      type="button"
                      disabled={应用中 || 拒绝块们.size === 差异块们.length}
                      onClick={全选拒绝}
                    >
                      全选拒绝
                    </button>
                    {拒绝块们.size > 0 ? (
                      <button type="button" disabled={应用中} onClick={清空选择}>清空</button>
                    ) : null}
                    <button
                      type="button"
                      className="x-变更应用拒绝"
                      disabled={应用中 || 拒绝块们.size === 0}
                      onClick={() => void 应用拒绝()}
                    >
                      {应用中 ? '应用中…' : `应用拒绝${拒绝块们.size > 0 ? ` (${拒绝块们.size})` : ''}`}
                    </button>
                  </span>
                </div>
              ) : null}
              {可拒绝块 ? (
                <div className="x-变更按块提示">选择要拒绝的块后统一应用；保留的块保持当前内容，不写盘。</div>
              ) : null}
              {块操作错误 ? <div className="x-变更块错">{块操作错误}</div> : null}
              {差异.行.length === 0 ? (
                <div className="x-变更空-新">文件为空，没有可展示的行。</div>
              ) : 差异模式 === '统一' ? (
                <div className="x-变更统一" role="table" aria-label={`${项.相对路径} 逐行差异`}>
                  {显示段们.map((段) => {
                    if (段.类型 === '折叠') {
                      return (
                        <button
                          key={`折叠-${段.键}`}
                          type="button"
                          className="x-变更折叠"
                          onClick={() => 切换上下文(段.键)}
                          title="展开这段未变化内容"
                        >
                          ⋯ 展开 {段.数量} 行未变上下文
                        </button>
                      )
                    }
                    const 块 = 块首.get(段.序)
                    return (
                      <Fragment key={段.序}>
                        {块 ? (
                          <div
                            className="x-变更块头"
                            role="row"
                            data-审阅={拒绝块们.has(块.序号) ? '拒绝' : undefined}
                          >
                            <code>{块范围(块)}</code>
                            <span className="x-变更块计数">{块.旧行数} → {块.新行数}</span>
                            {可拒绝块 ? (
                              <span className="x-变更块选择" role="group" aria-label={`第 ${块.序号} 块审阅`}>
                                <button
                                  type="button"
                                  aria-pressed={!拒绝块们.has(块.序号)}
                                  disabled={应用中}
                                  onClick={() => 标记保留(块.序号)}
                                >
                                  保留
                                </button>
                                <button
                                  type="button"
                                  aria-pressed={拒绝块们.has(块.序号)}
                                  disabled={应用中}
                                  onClick={() => 标记拒绝(块.序号)}
                                >
                                  拒绝
                                </button>
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        <div
                          className="x-变更差行"
                          data-类={段.行.类型}
                          role="row"
                        >
                          <span className="x-变更行号" data-空={段.行.旧行号 === null ? '是' : undefined}>{段.行.旧行号 ?? ''}</span>
                          <span className="x-变更行号" data-空={段.行.新行号 === null ? '是' : undefined}>{段.行.新行号 ?? ''}</span>
                          <span className="x-变更符号" aria-hidden="true">{段.行.类型 === '新增' ? '+' : 段.行.类型 === '删除' ? '−' : ' '}</span>
                          <code role="cell">{段.行.文本 || ' '}</code>
                        </div>
                      </Fragment>
                    )
                  })}
                </div>
              ) : (
                <div className="x-变更并排">
                  {项.前内容 !== null ? (
                    <div className="x-变更前-新">
                      <span>修改前 · {旧行数} 行</span>
                      {拆原始行(项.前内容).map((行, 序) => (
                        <div className="x-变更并排行" key={序}>
                          <span>{序 + 1}</span>
                          <code>{行 || ' '}</code>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {项.后内容 !== null ? (
                    <div className="x-变更后-新">
                      <span>修改后 · {新行数} 行</span>
                      {拆原始行(项.后内容).map((行, 序) => (
                        <div className="x-变更并排行" key={序}>
                          <span>{序 + 1}</span>
                          <code>{行 || ' '}</code>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}
            </>
          ) : (
            <div className="x-变更空-新">没有可展示的差异。</div>
          )}
        </div>
      )}
    </details>
  )
}
