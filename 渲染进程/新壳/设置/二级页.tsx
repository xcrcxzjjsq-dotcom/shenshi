import type { 子页项 } from '../设置窗口-共享'
import { 设置图标 } from './图标'

/**
 * 分类页：对应 Windows 11 设置里「系统」「个性化」这类总览页。
 * 每一行是一张独立白卡，行与行之间 4px，而不是把所有行塞进一张大卡。
 */
export function 二级页列表(属性: {
  项们: 子页项[]
  组名?: string
  去: (子页: string) => void
}) {
  return (
    <div className="x-W11分类页">
      {属性.组名 ? <div className="x-W11分类组名">{属性.组名}</div> : null}
      <div className="x-W11分类列表" role="list">
        {属性.项们.map((项) => (
          <button
            key={项.id}
            type="button"
            className="x-W11分类行"
            role="listitem"
            onClick={() => 属性.去(项.id)}
          >
            <span className="x-W11分类图标" aria-hidden="true">
              <设置图标 名={项.图标} 尺寸={20} />
            </span>
            <span className="x-W11分类文">
              <b>{项.名}</b>
              <small>{项.说明}</small>
            </span>
            <span className="x-W11分类角" aria-hidden="true">›</span>
          </button>
        ))}
      </div>
    </div>
  )
}
