'use strict'

/**
 * 神识不使用 electron-updater，更新由设置里的 latest.json 链路负责。
 * electron-builder v27 会因仓库信息自动写入 app-update.yml；这里在打包后删除，
 * 避免安装包里留下一个没有代码读取的自动更新清单。
 */
async function 清理自动更新清单(context) {
  const 路径 = require('node:path').join(context.appOutDir, 'resources', 'app-update.yml')
  try {
    require('node:fs').rmSync(路径, { force: true })
  } catch (错误) {
    console.warn(`[清理自动更新清单] 删除失败：${错误 instanceof Error ? 错误.message : String(错误)}`)
  }
}

module.exports = 清理自动更新清单
module.exports.default = 清理自动更新清单
