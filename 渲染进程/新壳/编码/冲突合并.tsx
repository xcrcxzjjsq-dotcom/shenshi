import { useMemo, useState } from 'react'
import type { 编码Git冲突块, 编码Git冲突详情, 编码Git冲突选择 } from '../../../共享/类型'

type 单块选择 = '我方' | '对方' | '两者'

interface 属性 {
  详情: 编码Git冲突详情
  保存中: boolean
  错误: string
  on关闭: () => void
  on保存: (内容: string) => void
  on快速解决: (选择: 编码Git冲突选择) => void
}

function 换行符(详情: 编码Git冲突详情): string {
  return [详情.基准, 详情.我方, 详情.对方].every((文本) => 文本.includes('\r\n')) ? '\r\n' : '\n'
}

function 连接片段(片段们: string[], 换行: string): string {
  let 结果 = ''
  for (const 片段 of 片段们) {
    if (!片段) continue
    if (结果 && !结果.endsWith(换行)) 结果 += 换行
    结果 += 片段
  }
  return 结果
}

function 冲突标记(块: 编码Git冲突块, 换行: string): string {
  return `<<<<<<< 我方${换行}${块.我方}${换行}=======${换行}${块.对方}${换行}>>>>>>> 对方`
}

function 生成结果(详情: 编码Git冲突详情, 选择: Record<string, 单块选择>): string {
  const 换行 = 换行符(详情)
  return 连接片段(
    详情.块.map((块) => {
      if (块.类型 === '自动') return 块.结果
      const 选中 = 选择[块.id]
      if (选中 === '我方') return 块.我方
      if (选中 === '对方') return 块.对方
      if (选中 === '两者') return 连接片段([块.我方, 块.对方], 换行)
      return 冲突标记(块, 换行)
    }),
    换行
  )
}

/** 冲突块列表 + 结果预览；三栏同步滚动对小白太重，这里用“块选择 + 结果” */
export function 冲突合并({ 详情, 保存中, 错误, on关闭, on保存, on快速解决 }: 属性) {
  const [选择, 设选择] = useState<Record<string, 单块选择>>({})
  const [手动, 设手动] = useState(false)
  const [手动内容, 设手动内容] = useState('')
  const 换行 = 换行符(详情)
  const 自动结果 = useMemo(() => 生成结果(详情, 选择), [详情, 选择])
  const 冲突块 = 详情.块.filter((块) => 块.类型 === '冲突')
  const 还有未选 = !手动 && 冲突块.some((块) => !选择[块.id])

  function 选(块: 编码Git冲突块, 值: 单块选择) {
    设选择((旧) => ({ ...旧, [块.id]: 值 }))
  }

  function 全部(值: 单块选择) {
    const 新: Record<string, 单块选择> = {}
    for (const 块 of 冲突块) 新[块.id] = 值
    设选择(新)
  }

  function 保存() {
    on保存(手动 ? 手动内容 : 自动结果)
  }

  return (
    <div className="x-编码合并层" role="dialog" aria-modal="true" aria-label={`合并 ${详情.相对路径}`}>
      <div className="x-编码合并窗">
        <div className="x-编码合并头">
          <div>
            <b>合并冲突</b>
            <span className="x-小字">{详情.相对路径}</span>
          </div>
          <button type="button" className="x-小按钮" onClick={on关闭} disabled={保存中}>
            关闭
          </button>
        </div>

        {详情.二进制 || 详情.过大 ? (
          <div className="x-编码合并不可文本">
            <p>{详情.说明}</p>
            <div className="x-编码面板操作">
              <button type="button" className="x-小按钮" onClick={() => on快速解决('我方')} disabled={保存中}>
                保留我方
              </button>
              <button type="button" className="x-小按钮" onClick={() => on快速解决('对方')} disabled={保存中}>
                保留对方
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="x-编码合并提示">
              <span>{详情.说明}</span>
              {冲突块.length ? (
                <div className="x-编码面板操作">
                  <button type="button" className="x-小按钮" onClick={() => 全部('我方')}>全部用我的</button>
                  <button type="button" className="x-小按钮" onClick={() => 全部('对方')}>全部用对方</button>
                  <button type="button" className="x-小按钮" onClick={() => 全部('两者')}>全部都要</button>
                </div>
              ) : null}
            </div>

            <div className="x-编码合并体">
              <div className="x-编码合并块列 x-滚动">
                {详情.块.map((块, 序) => {
                  if (块.类型 === '自动') {
                    return (
                      <div className="x-编码合并自动" key={块.id}>
                        <span>第 {序 + 1} 块 · 自动合并</span>
                        <small>{块.结果.slice(0, 160) || '（空）'}</small>
                      </div>
                    )
                  }
                  return (
                    <div className="x-编码合并块" key={块.id}>
                      <div className="x-编码合并块头">
                        <b>第 {序 + 1} 块 · 冲突</b>
                        <div className="x-编码面板操作">
                          <button type="button" className={选择[块.id] === '我方' ? 'x-小按钮 x-选中' : 'x-小按钮'} onClick={() => 选(块, '我方')}>用我的</button>
                          <button type="button" className={选择[块.id] === '对方' ? 'x-小按钮 x-选中' : 'x-小按钮'} onClick={() => 选(块, '对方')}>用对方</button>
                          <button type="button" className={选择[块.id] === '两者' ? 'x-小按钮 x-选中' : 'x-小按钮'} onClick={() => 选(块, '两者')}>都要</button>
                        </div>
                      </div>
                      <div className="x-编码合并两侧">
                        <div>
                          <b>我的</b>
                          <pre>{块.我方 || '（这一侧删除了内容）'}</pre>
                        </div>
                        <div>
                          <b>对方</b>
                          <pre>{块.对方 || '（对方删除了内容）'}</pre>
                        </div>
                      </div>
                    </div>
                  )
                })}
                {!详情.块.length ? <div className="x-编码语义空">没有可显示的合并块</div> : null}
              </div>

              <div className="x-编码合并结果">
                <div className="x-编码合并结果头">
                  <b>合并结果</b>
                  <button type="button" className="x-小按钮" onClick={() => {
                    if (!手动) 设手动内容(自动结果)
                    设手动((旧) => !旧)
                  }}>
                    {手动 ? '回到块选择' : '手动编辑'}
                  </button>
                </div>
                {手动 ? (
                  <textarea
                    className="x-编码合并文本域"
                    value={手动内容}
                    onChange={(事件) => 设手动内容(事件.target.value)}
                    spellCheck={false}
                    aria-label="手动编辑合并结果"
                  />
                ) : (
                  <pre className="x-编码合并预览">{自动结果 || '（空结果）'}</pre>
                )}
                {!手动 && 冲突块.some((块) => !选择[块.id]) ? (
                  <div className="x-小字">还有未选择的冲突块，结果里的冲突标记不会自动消失。</div>
                ) : null}
              </div>
            </div>
          </>
        )}

        {错误 ? <div className="x-编码Git错">{错误}</div> : null}
        <div className="x-编码合并底">
          <button type="button" className="x-小按钮" onClick={on关闭} disabled={保存中}>取消</button>
          <button type="button" className="x-小按钮" data-主="是" onClick={保存} disabled={保存中 || 详情.二进制 || 详情.过大 || 还有未选}>
            {保存中 ? '保存中…' : '保存并标记解决'}
          </button>
        </div>
      </div>
    </div>
  )
}
