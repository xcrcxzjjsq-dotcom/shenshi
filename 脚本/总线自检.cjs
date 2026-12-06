/**
 * 命令总线自检：纯 node 跑，不依赖 electron。
 * 验证洋葱顺序、闸门拦截、重复 next、未注册通道、异步与统计。
 *
 * 运行：node 脚本/总线自检.cjs
 */

const path = require('node:path')
const { 命令总线 } = require(path.join(__dirname, '..', 'dist-main', '主进程', '内核', '命令总线.js'))

let 失败数 = 0
function 断言(条件, 说明) {
  if (条件) console.log(`  ✓ ${说明}`)
  else {
    失败数 += 1
    console.log(`  ✗ ${说明}`)
  }
}

async function 主流程() {
  console.log('================ 命令总线自检 ================')

  // 1. 基本注册与调用
  console.log('\n【1】注册与调用')
  {
    const 总线 = new 命令总线()
    总线.注册('测试:加法', (_事件, 甲, 乙) => 甲 + 乙)
    断言(总线.通道数() === 1, '通道数为 1')
    断言(总线.调用('测试:加法', {}, 2, 3) === 5, '调用返回 5')
  }

  // 2. 洋葱顺序
  console.log('\n【2】洋葱顺序')
  {
    const 总线 = new 命令总线()
    const 轨迹 = []
    总线.使用('甲', (_上下文, 下一个) => {
      轨迹.push('甲进')
      const 值 = 下一个()
      轨迹.push('甲出')
      return 值
    })
    总线.使用('乙', (_上下文, 下一个) => {
      轨迹.push('乙进')
      const 值 = 下一个()
      轨迹.push('乙出')
      return 值
    })
    总线.注册('测试:洋葱', () => {
      轨迹.push('处理')
      return 'ok'
    })
    const 值 = 总线.调用('测试:洋葱', {})
    断言(值 === 'ok', '返回值透传')
    断言(
      轨迹.join(',') === '甲进,乙进,处理,乙出,甲出',
      `顺序正确：${轨迹.join('→')}`
    )
  }

  // 3. 闸门拦截
  console.log('\n【3】闸门拦截')
  {
    const 总线 = new 命令总线()
    let 处理执行 = false
    总线.使用('拦', () => {
      throw new Error('拒绝访问')
    })
    总线.注册('测试:拦', () => {
      处理执行 = true
      return 1
    })
    let 抛错 = ''
    try {
      总线.调用('测试:拦', {})
    } catch (错误) {
      抛错 = 错误.message
    }
    断言(抛错 === '拒绝访问', '中间件抛错被透传')
    断言(!处理执行, '被拦住时处理函数没执行')
  }

  // 4. 重复 next
  console.log('\n【4】重复 next')
  {
    const 总线 = new 命令总线()
    总线.使用('坏中间件', (_上下文, 下一个) => {
      下一个()
      return 下一个()
    })
    总线.注册('测试:重复', () => 1)
    let 抛错 = ''
    try {
      总线.调用('测试:重复', {})
    } catch (错误) {
      抛错 = 错误.message
    }
    断言(/重复调用了 next/.test(抛错), '重复 next 被拒绝')
  }

  // 5. 未注册通道
  console.log('\n【5】未注册通道')
  {
    const 总线 = new 命令总线()
    let 抛错 = ''
    try {
      总线.调用('不存在:通道', {})
    } catch (错误) {
      抛错 = 错误.message
    }
    断言(/通道未注册/.test(抛错), '未注册通道被拒绝')
  }

  // 6. 异步处理
  console.log('\n【6】异步处理')
  {
    const 总线 = new 命令总线()
    总线.注册('测试:异步', async () => {
      await new Promise((解决) => setTimeout(解决, 20))
      return '异步结果'
    })
    const 值 = await 总线.调用('测试:异步', {})
    断言(值 === '异步结果', '异步处理正确 resolve')
    const 统计 = 总线.统计快照().find((项) => 项.通道 === '测试:异步')
    断言(Boolean(统计) && 统计.调用 === 1, '异步调用被统计到')
  }

  // 7. 异步失败也统计
  console.log('\n【7】异步失败统计')
  {
    const 总线 = new 命令总线()
    总线.注册('测试:异步失败', async () => {
      throw new Error('异步炸了')
    })
    let 抛错 = ''
    try {
      await 总线.调用('测试:异步失败', {})
    } catch (错误) {
      抛错 = 错误.message
    }
    断言(抛错 === '异步炸了', '异步错误被透传')
    const 统计 = 总线.统计快照().find((项) => 项.通道 === '测试:异步失败')
    断言(Boolean(统计) && 统计.失败 === 1, '失败次数被统计')
  }

  // 8. 中间件重名
  console.log('\n【8】中间件重名')
  {
    const 总线 = new 命令总线()
    总线.使用('同名', (_上下文, 下一个) => 下一个())
    let 抛错 = ''
    try {
      总线.使用('同名', (_上下文, 下一个) => 下一个())
    } catch (错误) {
      抛错 = 错误.message
    }
    断言(/中间件重名/.test(抛错), '中间件重名被拒绝')
  }

  console.log('\n================ 结果 ================')
  if (失败数 === 0) {
    console.log('全部通过：总线管道语义正确。')
    process.exit(0)
  } else {
    console.log(`有 ${失败数} 项未通过。`)
    process.exit(1)
  }
}

主流程().catch((错误) => {
  console.error('自检异常：', 错误)
  process.exit(1)
})
