/**
 * 液态玻璃视觉层。
 *
 * 设计取向：界面退到内容后面，环境光与玻璃材质承担氛围；
 * 只使用合成层动画与 CSS 渐变，不引入实时位移滤镜或 WebGL，
 * 低配设备、减少动态偏好和窗口失焦时自动降级/暂停。
 */
import { useEffect } from 'react'

export function 启用液态光景() {
  useEffect(() => {
    const 根 = document.documentElement
    const 内存 = Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory || 0)
    const 核心 = Number(navigator.hardwareConcurrency || 0)
    const 低配 = (核心 > 0 && 核心 <= 4) || (内存 > 0 && 内存 <= 4) ||
      Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)
    根.dataset.低配 = 低配 ? '是' : '否'

    const 动效查询 = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const 读偏好 = () => {
      try {
        return localStorage.getItem('x-动态效果') || '跟随系统'
      } catch {
        return '跟随系统'
      }
    }
    const 同步动效 = () => {
      const 偏好 = 读偏好()
      const 省 = 偏好 === '省电' || (偏好 === '跟随系统' && Boolean(动效查询?.matches))
      根.dataset.动效 = 省 ? '省' : '全'
    }
    同步动效()
    动效查询?.addEventListener('change', 同步动效)

    const 动效通道 = new BroadcastChannel('x-动态效果')
    动效通道.onmessage = 同步动效
    const 存储变化 = (事件: StorageEvent) => {
      if (事件.key === 'x-动态效果') 同步动效()
    }
    window.addEventListener('storage', 存储变化)

    let 帧 = 0
    let 待x = 0
    let 待y = 0
    const 落笔 = () => {
      帧 = 0
      根.style.setProperty('--x-指针x', 待x.toFixed(3))
      根.style.setProperty('--x-指针y', 待y.toFixed(3))
    }
    const 移动 = (事件: PointerEvent) => {
      if (根.dataset.动效 === '省' || 根.dataset.低配 === '是') return
      待x = 事件.clientX / Math.max(1, window.innerWidth) - 0.5
      待y = 事件.clientY / Math.max(1, window.innerHeight) - 0.5
      if (!帧) 帧 = window.requestAnimationFrame(落笔)
    }
    const 离开 = () => {
      待x = 0
      待y = 0
      if (!帧) 帧 = window.requestAnimationFrame(落笔)
    }
    const 可见 = () => {
      根.dataset.停顿 = document.hidden ? '是' : '否'
    }
    可见()

    window.addEventListener('pointermove', 移动, { passive: true })
    window.addEventListener('pointerleave', 离开, { passive: true })
    document.addEventListener('visibilitychange', 可见)

    return () => {
      动效查询?.removeEventListener('change', 同步动效)
      动效通道.close()
      window.removeEventListener('storage', 存储变化)
      window.removeEventListener('pointermove', 移动)
      window.removeEventListener('pointerleave', 离开)
      document.removeEventListener('visibilitychange', 可见)
      if (帧) window.cancelAnimationFrame(帧)
    }
  }, [])
}

/** 纯装饰的环境层，不接收指针事件，也不进入无障碍树 */
export function 液态光景() {
  return (
    <div className="x-光景" aria-hidden="true">
      <div className="x-光幕" />
      <div className="x-光雾 x-光雾甲" />
      <div className="x-光雾 x-光雾乙" />
      <div className="x-光雾 x-光雾丙" />
      <div className="x-折光" />
      <div className="x-织纹" />
    </div>
  )
}
