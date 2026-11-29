// 把所有界面可见的异常统一转成中文；原始错误保留在控制台供排查。
const 规则表: Array<[RegExp, string]> = [
  [/(?:HTTP\s*)?401(?:\s*Unauthorized)?|\binvalid[_ ]api[_ ]key\b|incorrect[_ ]api[_ ]key|authentication\s*failed|unauthorized/i, 'API Key 无效或已过期（401），请重新填写'],
  [/(?:HTTP\s*)?402(?:\s*Payment\s*Required)?|\bpayment[_ ]required\b|insufficient[_ ](?:balance|funds|credit)|account\s*balance\s*(?:is\s*)?insufficient|余额不足|欠费/i, '账户余额不足（402），请充值或换一个可用模型'],
  [/(?:HTTP\s*)?403(?:\s*Forbidden)?|\binsufficient\s*permission\b|\baccess\s*denied\b|forbidden/i, '请求被拒绝（403），请检查 API Key 权限或访问白名单'],
  [/(?:HTTP\s*)?404(?:\s*Not\s*Found)?|\bmodel[_ ]not[_ ]found\b|does\s*not\s*exist|no\s*such\s*model/i, '接口地址或模型不存在（404），请检查 Base URL 和模型 ID'],
  [/(?:HTTP\s*)?400(?:\s*Bad\s*Request)?|\binvalid\s*request\b|bad\s*request/i, '请求格式不正确（400），请检查填写内容'],
  [/(?:HTTP\s*)?408(?:\s*Request\s*Timeout)?|request\s*timeout/i, '请求超时（408），请检查网络或服务商响应'],
  [/(?:HTTP\s*)?409(?:\s*Conflict)?|\bconflict\b/i, '请求冲突（409），请刷新后重试'],
  [/(?:HTTP\s*)?413(?:\s*Payload\s*Too\s*Large)?|request\s*entity\s*too\s*large/i, '请求内容过大（413），请减少输入或附件'],
  [/(?:HTTP\s*)?415(?:\s*Unsupported\s*Media\s*Type)?/i, '请求格式不受支持（415），请检查请求头或文件类型'],
  [/(?:HTTP\s*)?422(?:\s*Unprocessable\s*Entity)?|validation\s*(?:failed|error)/i, '参数校验未通过（422），请检查填写内容'],
  [/(?:HTTP\s*)?429(?:\s*Too\s*Many\s*Requests)?|\btoo\s*many\s*requests\b|rate\s*limit|ratelimit|insufficient[_ ]quota|billing/i, '请求过于频繁或额度不足（429），请稍后再试或检查账户余额'],
  [/(?:HTTP\s*)?5\d\d(?:\s+Internal\s+Server\s+Error|\s+Bad\s+Gateway|\s+Service\s+Unavailable|\s+Gateway\s+Timeout)?|internal\s*server\s*error|bad\s*gateway|service\s*unavailable|gateway\s*timeout/i, '服务商内部错误（5xx），请稍后重试'],
  [/context\s*length|maximum\s*context|too\s*many\s*tokens|prompt\s*is\s*too\s*long/i, '上下文长度超出模型上限，请缩短输入或调小上下文长度'],
  [/ECONNREFUSED|connection\s*refused/i, '无法连接到接口地址，目标服务未启动或端口不正确'],
  [/ENOTFOUND|EAI_AGAIN|getaddrinfo|dns\s*lookup/i, '无法解析服务器地址，请检查 Base URL 和网络连接'],
  [/ETIMEDOUT|ESOCKETTIMEDOUT|timed?\s*out|timeout/i, '请求超时，请检查网络连接或服务商响应'],
  [/ECONNRESET|socket\s*hang\s*up|connection\s*reset/i, '连接被中断，请稍后重试'],
  [/certificate|CERT_|SSL|TLS|self[- ]signed/i, '安全证书校验失败，请检查代理或证书设置'],
  [/CORS|cross[- ]origin/i, '跨域请求被拒绝，请检查服务商是否允许该接口'],
  [/fetch\s*failed|failed\s*to\s*fetch|NetworkError|network\s*error|ERR_NETWORK|offline/i, '网络请求失败，请检查网络连接和接口地址'],
  [/ENOENT|no\s*such\s*file|file\s*not\s*found|path\s*not\s*found/i, '文件或目录不存在，请检查路径'],
  [/EACCES|EPERM|permission\s*denied|not\s*permitted|access\s*is\s*denied/i, '没有访问权限，请检查文件权限或以管理员身份运行'],
  [/EBUSY|resource\s*busy|file\s*is\s*busy/i, '文件正被占用，请关闭相关程序后重试'],
  [/ENOSPC|no\s*space\s*left|disk\s*full/i, '磁盘空间不足，请清理空间后重试'],
  [/SQLITE_BUSY|database\s*is\s*locked|database\s*locked/i, '数据库正被占用，请稍后重试'],
  [/UNIQUE\s*constraint\s*failed|duplicate\s*key|already\s*exists/i, '数据已存在，不能重复保存'],
  [/FOREIGN\s*KEY\s*constraint\s*failed|foreign\s*key/i, '关联数据不存在或已失效，请刷新后重试'],
  [/no\s*such\s*table|table.*does\s*not\s*exist/i, '数据表缺失，请重启应用或执行数据库修复'],
  [/SQLITE_CORRUPT|database\s*disk\s*image\s*is\s*malformed/i, '数据库文件损坏，请从备份恢复数据目录'],
  [/disk\s*I\/O\s*error|input\/output\s*error|EIO/i, '磁盘读写失败，请检查磁盘或数据目录'],
  [/Cannot\s*find\s*module|module\s*not\s*found/i, '缺少运行组件，请重新安装或修复应用'],
  [/is\s*not\s*a\s*function|is\s*not\s*defined|undefined\s*is\s*not|Cannot\s*read\s*propert(?:y|ies)|null\s*is\s*not\s*an\s*object/i, '程序内部状态异常，请重启应用后重试'],
  [/Unexpected\s*token|JSON\.parse|invalid\s*JSON|parse\s*error/i, '数据格式解析失败，请检查接口返回内容'],
  [/Invalid\s*URL|URL\s*is\s*invalid|relative\s*URL/i, '接口地址格式不正确，请填写完整的 http:// 或 https:// 地址'],
  [/API\s*key\s*(?:is\s*)?(?:required|missing)|missing\s*api\s*key/i, '请填写 API Key'],
  [/model\s*(?:is\s*)?(?:required|missing)|missing\s*model/i, '请填写或选择模型 ID'],
  [/unsupported|not\s*supported/i, '当前环境不支持该操作'],
  [/aborted|abort\s*error|cancell?ed|canceled/i, '操作已取消'],
  [/unknown\s*error|unexpected\s*error|something\s*went\s*wrong/i, '未知错误，请稍后重试'],
  [/failed\s*to\s*load|load\s*failed/i, '加载失败，请刷新后重试'],
  [/failed\s*to\s*save|save\s*failed/i, '保存失败，请检查数据目录权限'],
  [/failed\s*to\s*connect|connect\s*failed|connection\s*failed/i, '连接失败，请检查接口地址和网络']
]

