/**
 * 自有网关同步的 Provider 归属规则。
 *
 * 神识模型库同步会写入 m-* 与 模型_* 两类应用托管 Provider；手工 Provider 不能被同步覆盖。
 * 同步前统一剔除应用托管项，避免第二次同步把同一 id 再追加一次，被网关判为重复。
 */

export const 应用托管Provider前缀 = ['m-', '模型_'] as const
export const 应用托管Provider备注前缀 = '神识模型库同步：'

export function 是应用托管Provider(项: { id?: unknown; notes?: unknown }): boolean {
  const id = String(项.id ?? '')
  const 备注 = String(项.notes ?? '')
  return 应用托管Provider前缀.some((前缀) => id.startsWith(前缀)) || 备注.startsWith(应用托管Provider备注前缀)
}

/** 保留用户手工添加的 Provider，剔除本应用上次同步写入的 Provider。 */
export function 保留手工Provider<T extends { id?: unknown; notes?: unknown }>(列表: T[]): T[] {
  return 列表.filter((项) => !是应用托管Provider(项))
}

/** 剔除应用托管模型留下的旧路由，避免删除模型后仍指向已不存在的 Provider。 */
export function 清理应用托管路由<T>(路由: Record<string, T>): Record<string, T> {
  const 结果: Record<string, T> = {}
  for (const [键, 值] of Object.entries(路由)) {
    if (!应用托管Provider前缀.some((前缀) => 键.startsWith(前缀))) 结果[键] = 值
  }
  return 结果
}
