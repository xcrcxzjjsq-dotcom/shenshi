import path from 'node:path'
import { 取文本, 取数字, type 工具上下文, type 工具结果 } from './类型'
import { 解析读取路径 } from './文件工具'
import { 读取办公文档, 办公摘要 } from './办公读取'

/**
 * read_office：给 Agent 读 Word / Excel / PPT / PDF 的结构化入口。
 * 只读；路径先走行为规则与工作目录边界，不在这里另开权限。
 */
export async function 读取Office工具(参数: Record<string, unknown>, ctx: 工具上下文): Promise<工具结果> {
  const 相对 = 取文本(参数, 'path', true)
  const 上限 = 取数字(参数, 'maxChars', 30000)
  try {
    const 绝对 = 解析读取路径(相对, ctx)
    const 结果 = await 读取办公文档(绝对, { 上限 })
    const 摘要 = 办公摘要(结果)
    const 头 = `✅ 已读取 ${相对}（${摘要}）`
    if (结果.类型 === 'pdf' && !结果.文本) {
      return {
        ok: true,
        content: `${头}\n\nPDF 的页数已确认，但没有抽出文本层；可能是扫描件或纯图片 PDF。需要内容时请让用户提供可复制文本，或先用 PDF 工具做 OCR。`
      }
    }
    if (!结果.文本) {
      return { ok: true, content: `${头}\n\n文件结构可读，但没有可显示的文字内容。` }
    }
    const 尾 = 结果.截断 ? '\n\n……（已按 maxChars 截断，需要更多内容可分段读取）' : ''
    return { ok: true, content: `${头}\n\n${结果.文本}${尾}` }
  } catch (错误) {
    const 说明 = 错误 instanceof Error ? 错误.message : String(错误)
    const 后缀 = path.extname(相对).toLowerCase()
    const 提示 = ['.doc', '.xls', '.ppt'].includes(后缀)
      ? '旧版二进制格式不支持直接读，请先另存为 .docx / .xlsx / .pptx。'
      : '可先用 list_directory 确认路径；扫描件或加密文件可能无法读取。'
    return { ok: false, content: `❌ 读取 Office 失败：${说明}${提示 ? `\n${提示}` : ''}` }
  }
}
