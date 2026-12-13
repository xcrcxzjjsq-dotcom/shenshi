/** CalDAV 返回的 ICS 事件；这里只做纯解析，不联网、不读写磁盘 */
export interface ICS事件 {
  标题: string
  开始: number
  结束?: number
  地点?: string
  说明?: string
  链接?: string
  uid?: string
}

function 反转义(值: string): string {
  return String(值 || '')
    .replace(/\\[nN]/g, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim()
}

export function 解析ICS时间(值: string): number | undefined {
  const 原文 = String(值 || '').trim()
  if (!原文) return undefined
  if (/^\d{8}$/.test(原文)) {
    return Date.parse(`${原文.slice(0, 4)}-${原文.slice(4, 6)}-${原文.slice(6, 8)}T00:00:00`)
  }
  const 匹配 = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i.exec(原文)
  if (匹配) {
    const [, 年, 月, 日, 时, 分, 秒, 世界时] = 匹配
    return Date.parse(`${年}-${月}-${日}T${时}:${分}:${秒}${世界时 ? 'Z' : ''}`)
  }
  const 时间 = Date.parse(原文)
  return Number.isFinite(时间) ? 时间 : undefined
}

function 展开行(正文: string): string[] {
  return String(正文 || '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
}

function 取属性(行们: string[]): Map<string, string> {
  const 结果 = new Map<string, string>()
  for (const 行 of 行们) {
    const 冒号 = 行.indexOf(':')
    if (冒号 <= 0) continue
    const 左 = 行.slice(0, 冒号)
    const 键 = 左.split(';')[0].trim().toUpperCase()
    if (!键 || 结果.has(键)) continue
    结果.set(键, 行.slice(冒号 + 1))
  }
  return 结果
}

export function 解析ICS事件(正文: string): ICS事件[] {
  const 行们 = 展开行(正文)
  const 块们: string[][] = []
  let 当前: string[] | null = null
  for (const 行 of 行们) {
    if (/^BEGIN:VEVENT$/i.test(行.trim())) {
      当前 = []
      continue
    }
    if (/^END:VEVENT$/i.test(行.trim())) {
      if (当前) 块们.push(当前)
      当前 = null
      continue
    }
    if (当前) 当前.push(行)
  }
  const 事件们: ICS事件[] = []
  for (const 块 of 块们) {
    const 属性 = 取属性(块)
    const 标题 = 反转义(属性.get('SUMMARY') || '')
    const 开始 = 解析ICS时间(属性.get('DTSTART') || '')
    if (!标题 || 开始 === undefined) continue
    const 结束 = 解析ICS时间(属性.get('DTEND') || '')
    const 地点 = 反转义(属性.get('LOCATION') || '')
    const 说明 = 反转义(属性.get('DESCRIPTION') || '')
    const 链接 = 反转义(属性.get('URL') || '')
    const uid = 反转义(属性.get('UID') || '')
    事件们.push({
      标题,
      开始,
      ...(结束 !== undefined ? { 结束 } : {}),
      ...(地点 ? { 地点 } : {}),
      ...(说明 ? { 说明 } : {}),
      ...(链接 ? { 链接 } : {}),
      ...(uid ? { uid } : {})
    })
  }
  return 事件们.sort((甲, 乙) => 甲.开始 - 乙.开始)
}
