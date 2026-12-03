/**
 * 共用搜索输入框：统一 type=search、Enter 触发和无障碍标签。
 * 各页面只需要给值和占位，不再各写一遍输入框与回车处理。
 */
export function 搜索框(属性: {
  值: string
  改值: (值: string) => void
  占位: string
  标签?: string
  类名?: string
  提交?: () => void
  停用?: boolean
}) {
  return (
    <input
      type="search"
      className={属性.类名}
      value={属性.值}
      onChange={(事件) => 属性.改值(事件.target.value)}
      onKeyDown={(事件) => {
        if (事件.key === 'Enter' && 属性.提交) {
          事件.preventDefault()
          属性.提交()
        }
      }}
      placeholder={属性.占位}
      aria-label={属性.标签 || 属性.占位}
      disabled={属性.停用}
    />
  )
}
