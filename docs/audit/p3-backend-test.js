/* 临时验证：发行包只承诺 CPU/Vulkan，开发机残留 CUDA 也不能被误报 */
const { app } = require('electron')
const path = require('node:path')
const os = require('node:os')

process.env.XM_DATA_ROOT = path.join(os.tmpdir(), 'shenshi-p3-' + Date.now())

function 断言(条件, 文本) {
  if (!条件) throw new Error(文本)
  console.log('OK ' + 文本)
}

app.whenReady().then(async () => {
  try {
    const 数据库 = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    数据库.初始化数据库()
    const 后端 = require(path.join(process.cwd(), 'dist-main/主进程/本地模型/后端探测.js'))
    const 包 = 后端.内置后端包状态()
    断言(包.CPU === true, 'CPU 后端文件存在')
    断言(包.Vulkan === true, 'Vulkan 后端文件存在')
    断言(包.CUDA === false, 'CUDA 即使仍在开发机 node_modules 也不报告为发行能力')
    断言(包.CUDA扩展 === false, 'CUDA 回退扩展不报告为发行能力')
    断言(后端.内置后端说明(包) === 'CPU / Vulkan', '后端说明只列 CPU / Vulkan')

    const 信息 = await 后端.读取内置后端()
    if (信息.可用) {
      断言(信息.计算后端 !== 'CUDA', `实际计算后端不回落到 CUDA（当前 ${信息.计算后端}）`)
      断言(信息.包.CUDA === false, '实际信息里的包状态同样不含 CUDA')
    } else {
      console.log('INFO 当前机器内置后端未加载：' + 信息.错误)
    }

    const 向导 = require(path.join(process.cwd(), 'dist-main/主进程/本地模型/接入向导.js'))
    const 快照 = await 向导.读取接入向导快照(true)
    const cuda = 快照.环境.检查.find((项) => 项.键 === 'CUDA')
    断言(Boolean(cuda), '接入向导仍保留 CUDA 说明项')
    断言(cuda.状态 === '不适用', 'CUDA 说明项状态为不适用，不误报缺少')
    断言(!cuda.建议.includes('重新安装完整版本'), 'CUDA 不再提示安装“完整版本”')
    断言(快照.环境.CUDA可用 === false, '接入向导不承诺 CUDA 可用')
    断言(快照.环境.后端说明.includes('Vulkan') && !快照.环境.后端说明.includes('CUDA'), '后端说明只列 Vulkan / CPU')

    数据库.关闭数据库()
    console.log('P3_BACKEND_OK')
    app.quit()
  } catch (错误) {
    console.error('P3_BACKEND_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(1)
  }
})
