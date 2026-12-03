import type { 文件预览结果 } from '../../共享/类型'

/**
 * 产物预览的唯一渲染实现。
 *
 * 结果区的「预览」页签、资料库的弹层预览都复用这里，避免图片/PDF/表格/幻灯片
 * 各写一套后行为分叉。外框（页签、遮罩、按钮位置）由调用方决定。
 */

function 大小(值: number): string {
  if (!值) return ''
  if (值 < 1024) return `${值} B`
  if (值 < 1024 * 1024) return `${(值 / 1024).toFixed(1)} KB`
  return `${(值 / 1024 / 1024).toFixed(1)} MB`
}

function 文本内容(值: 文件预览结果 | null): string {
  if (!值) return ''
  if (值.类型 === '文本' || 值.类型 === 'Word') return 值.文本 || ''
  return ''
}

/** 预览里可复制的纯文本：正文、表格按制表符、幻灯片按页拼 */
export function 预览纯文本(值: 文件预览结果 | null): string {
  if (!值 || !值.成功) return ''
  const 文字 = 文本内容(值)
  if (文字) return 文字
  if (值.类型 === '表格' && 值.表格) return 值.表格.map((行) => 行.join('\t')).join('\n')
  if (值.类型 === '幻灯片' && 值.幻灯片) {
    return 值.幻灯片.map((页) => `第 ${页.页码} 页\n${页.文本}`).join('\n\n')
  }
  return ''
}

export function 内联预览({
  数据,
  头部 = true,
  on全屏,
  on系统打开,
  on办公打开,
  on复制
}: {
  数据: 文件预览结果 | null
  头部?: boolean
  on全屏?: () => void
  on系统打开?: () => void
  on办公打开?: () => void
  on复制?: () => void
}) {
  if (!数据) return <div className="x-结果空">选择一个产物或文件开始预览</div>
  if (!数据.成功) {
    return (
      <div className="x-结果空">
        <span>{数据.说明 || '这个文件暂时不能预览'}</span>
        {on系统打开 ? (
          <button type="button" className="x-按钮 x-小钮" onClick={on系统打开}>
            系统打开
          </button>
        ) : null}
      </div>
    )
  }
  return (
    <div className="x-结果预览体">
      {头部 ? (
        <div className="x-结果预览头">
          <div>
            <strong>{数据.名称 || '产物预览'}</strong>
            <span className="x-小字">
              {数据.类型}
              {数据.大小 ? ` · ${大小(数据.大小)}` : ''}
            </span>
          </div>
          <div className="x-结果预览钮">
            {on复制 && 预览纯文本(数据) ? (
              <button type="button" className="x-按钮 x-小钮" onClick={on复制}>
                复制内容
              </button>
            ) : null}
            {on全屏 ? (
              <button type="button" className="x-按钮 x-小钮" onClick={on全屏}>
                全屏
              </button>
            ) : null}
            {on办公打开 && ['Word', '表格', '幻灯片'].includes(数据.类型) ? (
              <button type="button" className="x-按钮 x-小钮" onClick={on办公打开}>
                办公窗口
              </button>
            ) : null}
            {on系统打开 ? (
              <button type="button" className="x-按钮 x-小钮" onClick={on系统打开}>
                系统打开
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {数据.类型 === '图片' && 数据.数据 ? <img className="x-结果预览图" src={数据.数据} alt={数据.名称 || '产物'} /> : null}
      {数据.类型 === '视频' && 数据.数据 ? <video className="x-结果预览视频" src={数据.数据} controls preload="metadata" /> : null}
      {数据.类型 === 'PDF' && 数据.数据 ? <iframe className="x-结果预览pdf" src={数据.数据} title={数据.名称 || 'PDF'} /> : null}
      {数据.类型 === '文本' || 数据.类型 === 'Word' ? <pre className="x-结果预览文本">{文本内容(数据)}</pre> : null}
      {数据.类型 === '表格' && 数据.表格 ? (
        <div className="x-结果表格包">
          <div className="x-小字">{数据.说明 || `工作表「${数据.工作表 || 'Sheet1'}」`}</div>
          <div className="x-结果表格滚动">
            <table className="x-结果表格">
              <tbody>
                {数据.表格.map((行, 行号) => (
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
      {数据.类型 === '幻灯片' && 数据.幻灯片 ? (
        <div className="x-结果幻灯片包">
          <div className="x-小字">{数据.说明 || '只提取页面文字，不还原版式'}</div>
          {数据.幻灯片.map((页) => (
            <section key={页.页码} className="x-结果幻灯片">
              <div className="x-结果幻灯片题">第 {页.页码} 页</div>
              <pre className="x-结果幻灯片文">{页.文本}</pre>
            </section>
          ))}
        </div>
      ) : null}
    </div>
  )
}
