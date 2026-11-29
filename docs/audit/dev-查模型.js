/** 只读探查：当前数据根里有没有可用模型（不打印密钥内容，只看是否存在） */
const { app } = require('electron')
const path = require('path')

app.whenReady().then(() => {
  try {
    const 仓库 = require(path.join(process.cwd(), 'dist-main', '主进程', '数据层', '模型配置仓库.js'))
    const 列表 = 仓库.列出可路由模型()
    console.log('数据根: ' + (process.env.XM_DATA_ROOT || '默认'))
    console.log(
      '模型: ' +
        JSON.stringify(
          列表.map((项) => ({
            名称: 项.名称 || 项.name || '',
            模型: 项.模型 || 项.model || '',
            供应商: 项.供应商 || 项.provider || '',
            有密钥: Boolean(项.密钥 || 项.apiKey),
            启用: 项.启用 !== false
          }))
        )
    )
    const 当前 = 仓库.读取当前模型私密()
    console.log('当前模型: ' + (当前 ? `${当前.名称 || ''}/${当前.模型 || ''} 有密钥=${Boolean(当前.密钥 || 当前.apiKey)}` : '无'))
  } catch (错误) {
    console.log('[失败] ' + (错误 && 错误.message ? 错误.message : String(错误)))
  }
  app.exit(0)
})
