import { useEffect, useState } from 'react'
import type { 文件预览结果 } from '../../共享/类型'

function 大小(值: number): string {
  if (!值) return ''
  if (值 < 1024) return `${值} B`
  if (值 < 1024 * 1024) return `${(值 / 1024).toFixed(1)} KB`
  return `${(值 / 1024 / 1024).toFixed(1)} MB`
}

function 预览文字(值: 文件预览结果 | null): string {
  if (!值) return ''
  if (值.说明) return 值.说明
  if (值.类型 === '文本' || 值.类型 === 'Word') return 值.文本 || ''
  if (值.类型 === '幻灯片') return (值.幻灯片 || []).map((页) => `第 ${页.页码} 页\n${页.文本}`).join('\n\n')
  return ''
}

export function 预览面板(属性: { 开: boolean; 数据: 文件预览结果 | null; on关闭: () => void; on系统打开: () => void }) {
  const [页图, 设页图] = useState<string[]>([])
  const [页错, 设页错] = useState('')
  const 值 = 属性.数据
  useEffect(() => {
    let 取消 = false
    设页图([])
    设页错('')
    if (!属性.开 || !值?.成功 || 值.类型 !== 'PDF' || !值.数据) return
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
        const 原始 = 值.数据!.split(',')[1] || ''
        const 二进制 = atob(原始)
        const 字节 = new Uint8Array(二进制.length)
        for (let 序 = 0; 序 < 二进制.length; 序++) 字节[序] = 二进制.charCodeAt(序)
        const 文档 = await pdfjs.getDocument({ data: 字节 }).promise
        const 张数 = Math.min(文档.numPages, 20)
        const 结果: string[] = []
        for (let 页 = 1; 页 <= 张数; 页++) {
          const 单页 = await 文档.getPage(页)
          const 视口 = 单页.getViewport({ scale: 1.6 })
          const 画布 = document.createElement('canvas')
          画布.width = Math.floor(视口.width)
          画布.height = Math.floor(视口.height)
          const 上下文 = 画布.getContext('2d')
          if (!上下文) continue
          await 单页.render({ canvasContext: 上下文, viewport: 视口 }).promise
          结果.push(画布.toDataURL('image/png'))
        }
        if (!取消) 设页图(结果)
      } catch (错) {
        if (!取消) 设页错(`PDF 渲染失败：${错 instanceof Error ? 错.message : String(错)}`)
      }
    })()
    return () => { 取消 = true }
  }, [属性.开, 值])
  if (!属性.开) return null
  return (
    <div className="x-预览遮罩" onClick={属性.on关闭}>
      <div className="x-预览窗" onClick={(事件) => 事件.stopPropagation()}>
        <header className="x-预览头">
          <div>
            <h3>{值?.名称 || '产物预览'}</h3>
            <span className="x-小字">{值?.类型 || '读取中'}{值?.大小 ? ` · ${大小(值.大小)}` : ''}</span>
          </div>
          <div className="x-工作台任务钮">
            <button type="button" className="x-按钮 x-小钮" onClick={属性.on系统打开}>系统打开</button>
            <button type="button" className="x-按钮 x-小钮" onClick={属性.on关闭}>关闭</button>
          </div>
        </header>
        <div className="x-预览体">
          {值?.成功 && 值.类型 === '图片' && 值.数据 ? (
            <img className="x-预览图" src={值.数据} alt={值.名称 || '任务产物'} />
          ) : null}
          {值?.成功 && 值.类型 === '视频' && 值.数据 ? (
            <video className="x-预览视频" src={值.数据} controls preload="metadata" />
          ) : null}
          {值?.成功 && 值.类型 === 'PDF' ? (
            <div className="x-预览-pdf页">
              {页图.length > 0 ? 页图.map((图, 序) => (
                <img key={序} className="x-预览图" src={图} alt={`第 ${序 + 1} 页`} />
              )) : 页错 ? <div className="x-工作台空">{页错}</div> : <div className="x-工作台空">正在渲染 PDF…</div>}
            </div>
          ) : null}
          {值?.成功 && (值.类型 === '文本' || 值.类型 === 'Word' || 值.类型 === '幻灯片') ? <pre className="x-预览文本">{预览文字(值)}</pre> : null}
          {值?.成功 && 值.类型 === '表格' && 值.表格 ? (
            <div className="x-预览表格包">
              <div className="x-小字">{值.说明 || `工作表「${值.工作表 || 'Sheet1'}」`}</div>
              <div className="x-预览表格滚动">
                <table className="x-预览表格">
                  <tbody>
                    {值.表格.map((行, 行号) => (
                      <tr key={行号}>
                        {行.map((单元, 列号) => (
                          <td key={列号}>{单元}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
          {!值?.成功 && 值?.类型 !== '文本' ? <div className="x-工作台空">{值?.说明 || '无法预览'}</div> : null}
        </div>
      </div>
    </div>
  )
}
