import 品牌图 from '../../资源/神识标识.png'

/**
 * 神识标识：统一使用桌面应用图标（橙色机器人），
 * 设置账户、主页设备、聊天头部、消息头像与会话抽屉共用同一张品牌图。
 */
export function 神识标识(属性: { 尺寸?: number; className?: string }) {
  const 尺寸 = 属性.尺寸 || 22
  return (
    <img
      className={`x-神识标识${属性.className ? ` ${属性.className}` : ''}`}
      src={品牌图}
      width={尺寸}
      height={尺寸}
      alt="神识"
      draggable={false}
    />
  )
}
