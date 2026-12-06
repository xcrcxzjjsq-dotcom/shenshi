import { BrowserWindow, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import mammoth from 'mammoth'
import ExcelJS from 'exceljs'
import type { 消息负载 } from '../模型中枢/传输'
import { 取能力, 取能力模块 } from '../内核/能力'

const 模型客户端 = 取能力模块<typeof import('../模型/客户端')>('模型中枢.客户端', '办公')
const { 一次性对话 } = 模型客户端
import { 数据目录 } from '../基础/路径'
import { 是否在目录内 } from '../工具/安全'
import { 安全门槛启用 } from '../../共享/安全门槛'

// 设置能力经内核派发，调用方 '办公'
const 读取设置 = 取能力<typeof import('../数据层/设置仓库').读取设置>('数据层.读取设置', '办公')

const 窗口们 = new Map<string, BrowserWindow>()
const 办公页面 = new Set<number>()

/** 办公窗口自己发起的「文档 AI / 系统打开」请求；仅放行这一组通道，不放开主 IPC */
export function 是办公文档页面(webContentsId: number): boolean {
  return 办公页面.has(webContentsId)
}

function 转义(文: string): string {
  return String(文 ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function 页面(标题: string, 正文: string, 类型: string, 文档路径: string): string {
  const 放映 = 类型 === 'pptx'
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${转义(标题)}</title>
<style>
:root{font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;color:#16202b;background:#f3f5f8}
body{margin:0}
.bar{position:sticky;top:0;z-index:20;display:flex;gap:10px;align-items:center;padding:10px 16px;background:rgba(255,255,255,.86);backdrop-filter:blur(16px);border-bottom:1px solid #dde3ea}
.bar h1{font-size:14px;margin:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button{border:1px solid #d4dbe5;background:#fff;border-radius:8px;padding:7px 12px;cursor:pointer;font-size:12px}
button:hover{background:#f2f7ff}
.main{display:flex;min-height:calc(100vh - 53px)}
.doc{flex:1;min-width:0;padding:24px;overflow:auto;background:#fff;margin:16px;border-radius:14px;box-shadow:0 8px 30px rgba(20,40,70,.08)}
.doc img{max-width:100%}
.doc table{border-collapse:collapse;width:100%;font-size:13px}
.doc table td,.doc table th{border:1px solid #d8dee7;padding:6px 8px}
.slide{display:${放映 ? 'flex' : 'block'};flex-direction:column;justify-content:center;min-height:calc(100vh - 90px);padding:60px;font-size:28px;white-space:pre-wrap;line-height:1.6}
.slide h2{font-size:34px;margin:0 0 24px}
.ai{width:320px;border-left:1px solid #dde3ea;background:#fbfcfe;padding:14px;display:flex;flex-direction:column;gap:10px}
.ai textarea{width:100%;min-height:90px;border:1px solid #d4dbe5;border-radius:10px;padding:10px;font:inherit;resize:vertical}
.ai .ans{flex:1;overflow:auto;white-space:pre-wrap;font-size:13px;line-height:1.7;background:#fff;border:1px solid #e3e8ef;border-radius:10px;padding:10px}
@media print{.bar,.ai{display:none}.doc{box-shadow:none;margin:0}}
</style></head><body>
<div class="bar"><h1>${转义(标题)}</h1>
${放映 ? '<button onclick="放映()">放映</button>' : ''}
<button onclick="打印()">打印</button>
<button onclick="系统打开()">用系统 Office 打开</button>
</div>
<div class="main"><div class="doc" id="doc">${正文}</div>
<aside class="ai"><strong>文档 AI</strong><span style="font-size:12px;color:#667">基于当前文档内容回答，不会改动文件</span>
<textarea id="q" placeholder="问这份文档：总结要点 / 找出风险 / 改写某段…"></textarea>
<button onclick="问AI()">询问</button><div class="ans" id="ans">等待提问</div></aside></div>
<script>
const 文档路径 = ${JSON.stringify(文档路径)};
function 打印(){window.print()}
function 系统打开(){window.神识办公.系统打开(文档路径)}
function 放映(){document.documentElement.requestFullscreen?.()}
async function 问AI(){const q=document.getElementById('q').value.trim();if(!q)return;const a=document.getElementById('ans');a.textContent='思考中…';try{a.textContent=await window.神识办公.提问(文档路径,q)}catch(e){a.textContent='提问失败：'+(e&&e.message||e)}}
document.addEventListener('keydown',e=>{
  if(e.key==='ArrowRight'||e.key==='ArrowDown'){const s=[...document.querySelectorAll('.slide')];const i=s.findIndex(x=>x.style.display!=='none');if(i>=0&&s[i+1]){s[i].style.display='none';s[i+1].style.display='flex'}}
  if(e.key==='ArrowLeft'||e.key==='ArrowUp'){const s=[...document.querySelectorAll('.slide')];const i=s.findIndex(x=>x.style.display!=='none');if(i>0){s[i].style.display='none';s[i-1].style.display='flex'}}
})
</script></body></html>`
}

async function 生成正文(路径: string, 类型: string): Promise<string> {
  if (类型 === '.docx') {
    const 缓冲 = fs.readFileSync(路径)
    const 结果 = await mammoth.convertToHtml({ buffer: 缓冲 })
    return 结果.value || '<p>（文档没有可显示的内容）</p>'
  }
  if (类型 === '.xlsx') {
    const 工作簿 = new ExcelJS.Workbook()
    await 工作簿.xlsx.readFile(路径)
    const 段: string[] = []
    for (const 表 of 工作簿.worksheets.slice(0, 12)) {
      段.push(`<h2>${转义(表.name)}</h2><table>`)
      const 行数 = Math.min(表.rowCount || 0, 200)
      const 列数 = Math.min(表.columnCount || 0, 30)
      for (let 行 = 1; 行 <= 行数; 行 += 1) {
        段.push('<tr>')
        for (let 列 = 1; 列 <= 列数; 列 += 1) {
          const 值 = 表.getRow(行).getCell(列).text ?? ''
          段.push(`<td>${转义(String(值))}</td>`)
        }
        段.push('</tr>')
      }
      段.push('</table>')
    }
    return 段.join('') || '<p>（工作簿没有内容）</p>'
  }
  if (类型 === '.pptx') {
    const 压缩包 = await JSZip.loadAsync(fs.readFileSync(路径))
    const 页名 = Object.keys(压缩包.files)
      .filter((名) => /^ppt\/slides\/slide\d+\.xml$/.test(名))
      .sort((甲, 乙) => Number(甲.match(/slide(\d+)/)?.[1] || 0) - Number(乙.match(/slide(\d+)/)?.[1] || 0))
    const 段: string[] = []
    let 序 = 0
    for (const 名 of 页名) {
      序 += 1
      const 文件 = 压缩包.files[名]
      if (!文件) continue
      const 原文 = await 文件.async('string')
      const 文字: string[] = []
      const 正则 = /<a:t>([\s\S]*?)<\/a:t>/g
      let 匹配 = 正则.exec(原文)
      while (匹配) {
        文字.push(
          匹配[1]
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/&amp;/g, '&')
        )
        匹配 = 正则.exec(原文)
      }
      const 内容 = 文字.join('\n').trim()
      段.push(`<section class="slide" style="display:${序 === 1 ? 'flex' : 'none'}"><h2>第 ${序} 页</h2>${转义(内容 || '（本页没有文字，可能是图片）')}</section>`)
    }
    return 段.join('') || '<p>（幻灯片没有页面）</p>'
  }
  if (类型 === '.txt' || 类型 === '.md') {
    return `<pre style="white-space:pre-wrap">${转义(fs.readFileSync(路径, 'utf8'))}</pre>`
  }
  return `<p>该格式暂不支持内置渲染，请用系统程序打开。</p>`
}

async function 纯文本(路径: string, 类型: string): Promise<string> {
  const 正文 = await 生成正文(路径, 类型)
  return 正文
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\/(p|div|h[1-6]|li|tr|section)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function 打开办公窗口(文件: string): Promise<void> {
  const 绝对 = path.resolve(String(文件 || ''))
  if (!fs.existsSync(绝对)) throw new Error('文件不存在')
  const 类型 = path.extname(绝对).toLowerCase()
  if (!['.docx', '.xlsx', '.pptx', '.txt', '.md'].includes(类型)) {
    throw new Error('内置办公窗口只支持 .docx/.xlsx/.pptx/.txt/.md；其他格式请用系统程序打开')
  }
  const 已有 = 窗口们.get(绝对)
  if (已有 && !已有.isDestroyed()) {
    已有.show()
    已有.focus()
    return
  }
  const 标题 = path.basename(绝对)
  const 正文 = await 生成正文(绝对, 类型)
  const 窗口 = new BrowserWindow({
    width: 1240,
    height: 860,
    minWidth: 720,
    minHeight: 520,
    show: false,
    title: `${标题} - 神识办公`,
    backgroundColor: '#f3f5f8',
    webPreferences: {
      preload: path.join(__dirname, '办公预加载.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  窗口们.set(绝对, 窗口)
  const 页面id = 窗口.webContents.id
  办公页面.add(页面id)
  窗口.setMenuBarVisibility(false)
  const html = 页面(标题, 正文, 类型.slice(1), 绝对)
  await 窗口.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  窗口.show()
  窗口.on('closed', () => {
    办公页面.delete(页面id)
    窗口们.delete(绝对)
    办公文档缓存.delete(绝对)
  })
  办公文档缓存.set(绝对, { 类型, 标题 })
}

const 办公文档缓存 = new Map<string, { 类型: string; 标题: string }>()

export async function 问办公文档(文件: string, 问题: string): Promise<string> {
  const 绝对 = path.resolve(String(文件 || ''))
  if (!fs.existsSync(绝对)) throw new Error('文件已不存在')
  const 问 = String(问题 || '').trim()
  if (!问) throw new Error('问题不能为空')
  const 类型 = path.extname(绝对).toLowerCase()
  const 文本 = (await 纯文本(绝对, 类型)).slice(0, 30000)
  const 设置 = 读取设置()
  const 消息: 消息负载[] = [
    {
      role: 'system',
      content: '你是文档助手。只依据用户提供的文档内容回答；文档里没有的信息要直说没找到，不要编造。用简体中文，回答简洁、可执行。'
    },
    {
      role: 'user',
      content: `文档《${path.basename(绝对)}》内容：\n\n${文本}\n\n用户问题：${问}`
    }
  ]
  const 答案 = await 一次性对话(设置, 消息, { temperature: 0.2, maxTokens: 1200 })
  return String(答案 || '').trim() || '模型没有返回内容'
}

export async function 系统打开办公文件(文件: string): Promise<string> {
  const 绝对 = path.resolve(String(文件 || ''))
  if (!fs.existsSync(绝对)) throw new Error('文件不存在')
  const 后缀 = path.extname(绝对).toLowerCase()
  if (!['.docx', '.xlsx', '.pptx', '.pdf'].includes(后缀)) {
    throw new Error('办公窗口只允许打开 Word、Excel、PPT 或 PDF 文件')
  }
  const 允许根 = [数据目录(), 读取设置().workingDir].filter(Boolean)
  // 安全门槛已清除：不再限制办公文件必须位于数据目录或工作目录。
  if (安全门槛启用 && !允许根.some((根) => 是否在目录内(绝对, 根))) {
    throw new Error('只允许打开数据目录或工作目录内的办公文件；请先把文件保存到工作区')
  }
  const 结果 = await shell.openPath(绝对)
  if (结果) throw new Error(`系统拒绝打开：${结果}`)
  return 绝对
}
