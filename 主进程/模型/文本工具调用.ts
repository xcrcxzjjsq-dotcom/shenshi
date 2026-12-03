import type { 工具调用请求 } from '../../共享/类型'

const 开始标记 = 'seed:tool_call'
const 尖括号左 = String.fromCharCode(60)
const 尖括号右 = String.fromCharCode(62)
const 结束标记 = 尖括号左 + '/' + 开始标记 + 尖括号右

/** 尾部有多长可能是「标记的前缀」，这段先不发给界面，避免半截标记露出去 */
function 可能前缀长度(文本: string): number {
  const 上限 = Math.min(文本.length, 开始标记.length + 1)
  for (let 长 = 上限; 长 > 0; 长 -= 1) {
    const 尾 = 文本.slice(文本.length - 长)
    if (开始标记.startsWith(尾)) return 长
    if (尾.startsWith('<') && 开始标记.startsWith(尾.slice(1))) return 长
  }
  return 0
}

/** 解析一段标记内容成标准工具调用；解析不出函数名就返回 null */
function 解析标记(内容: string, id: string): 工具调用请求 | null {
  const 函数名 = 内容.match(/function\s+name="([^"]+)"/i)
  if (!函数名) return null
  const 参数: Record<string, unknown> = {}
  const 参数们 = 内容.matchAll(/parameter\s+name="([^"]+)"(?:[^>]*string="(\w+)")?[^>]*>([\s\S]*?)<\/paramet[^>]*>/gi)
  for (const 匹配 of 参数们) {
    const 值 = 匹配[3].trim()
    参数[匹配[1]] = 匹配[2] === 'true' ? 值 : 原始解析(值)
  }
  return { id, name: 函数名[1], arguments: JSON.stringify(参数) }
}

function 原始解析(文本: string): unknown {
  if (文本 === 'true') return true
  if (文本 === 'false') return false
  const 数 = Number(文本)
  return 文本 !== '' && Number.isFinite(数) ? 数 : 文本
}

export function 建文本工具过滤器(标识前缀 = '文本') {
  let 缓冲 = ''
  let 标记中 = false
  let 当前标记 = ''
  let 序号 = 0
  const 结果: 工具调用请求[] = []

  const 送 = (段: string): string => {
    缓冲 += 段
    let 输出 = ''
    for (;;) {
      if (标记中) {
        const 结束 = 缓冲.indexOf(结束标记)
        if (结束 < 0) {
          // 结束标记可能被切在下一段里：尾部留够它的长度，别把半截结束符当成内容
          const 保留 = 结束标记.length - 1
          if (缓冲.length > 保留) {
            当前标记 += 缓冲.slice(0, 缓冲.length - 保留)
            缓冲 = 缓冲.slice(缓冲.length - 保留)
          }
          break
        }
        当前标记 += 缓冲.slice(0, 结束)
        缓冲 = 缓冲.slice(结束 + 结束标记.length)
        标记中 = false
        const 调用 = 解析标记(当前标记, `${标识前缀}_${序号 + 1}`)
        if (调用) {
          序号 += 1
          结果.push(调用)
        }
        当前标记 = ''
        continue
      }
      const 开始 = 缓冲.indexOf(开始标记)
      if (开始 >= 0) {
        输出 += 缓冲.slice(0, 开始)
        if (输出.endsWith(尖括号左)) 输出 = 输出.slice(0, -1)
        缓冲 = 缓冲.slice(开始 + 开始标记.length)
        标记中 = true
        当前标记 = ''
        continue
      }
      const 保留 = 可能前缀长度(缓冲)
      if (保留 > 0) {
        输出 += 缓冲.slice(0, 缓冲.length - 保留)
        缓冲 = 缓冲.slice(缓冲.length - 保留)
      } else {
        输出 += 缓冲
        缓冲 = ''
      }
      break
    }
    return 输出
  }

  const 收尾 = (): string => {
    const 余 = 标记中 ? '' : 缓冲
    缓冲 = ''
    标记中 = false
    当前标记 = ''
    return 余
  }

  return { 送, 收尾, 调用: () => [...结果] }
}
