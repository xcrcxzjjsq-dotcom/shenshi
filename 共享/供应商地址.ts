/** 供应商 baseUrl 比较键：忽略首尾空白、末尾斜杠、默认端口和地址大小写差异，保留路径大小写。 */
export function 供应商地址键(值: string): string {
  const 原文 = String(值 || '').trim()
  if (!原文) return ''
  try {
    const 地址 = new URL(原文)
    return `${地址.protocol}//${地址.host}${地址.pathname.replace(/\/+$/, '')}`
  } catch {
    return 原文.replace(/\/+$/, '')
  }
}
