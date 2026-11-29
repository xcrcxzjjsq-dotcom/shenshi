/**
 * 编排执行器自检：不接模型，只用只读工具跑一张有分支的图。
 * 检查点：分支都能完成、依赖满足后才起跑、缺依赖/有环会报错。
 * 运行：node_modules\electron\dist\electron.exe docs\audit\test-orchestration.js
 */
const { app } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')

const 根 = process.cwd()
const 临时 = path.join(os.tmpdir(), 'xiaom-orch-test')
if (fs.existsSync(临时)) fs.rmSync(临时, { recursive: true, force: true })
fs.mkdirSync(临时, { recursive: true })
process.env.XM_DATA_ROOT = 临时

const 断言 = []
function 检查(名, 通过, 细节) {
  断言.push({ 名, 通过: Boolean(通过), 细节 })
  console.log(`${通过 ? '通过' : '失败'} · ${名}${细节 ? ' · ' + 细节 : ''}`)
}

app.whenReady().then(async () => {
  try {
    const { 注册IPC } = require(path.join(根, 'dist-main', '主进程', 'ipc.js'))
    注册IPC()
    const 仓 = require(path.join(根, 'dist-main', '主进程', '编排', '仓库.js'))
    const { 执行编排, 并行上限 } = require(path.join(根, 'dist-main', '主进程', '编排', '执行.js'))
    // 工具只允许在既有工作区内读写：在默认工作区建一个临时目录跑，跑完删掉
    const 花粉 = path.join('C:\\Users\\Administrator\\Documents\\小M工作区', '__编排自检')
    fs.mkdirSync(花粉, { recursive: true })
    fs.writeFileSync(path.join(花粉, '甲.txt'), '甲内容')
    fs.writeFileSync(path.join(花粉, '乙.txt'), '乙内容')

    仓.保存定义({
      id: '自检-分支',
      名称: '自检-分支',
      说明: '两条独立分支汇到一条汇总',
      节点: [
        { id: '甲', 名称: '读入口', 类型: '工具', 依赖: [], 工具: 'read_file', 参数: JSON.stringify({ path: path.join(花粉, '甲.txt') }) },
        { id: '乙', 名称: '列目录', 类型: '工具', 依赖: [], 工具: 'list_directory', 参数: JSON.stringify({ path: 花粉 }) },
        { id: '丙', 名称: '读说明', 类型: '工具', 依赖: ['甲'], 工具: 'read_file', 参数: JSON.stringify({ path: path.join(花粉, '乙.txt') }) },
        { id: '丁', 名称: '再列', 类型: '工具', 依赖: ['甲', '乙'], 工具: 'list_directory', 参数: JSON.stringify({ path: 花粉 }) }
      ]
    })

    const 运行 = await 执行编排('自检-分支', '自检', '')
    检查('整条运行完成', 运行.状态 === '已完成', 运行.状态)
    for (const id of ['甲', '乙', '丙', '丁']) {
      const 项 = 运行.节点结果[id]
      检查(`节点 ${id} 完成`, 项 && 项.状态 === '已完成', 项 ? 项.状态 + ' ' + (项.错误 || '') : '缺失')
    }
    const 日志 = 运行.日志.join(' | ')
    const 甲位 = 日志.indexOf('甲：完成')
    const 丙位 = 日志.indexOf('丙：完成')
    检查('依赖顺序：丙晚于甲', 甲位 >= 0 && 丙位 > 甲位, `${甲位} < ${丙位}`)
    const 乙位 = 日志.indexOf('乙：完成')
    const 丁位 = 日志.indexOf('丁：完成')
    检查('汇合顺序：丁晚于乙', 乙位 >= 0 && 丁位 > 乙位, `${乙位} < ${丁位}`)
    检查('并发上限为 2', 并行上限 === 2, String(并行上限))

    // 环检测：应直接抛错，不产生运行
    let 环错 = ''
    try {
      仓.保存定义({
        id: '自检-环',
        名称: '自检-环',
        节点: [
          { id: 'a', 名称: 'a', 类型: '模型', 依赖: ['b'], 提示词: 'x' },
          { id: 'b', 名称: 'b', 类型: '模型', 依赖: ['a'], 提示词: 'y' }
        ]
      })
      await 执行编排('自检-环', '自检', '')
    } catch (错误) {
      环错 = String(错误 && 错误.message ? 错误.message : 错误)
    }
    检查('环被拦住', 环错.includes('有环'), 环错)

    // 墙钟对比：两个各 ~2 秒的网络抓取，一次并行、一次串行
    const 慢 = JSON.stringify({ url: 'https://httpbin.org/delay/2', maxChars: 2000 })
    仓.保存定义({
      id: '自检-并行',
      名称: '自检-并行',
      节点: [
        { id: '慢甲', 名称: '抓甲', 类型: '工具', 依赖: [], 工具: 'fetch_url', 参数: 慢 },
        { id: '慢乙', 名称: '抓乙', 类型: '工具', 依赖: [], 工具: 'fetch_url', 参数: 慢 }
      ]
    })
    仓.保存定义({
      id: '自检-串行',
      名称: '自检-串行',
      节点: [
        { id: '慢甲', 名称: '抓甲', 类型: '工具', 依赖: [], 工具: 'fetch_url', 参数: 慢 },
        { id: '慢乙', 名称: '抓乙', 类型: '工具', 依赖: ['慢甲'], 工具: 'fetch_url', 参数: 慢 }
      ]
    })

    const 并行 = await 执行编排('自检-并行', '自检', '')
    const 串行 = await 执行编排('自检-串行', '自检', '')
    console.log('并行节点耗时：' + Object.values(并行.节点结果).map((n) => n.id + '=' + n.耗时毫秒 + 'ms').join(' '))
    console.log('串行节点耗时：' + Object.values(串行.节点结果).map((n) => n.id + '=' + n.耗时毫秒 + 'ms').join(' '))
    const 并行耗时 = 并行.结束时间 - 并行.开始时间
    const 串行耗时 = 串行.结束时间 - 串行.开始时间
    const 并行都成 = ['慢甲', '慢乙'].every((id) => 并行.节点结果[id] && 并行.节点结果[id].状态 === '已完成')
    检查('两个慢节点并行都完成', 并行都成, `并行 ${并行耗时}ms`)
    检查(
      '并行显著快于串行',
      并行都成 && 串行.状态 === '已完成' && 并行耗时 < 串行耗时 * 0.8,
      `并行 ${并行耗时}ms / 串行 ${串行耗时}ms（比值 ${(并行耗时 / Math.max(1, 串行耗时)).toFixed(2)}）`
    )
    fs.rmSync(花粉, { recursive: true, force: true })
  } catch (错误) {
    console.log('自检异常：' + (错误 && 错误.message ? 错误.message : String(错误)))
    断言.push({ 名: '未捕获异常', 通过: false, 细节: String(错误) })
  }
  const 通过数 = 断言.filter((项) => 项.通过).length
  console.log(`结果：${通过数}/${断言.length} 通过`)
  app.exit(通过数 === 断言.length ? 0 : 1)
})


