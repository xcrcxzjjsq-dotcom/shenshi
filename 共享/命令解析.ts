/**
 * shell 命令解析（纯函数，便于单测）。
 * 用途只有一件事：把一条命令里「可能启动程序」的片段完整找出来，供命令风险判定与审计摘要复用。
 * 攻击面来自解析漏洞：换行、单个 &、cmd /c 都能带出第二段程序，这里必须全部拆开。
 */

/**
 * 按 shell 语义把一条命令拆成「可能启动程序的片段」。
 * 覆盖换行、`&&`、`||`、单个 `&`、`|`、`;`；引号内的分隔符不拆。
 * `2>&1` 这类重定向里的 `&` 不算分隔符，否则会被误判成第二段命令。
 */
export function 拆命令段(命令: string): string[] {
  const 段: string[] = []
  let 当前 = ''
  let 引号 = ''
  for (const 字 of 命令) {
    if (引号) {
      当前 += 字
      if (字 === 引号) 引号 = ''
      continue
    }
    if (字 === '"' || 字 === "'") {
      引号 = 字
      当前 += 字
      continue
    }
    if (字 === '\n' || 字 === '\r' || 字 === '|' || 字 === ';') {
      if (当前.trim()) 段.push(当前.trim())
      当前 = ''
      continue
    }
    if (字 === '&') {
      // 2>&1 / 1>&2：重定向里的 & 不是命令分隔符
      if (当前.trimEnd().endsWith('>')) {
        当前 += 字
        continue
      }
      if (当前.trim()) 段.push(当前.trim())
      当前 = ''
      continue
    }
    当前 += 字
  }
  if (当前.trim()) 段.push(当前.trim())
  return 段
}

/** 按空白分词并去掉引号，保留引号内的空格与分隔符 */
export function 分词(段: string): string[] {
  const 词: string[] = []
  let 当前 = ''
  let 引号 = ''
  for (const 字 of 段) {
    if (引号) {
      if (字 === 引号) {
        引号 = ''
        continue
      }
      当前 += 字
      continue
    }
    if (字 === '"' || 字 === "'") {
      引号 = 字
      continue
    }
    if (/\s/.test(字)) {
      if (当前) {
        词.push(当前)
        当前 = ''
      }
      continue
    }
    当前 += 字
  }
  if (当前) 词.push(当前)
  return 词
}

const 外壳程序 = /^(?:cmd|cmd\.exe|powershell|powershell\.exe|pwsh|pwsh\.exe|sh|bash)$/i

/**
 * 从一条 shell 命令里提取会实际启动的程序名，用于审计摘要与风险判定。
 * cmd /c、powershell -Command 后面还能再带一段命令，必须拆开递归解析，
 * 否则白名单只校验了外壳本身。
 */
export function 提取可执行程序(命令: string, 深度 = 0): string[] {
  if (深度 > 3) return []
  const 结果: string[] = []
  for (const 段 of 拆命令段(命令)) {
    const 词 = 分词(段)
    if (!词.length) continue
    const 程序 = 词[0].trim()
    if (!程序) continue
    const 基名 = 程序.replace(/^.*[\\/]/, '').toLowerCase()
    if (外壳程序.test(基名)) {
      // 外壳只有 /c、-c、-Command 之后的才是真正要执行的命令
      const 余 = 词.slice(1)
      const 位置 = 余.findIndex((项) => /^(?:\/c|-c|-command|--command)$/i.test(项))
      if (位置 >= 0) {
        结果.push(...提取可执行程序(余.slice(位置 + 1).join(' '), 深度 + 1))
      } else {
        结果.push(基名)
      }
      continue
    }
    if (/^[A-Za-z_][\w.-]*$/.test(程序) && !/\.exe$/i.test(程序)) {
      // PowerShell 命令或 cmd 内建命令：按可执行名同样纳入白名单
      结果.push(程序.toLowerCase())
    } else {
      结果.push(基名)
      结果.push(程序.toLowerCase())
    }
  }
  return [...new Set(结果)]
}
