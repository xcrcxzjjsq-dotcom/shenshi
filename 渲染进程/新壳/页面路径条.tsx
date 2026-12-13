/**
 * 页面路径条：一级可点、二级可点、详情只显示当前。
 * 只负责可读层级，不接管页面状态；各面用自己的导航函数决定去向。
 */
export interface 路径段 {
  名: string
  去?: () => void
  当前?: boolean
}

export function 页面路径条(属性: { 段们: 路径段[]; 类?: string; 标签?: string }) {
  if (!属性.段们.length) return null
  return (
    <nav className={`x-路径条${属性.类 ? ` ${属性.类}` : ''}`} aria-label={属性.标签 || '页面路径'}>
      {属性.段们.map((段, 序) => (
        <span className="x-路径段" key={`${段.名}-${序}`}>
          {序 ? <i aria-hidden="true">/</i> : null}
          {段.去 && !段.当前 ? (
            <button type="button" onClick={段.去}>{段.名}</button>
          ) : (
            <b aria-current={段.当前 ? 'page' : undefined}>{段.名}</b>
          )}
        </span>
      ))}
    </nav>
  )
}
