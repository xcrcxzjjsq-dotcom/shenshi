/**
 * 全局路径约定。
 *
 * 这里只回答「路径怎么算」，不碰「数据怎么读写」。
 *
 * 为什么放在基础层而不是数据层：
 *   它不持有业务状态、不碰数据库、不读设置，只依赖 node 与 electron。
 *   让几十个域为了拼一个路径去 import 数据层，会把「模块边界」和
 *   「路径约定」混成一件事——数据层是业务模块，而路径是全项目约定。
 *
 * 基础层与内核一样受门禁保护：只能依赖 node:、electron 和基础层自己。
 */

import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { 数据根目录, 数据子目录 } from './数据根'

/** 统一数据根目录：安装目录\设置（可在设置页更换） */
export function 数据目录(): string {
  return 数据根目录()
}

/** 默认工作目录：软件数据目录/工作区 */
export function 默认工作目录(): string {
  return 数据子目录('工作区')
}

/** 旧版默认工作目录：我的文档/神识工作区，仅用于把未改过的旧默认迁移到软件目录 */
export function 旧默认工作目录(): string {
  return path.join(app.getPath('documents'), '神识工作区')
}

/** 默认下载目录：软件数据目录/下载 */
export function 默认下载目录(): string {
  return 数据子目录('下载')
}

/** 主数据库文件路径：数据根目录/数据/小M.db */
export function 数据库路径(): string {
  return path.join(数据子目录('数据'), '小M.db')
}
