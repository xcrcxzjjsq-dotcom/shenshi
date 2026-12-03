/**
 * 统一的用户可见错误文本。
 *
 * IPC 抛错会带 `Error invoking remote method '通道':` 前缀，直接展示既长又没有信息量。
 * 这里统一剥离技术前缀，并把常见网络 / 鉴权 / 超时错误翻成可执行的中文提示。
 * 无法识别的错误保留原文，方便用户复制给开发者排查。
 */
export function 错误文本(错误: unknown): string {
  const 原文 = 错误 instanceof Error ? 错误.message : String(错误 ?? '')
  const 净 = 原文
    .replace(/^Error invoking remote method '[^']+':\s*/, '')
    .replace(/^Error:\s*/, '')
    .trim()
  if (!净) return '操作没有完成，请稍后重试'
  if (/ECONNREFUSED/i.test(净)) return '连接被拒绝：请确认本地服务已启动、端口正确'
  if (/ENOTFOUND|EAI_AGAIN|fetch failed|网络不可达|没有到主机的路由/i.test(净)) {
    return '网络连接失败：请检查网络、代理或接口地址'
  }
  if (/HTTP\s*4100|状态码\s*4100/i.test(净)) return '模型请求被拒绝：模型可能未开通，或 Key 与接口不匹配'
  if (/HTTP\s*401|Unauthorized|鉴权失败/i.test(净)) return '鉴权失败：请检查 API Key 或访问凭据'
  if (/HTTP\s*403|Forbidden/i.test(净)) return '没有访问权限：请检查账号、权限或模型授权'
  if (/HTTP\s*404|Not Found/i.test(净)) return '接口不存在：请检查地址或模型路径'
  if (/HTTP\s*429|too many requests|请求过于频繁/i.test(净)) return '请求过于频繁或额度不足：请稍后重试'
  if (/HTTP\s*5\d\d|Bad Gateway|Service Unavailable|Gateway Timeout/i.test(净)) {
    return '上游服务暂时不可用：请稍后重试'
  }
  if (/timeout|timed out|超时/i.test(净)) return '请求超时：请检查网络或稍后重试'
  // 内部安全 / 运行时异常：不向用户暴露技术细节，统一给可执行提示
  if (/拒绝来自未知页面|未知页面|IPC|ipcMain|contextBridge|webContents/i.test(净)) {
    return '当前操作未能完成，请重启应用后重试'
  }
  if (/Cannot read properties|is not a function|is not defined|undefined is not|null is not|Cannot set properties/i.test(净)) {
    return '操作遇到问题，请稍后重试；若反复出现请重启应用'
  }
  return 净
}
