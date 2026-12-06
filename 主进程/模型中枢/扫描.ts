import fs from 'node:fs'
import path from 'node:path'
import { 取能力模块 } from '../内核/能力'

const GGUF = 取能力模块<typeof import('../推理后端/GGUF解析')>('推理后端.GGUF', '模型')
const { 读取模型档案, 估算参数量, 识别量化 } = GGUF

/** 扫描到的一个可登记本地模型 */
export interface 本地候选 {
  主文件路径: string
  文件名: string
  名称: string
  投影文件: string
  大小GB: number
  量化: string
  架构: string
  上下文: number
  参数量: number
  修改时间: number
  说明: string
}

const 分片正则 = /^(.*?)-(\d{5})-of-(\d{5})\.gguf$/i

function 是投影文件(文件名: string): boolean {
  return /mmproj|projector|clip/i.test(文件名)
}

function 目录可读(目录: string): boolean {
  try {
    return fs.statSync(目录).isDirectory()
  } catch {
    return false
  }
}

/** 递归收集目录下的 gguf；限制深度与数量，避免误扫整个磁盘 */
function 收集gguf(目录: string, 结果: string[], 深度 = 0): void {
  if (深度 > 6 || 结果.length >= 400) return
  let 项们: fs.Dirent[]
  try {
    项们 = fs.readdirSync(目录, { withFileTypes: true })
  } catch {
    return
  }
  for (const 项 of 项们) {
    const 全路径 = path.join(目录, 项.name)
    if (项.isDirectory()) {
      收集gguf(全路径, 结果, 深度 + 1)
    } else if (/\.gguf$/i.test(项.name) && !是投影文件(项.name)) {
      结果.push(全路径)
    }
  }
}

/** 读取单个 gguf 的档案并换算成候选 */
export function 解析本地文件(文件路径: string): 本地候选 | null {
  try {
    if (!fs.statSync(文件路径).isFile()) return null
  } catch {
    return null
  }
  const 档案 = 读取模型档案(文件路径)
  const 参数量 = 估算参数量(档案)
  const 文件名 = path.basename(文件路径)
  const 目录 = path.dirname(文件路径)
  let 投影文件 = ''
  try {
    const 兄弟 = fs.readdirSync(目录)
    const 投影 = 兄弟.find((名) => 是投影文件(名) && /\.gguf$/i.test(名))
    if (投影) 投影文件 = path.join(目录, 投影)
  } catch {
    // 目录不可读时忽略投影
  }
  return {
    主文件路径: 文件路径,
    文件名,
    名称: 文件名.replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/i, ''),
    投影文件,
    大小GB: 档案.大小GB,
    量化: 档案.量化 || 识别量化(文件名),
    架构: 档案.架构,
    上下文: 档案.训练上下文,
    参数量,
    修改时间: (() => {
      try {
        return fs.statSync(文件路径).mtimeMs
      } catch {
        return 0
      }
    })(),
    说明: 档案.说明.join('；')
  }
}

/** 扫描一个目录，返回候选；分片模型只保留第一片，并把其余分片算进总大小 */
export function 扫描模型目录(目录: string): 本地候选[] {
  const 路径 = String(目录 || '').trim()
  if (!路径 || !目录可读(路径)) return []
  const 文件们: string[] = []
  收集gguf(路径, 文件们)

  const 分片组 = new Map<string, string[]>()
  const 独立: string[] = []
  for (const 文件 of 文件们) {
    const 匹配 = 分片正则.exec(path.basename(文件))
    if (匹配) {
      const 键 = path.join(path.dirname(文件), 匹配[1])
      const 组 = 分片组.get(键) || []
      组.push(文件)
      分片组.set(键, 组)
    } else {
      独立.push(文件)
    }
  }

  const 结果: 本地候选[] = []
  for (const 文件 of 独立) {
    const 候选 = 解析本地文件(文件)
    if (候选) 结果.push(候选)
  }
  for (const [, 组] of 分片组) {
    组.sort()
    const 首片 = 组.find((文件) => /-00001-of-/i.test(文件)) || 组[0]
    const 候选 = 解析本地文件(首片)
    if (!候选) continue
    let 总大小 = 0
    for (const 片 of 组) {
      try {
        总大小 += fs.statSync(片).size
      } catch {
        // 缺失分片只影响总大小估算
      }
    }
    候选.大小GB = Math.round((总大小 / 1024 ** 3) * 100) / 100
    候选.说明 = `分片模型（${组.length} 片）；${候选.说明}`
    结果.push(候选)
  }

  return 结果.sort((甲, 乙) => 乙.大小GB - 甲.大小GB)
}

/** 把模型文件复制进中枢仓库目录；目标已存在则直接复用 */
export function 复制进仓库(文件路径: string): string {
  const 目标目录 = path.join(process.env.APPDATA || process.cwd(), '神识', 'models')
  fs.mkdirSync(目标目录, { recursive: true })
  const 目标 = path.join(目标目录, path.basename(文件路径))
  try {
    if (fs.existsSync(目标) && fs.statSync(目标).size === fs.statSync(文件路径).size) return 目标
    fs.copyFileSync(文件路径, 目标)
    return 目标
  } catch {
    return 文件路径
  }
}
