/**
 * 载入 / 读取失败的统一状态块。
 *
 * 目的只有一个：不要再把「读取失败」渲染成「没有数据」。
 * 读取中给出明确进度，读取失败给出原因和可点的重试，空数据只在读取成功后出现。
 */

export function 载入占位(属性: { 标题?: string; 说明?: string; 紧凑?: boolean }) {
  return (
    <div className="x-状态卡" data-态="读" data-紧凑={属性.紧凑 ? '是' : '否'} role="status" aria-live="polite">
      <span className="x-载入点" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <div className="x-状态文">
        <strong>{属性.标题 || '正在读取…'}</strong>
        {属性.说明 ? <span>{属性.说明}</span> : null}
      </div>
    </div>
  )
}

export function 加载失败(属性: {
  标题?: string
  详情?: string
  重试?: () => void
  重试中?: boolean
  紧凑?: boolean
}) {
  return (
    <div className="x-状态卡" data-态="错" data-紧凑={属性.紧凑 ? '是' : '否'} role="alert">
      <span className="x-状态徽" aria-hidden="true">!</span>
      <div className="x-状态文">
        <strong>{属性.标题 || '读取失败'}</strong>
        <span>{属性.详情 || '暂时没能读到数据，请稍后重试。'}</span>
      </div>
      {属性.重试 ? (
        <button type="button" className="x-状态重试" disabled={属性.重试中} onClick={属性.重试}>
          {属性.重试中 ? '重试中…' : '重试'}
        </button>
      ) : null}
    </div>
  )
}
