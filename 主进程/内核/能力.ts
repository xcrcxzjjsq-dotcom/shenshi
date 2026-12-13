/**
 * 能力取用：模块拿别人能力的唯一入口。
 *
 * 这是内核六件事里「能力调用」的最薄实现：只做三件事——
 *   1. 把「能力名 + 调用方」绑成一个函数，调用时才解析容器
 *   2. 容器不存在时立刻报错，而不是静默返回 undefined
 *   3. 其余全部交给 能力容器（存在性、允许调用方名单）
 *
 * 为什么返回闭包而不是直接返回实现：
 *   模块顶层 import 期内核往往还没装配，直接取实现会拿到 undefined。
 *   闭包把解析推迟到第一次真正调用，装配顺序就不再是 import 顺序的负担。
 *
 * 为什么不做本地缓存：
 *   容器在装配完成后不再变化，每次调用只是一次 Map.get 和一次数组 includes，
 *   相对一次文件读写或子进程启动可以忽略。少一层缓存就少一处「缓存与容器不一致」。
 */

import { 内核宿主 } from './实例'

export function 取能力<签名 extends (...参数: any[]) => any>(能力名: string, 调用方: string): 签名 {
  return function (this: unknown, ...参数: unknown[]) {
    const 引擎 = 内核宿主.当前
    if (!引擎) throw new Error(`内核尚未装配，无法调用能力：${能力名}`)
    return 引擎.容器.调用(能力名, 调用方, ...参数)
  } as unknown as 签名
}

/**
 * 能力取模块：数据层按仓库粒度暴露能力时，调用方拿到的是模块对象而不是单个函数。
 *
 * 返回的 Proxy 在属性访问时给出包装函数，调用时才解析容器并转发到模块对应方法。
 * 这样顶层解构不会触发容器解析，又能保留原模块的类型签名。
 *
 * 注意：非函数属性（常量）不要从这里解构——解构会拿到包装函数而不是值。
 * 常量仍应直接 import，它们是配置值，不是实现。
 */
export function 取能力模块<模块 extends object>(能力名: string, 调用方: string): 模块 {
  return new Proxy(
    {},
    {
      get(_目标, 键) {
        return function (...参数: unknown[]) {
          const 引擎 = 内核宿主.当前
          if (!引擎) throw new Error(`内核尚未装配，无法调用能力：${能力名}`)
          const 实现 = 引擎.容器.调用(能力名, 调用方) as Record<PropertyKey, unknown>
          const 值 = 实现[键]
          if (typeof 值 !== 'function') return 值
          return (值 as (...项: unknown[]) => unknown)(...参数)
        }
      }
    }
  ) as unknown as 模块
}

/**
 * 能力取对象：能力实现是一个返回对象的方法组。
 *
 * 顶层只创建 Proxy，真正访问方法时才调用能力工厂；避免模块 import 期就
 * 触发「内核尚未装配」，也避免每个调用点重复解析容器。工厂的调用方在
 * 首次访问时固定，之后容器只负责按该调用方鉴权。
 */
export function 取能力对象<对象 extends object>(能力名: string, 调用方: string): 对象 {
  let 实例: 对象 | null = null
  return new Proxy(
    {},
    {
      get(_目标, 键) {
        if (!实例) 实例 = 取能力<() => 对象>(能力名, 调用方)()
        const 值 = 实例[键 as keyof 对象]
        return typeof 值 === 'function' ? (值 as (...参数: unknown[]) => unknown).bind(实例) : 值
      }
    }
  ) as unknown as 对象
}
