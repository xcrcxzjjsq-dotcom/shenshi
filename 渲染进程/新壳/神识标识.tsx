/**
 * 神识标识：两枚互相咬合的圆角气泡，前景深松绿、后景浅薄荷。
 * 只借用“对话气泡 + 三点”的语义，不复制参考图的构图与配色。
 */
export function 神识标识(属性: { 尺寸?: number; className?: string }) {
  const 尺寸 = 属性.尺寸 || 22
  return (
    <svg
      className={`x-神识标识${属性.className ? ` ${属性.className}` : ''}`}
      width={尺寸}
      height={尺寸}
      viewBox="0 0 40 40"
      role="img"
      aria-label="神识"
    >
      <path
        className="x-神识标识后"
        d="M10 4h18a7 7 0 0 1 7 7v7a7 7 0 0 1-7 7h-4l-3 4v-4H10a7 7 0 0 1-7-7V11a7 7 0 0 1 7-7Z"
      />
      <path
        className="x-神识标识前"
        d="M16 14h16a7 7 0 0 1 7 7v6a7 7 0 0 1-7 7h-2l2.8 4.2L24 34h-8a7 7 0 0 1-7-7v-6a7 7 0 0 1 7-7Z"
      />
      <circle className="x-神识标识点" cx="18" cy="24" r="1.7" />
      <circle className="x-神识标识点" cx="23.5" cy="24" r="1.7" />
      <circle className="x-神识标识点" cx="29" cy="24" r="1.7" />
      <circle className="x-神识标识后点" cx="10.5" cy="11.5" r="1.25" />
      <circle className="x-神识标识后点" cx="15.5" cy="11.5" r="1.25" />
    </svg>
  )
}
