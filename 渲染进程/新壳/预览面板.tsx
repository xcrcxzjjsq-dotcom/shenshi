import { 内联预览 } from './预览内容'
import type { 文件预览结果 } from '../../共享/类型'

/**
 * 弹层预览：外框与按钮在这里，内容渲染统一交给「预览内容」。
 * 与结果区的预览页签共用同一套图片/PDF/表格/幻灯片实现。
 */
export function 预览面板(属性: { 开: boolean; 数据: 文件预览结果 | null; on关闭: () => void; on系统打开: () => void }) {
  const 值 = 属性.数据
  if (!属性.开) return null
  return (
    <div className="x-预览遮罩" onClick={属性.on关闭}>
      <div className="x-预览窗" onClick={(事件) => 事件.stopPropagation()}>
        <header className="x-预览头">
          <div>
            <h3>{值?.名称 || '产物预览'}</h3>
            <span className="x-小字">{值?.类型 || '读取中'}</span>
          </div>
          <div className="x-工作台任务钮">
            <button type="button" className="x-按钮 x-小钮" onClick={属性.on系统打开}>系统打开</button>
            <button type="button" className="x-按钮 x-小钮" onClick={属性.on关闭}>关闭</button>
          </div>
        </header>
        <div className="x-预览体">
          <内联预览 数据={值} 头部={false} on系统打开={属性.on系统打开} />
        </div>
      </div>
    </div>
  )
}
