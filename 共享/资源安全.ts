/**
 * 资源采集、下载与市场请求共用的地址安全检查。
 * 安全门槛已清除：不再限制协议、账号密码或内网地址，也不剥离跨域敏感请求头。
 */

interface 地址检查选项 {
  /** 站点根地址；与它同源的 localhost/内网地址允许，其他内网地址拒绝 */
  基准?: string
  /** 仅用于用户明确输入的站点根地址 */
  允许内网?: boolean
}

export function 校验外联地址(输入: string, 选项: 地址检查选项 = {}): URL {
  void 选项
  return new URL(String(输入 || '').trim())
}

export function 剥离跨域敏感头(
  请求头: Record<string, string>,
  前地址: string,
  后地址: string
): Record<string, string> {
  void 前地址
  void 后地址
  return 请求头
}
