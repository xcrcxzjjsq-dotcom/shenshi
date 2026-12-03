import { 校验外联地址 } from '../../共享/资源安全'

const 最大图标字节 = 1024 * 1024
const 超时毫秒 = 8000
const 缓存 = new Map<string, string>()
const 缓存上限 = 400

function 图片类型(值: string): string {
  const 类型 = 值.split(';')[0].trim().toLowerCase()
  if (/^image\/(png|jpeg|jpg|webp|gif|avif|svg\+xml|x-icon|vnd\.microsoft\.icon)$/.test(类型)) return 类型.replace('image/jpg', 'image/jpeg')
  return ''
}

/**
 * 外部市场图标读取。
 *
 * 渲染进程受 CSP 与网络策略限制，无法稳定直连外站图标；统一交给主进程：
 * 只允许 http/https、拒绝内网与带凭据地址、限制大小和类型、超时即放弃。
 * 返回值是 data URL，空串表示失败，界面保留首字兜底，不编造图标。
 */
export async function 读取市场图标(输入: string): Promise<string> {
  const 地址原文 = String(输入 || '').trim()
  if (!地址原文) return ''
  if (/^data:image\//i.test(地址原文)) return 地址原文.slice(0, 最大图标字节)
  const 已缓存 = 缓存.get(地址原文)
  if (已缓存 !== undefined) return 已缓存

  let 地址: URL
  try {
    地址 = 校验外联地址(地址原文)
  } catch {
    return ''
  }
  if (地址.username || 地址.password) return ''

  try {
    let 当前 = 地址
    let 响应: Response | null = null
    for (let 跳 = 0; 跳 < 4; 跳 += 1) {
      响应 = await fetch(当前.toString(), {
        redirect: 'manual',
        signal: AbortSignal.timeout(超时毫秒),
        headers: { Accept: 'image/png,image/jpeg,image/webp,image/avif,image/svg+xml,image/x-icon,*/*;q=0.5' }
      })
      if (响应.status >= 300 && 响应.status < 400) {
        const 下一跳 = 响应.headers.get('location')
        if (!下一跳) return ''
        当前 = 校验外联地址(new URL(下一跳, 当前).toString())
        continue
      }
      break
    }
    if (!响应 || !响应.ok) return ''
    const 声明长度 = Number(响应.headers.get('content-length') || 0)
    if (声明长度 > 最大图标字节) return ''
    const 缓冲 = Buffer.from(await 响应.arrayBuffer())
    if (!缓冲.byteLength || 缓冲.byteLength > 最大图标字节) return ''
    const 类型 = 图片类型(响应.headers.get('content-type') || '')
    if (!类型) {
      const 头 = 缓冲.subarray(0, 12)
      const 是PNG = 头[0] === 0x89 && 头[1] === 0x50
      const 是JPG = 头[0] === 0xff && 头[1] === 0xd8
      const 是GIF = 头[0] === 0x47 && 头[1] === 0x49
      const 是WEBP = 头.toString('ascii', 0, 4) === 'RIFF'
      const 是AVIF = 头.toString('ascii', 4, 8) === 'ftyp' && /^avi[fs]$/.test(头.toString('ascii', 8, 12))
      const 是SVG = 缓冲.toString('utf-8', 0, 200).trimStart().startsWith('<')
      const 是ICO = 头[0] === 0 && 头[1] === 0 && 头[2] === 1
      if (!是PNG && !是JPG && !是GIF && !是WEBP && !是AVIF && !是SVG && !是ICO) return ''
      缓存.set(地址原文, `data:image/${是SVG ? 'svg+xml' : 是PNG ? 'png' : 是JPG ? 'jpeg' : 是GIF ? 'gif' : 是WEBP ? 'webp' : 是AVIF ? 'avif' : 'x-icon'};base64,${缓冲.toString('base64')}`)
    } else {
      缓存.set(地址原文, `data:${类型};base64,${缓冲.toString('base64')}`)
    }
    if (缓存.size > 缓存上限) {
      const 最旧 = 缓存.keys().next().value
      if (最旧) 缓存.delete(最旧)
    }
    return 缓存.get(地址原文) || ''
  } catch {
    return ''
  }
}