function 取文本(输入: unknown): string {
  if (输入 instanceof Error) return 输入.message || 输入.name || ''
  if (typeof 输入 === 'string') return 输入
  if (输入 == null) return ''
  try {
    return String(输入)
  } catch {
    return ''
  }
}

export function 转中文错误(输入: unknown): string {
  const 原文 = 取文本(输入).replace(/\s+/g, ' ').trim()
  if (!原文) return '操作失败，请稍后重试'
  if (!/[A-Za-z]/.test(原文)) return 原文
  try {
    console.warn('[小M错误]', 原文)
  } catch {
    // 控制台不可用时忽略
  }

  let 结果 = 原文
    .replace(/^Error invoking remote method\s*['"][^'"]*['"]\s*:\s*/i, '')
    .replace(/^(?:UnhandledPromiseRejection|Error|TypeError|RangeError|ReferenceError|SyntaxError|AggregateError)\s*:\s*/i, '')
    .replace(/^[A-Za-z][A-Za-z ]*(?:Exception|Error)\s*:\s*/i, '')

  // 命中已知错误类型时，直接给出中文结论；英文细节不再展示。
  let 命中: [RegExp, string] | null = null
  let 命中位置 = 0
  for (const 项 of 规则表) {
    const 匹配 = 项[0].exec(结果)
    if (匹配 && 匹配.index >= 0) {
      命中 = 项
      命中位置 = 匹配.index
      break
    }
  }

  if (命中) {
    const 前缀 = 结果.slice(0, 命中位置)
      .replace(/[A-Za-z]+/g, '')
      .replace(/['"`]/g, '')
      .replace(/[《》【】[\]]/g, '')
      .replace(/\s+/g, '')
      .replace(/[：:，,。;；\-—_/\\]+/g, '：')
      .replace(/^：+|：+$/g, '')
      .slice(0, 24)
    if (/[\u3400-\u9fff]/.test(前缀)) return `${前缀}：${命中[1]}`
    return 命中[1]
  }

  // 没有命中规则时，保留中文原文；纯英文则给中文兜底。
  if (/[\u3400-\u9fff]/.test(结果)) {
    const 冒号后 = 结果.match(/^(.+?[：:])\s*([A-Za-z][^：:]*)$/)
    if (冒号后 && !/[\u3400-\u9fff]/.test(冒号后[2])) {
      return `${冒号后[1]}操作失败（详情见诊断日志）`
    }
    return 结果
      .replace(/\b[A-Za-z]*(?:Error|Exception)\b/g, '')
      .replace(/\b[A-Z][A-Z0-9_]{3,}\b/g, '')
      .replace(/[A-Za-z]+(?:\s+[A-Za-z]+){3,}/g, '（详情见诊断日志）')
      .replace(/[：:]\s*[，,。]?/g, '：')
      .replace(/\s+/g, ' ')
      .trim() || '操作失败，请稍后重试'
  }

  return '操作失败，系统返回了无法识别的错误，请查看诊断日志后重试。'
}
