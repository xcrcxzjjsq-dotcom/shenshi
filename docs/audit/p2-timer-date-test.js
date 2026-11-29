/* 临时验证：每月 31 日在短月按当月最后一天执行，不顺延到下月 */
const { app } = require('electron')
const path = require('node:path')

function 断言(条件, 文本) {
  if (!条件) throw new Error(文本)
  console.log('OK ' + 文本)
}

app.whenReady().then(() => {
  try {
    const { 计算下次运行 } = require(path.join(process.cwd(), 'dist-main/主进程/定时/定时仓库.js'))
    const 任务 = {
      id: 't',
      标题: '每月 31 日',
      提示词: '',
      重复: '每月',
      时间: '09:00',
      星期: 1,
      日期: 31,
      一次时间: 0,
      能力: '只读',
      启用: true,
      下次运行: 0,
      上次运行: 0,
      上次状态: '',
      上次结果: '',
      运行次数: 0,
      失败次数: 0
    }
    const 二月 = new Date(2027, 1, 1, 0, 0, 0, 0).getTime()
    const 下一次 = new Date(计算下次运行(任务, 二月))
    断言(下一次.getMonth() === 1, '2027 年 2 月有排期')
    断言(下一次.getDate() === 28, '31 日在 2027 年 2 月压到 28 日执行，不顺延到 3 月')
    断言(下一次.getHours() === 9 && 下一次.getMinutes() === 0, '执行时间保持 09:00')

    const 闰年二月 = new Date(2028, 1, 1, 0, 0, 0, 0).getTime()
    const 闰年下一次 = new Date(计算下次运行(任务, 闰年二月))
    断言(闰年下一次.getDate() === 29, '2028 年闰年 2 月压到 29 日执行')

    console.log('P2_TIMER_DATE_OK')
    app.quit()
  } catch (错误) {
    console.error('P2_TIMER_DATE_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(1)
  }
})
