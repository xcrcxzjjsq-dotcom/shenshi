/**
 * 本地时间工具：项目里所有「哪一天」的判断都必须走这里，避免混用 UTC 日期。
 * 背景：早期版本用 toISOString().slice(0,10) 取日期，中国时区凌晨会得到前一天，
 * 导致「今日是否已复盘」判断失效、进化日志文件名归错日期。
 */

function 补零(值: number): string {
  return String(值).padStart(2, '0')
}

/** 本地日期：YYYY-MM-DD */
export function 本地日期(时间: Date = new Date()): string {
  return `${时间.getFullYear()}-${补零(时间.getMonth() + 1)}-${补零(时间.getDate())}`
}

/** 本地时间戳：YYYYMMDD-HHMMSS（用于备份目录命名） */
export function 本地时间戳(时间: Date = new Date()): string {
  return (
    `${时间.getFullYear()}${补零(时间.getMonth() + 1)}${补零(时间.getDate())}` +
    `-${补零(时间.getHours())}${补零(时间.getMinutes())}${补零(时间.getSeconds())}`
  )
}

/** 本地时间文本：2026-11-21 15:04 */
export function 本地时间文本(时间: Date = new Date()): string {
  return `${本地日期(时间)} ${补零(时间.getHours())}:${补零(时间.getMinutes())}`
}
