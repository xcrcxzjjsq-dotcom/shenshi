/* 临时验证：FTS 表已存在但触发器缺失/历史数据未回填时能否自愈 */
const { app } = require('electron')
const path = require('node:path')
const os = require('node:os')

const 根 = path.join(os.tmpdir(), 'shenshi-fts-' + Date.now())
process.env.XM_DATA_ROOT = 根

function 断言(条件, 文本) {
  if (!条件) throw new Error(文本)
  console.log('OK ' + 文本)
}

app.whenReady().then(() => {
  try {
    const 数据库 = require(path.join(process.cwd(), 'dist-main/主进程/数据层/数据库.js'))
    数据库.初始化数据库()
    let db = 数据库.获取数据库()

    db.prepare(
      "INSERT INTO duihua.消息表 (id, conversation_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)"
    ).run('m1', 'c1', '第一段历史消息', Date.now())
    断言(Number(db.prepare('SELECT count(*) AS n FROM duihua.消息检索').get().n) === 1, '新库写入消息后 FTS 有 1 条')
    断言(
      Number(db.prepare("SELECT count(*) AS n FROM duihua.消息检索 WHERE 消息检索 MATCH '历史消息'").get().n) === 1,
      '消息 FTS 可按中文 trigram 查询命中'
    )

    // 模拟上次建表中途退出：表在、触发器没了，之后写入的消息没有进索引
    db.exec('DROP TRIGGER duihua.消息检索_插入; DROP TRIGGER duihua.消息检索_删除; DROP TRIGGER duihua.消息检索_更新')
    db.prepare(
      "INSERT INTO duihua.消息表 (id, conversation_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)"
    ).run('m2', 'c1', '第二段缺失索引的消息', Date.now())
    断言(Number(db.prepare('SELECT count(*) AS n FROM duihua.消息检索').get().n) === 1, '触发器缺失时第二条消息确实没进索引')

    数据库.关闭数据库()
    数据库.初始化数据库()
    db = 数据库.获取数据库()
    断言(Number(db.prepare('SELECT count(*) AS n FROM duihua.消息检索').get().n) === 2, '重启后回填消息历史并补触发器')
    db.prepare(
      "INSERT INTO duihua.消息表 (id, conversation_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)"
    ).run('m3', 'c1', '第三段新消息', Date.now())
    断言(Number(db.prepare('SELECT count(*) AS n FROM duihua.消息检索').get().n) === 3, '补触发器后新消息继续入索引')

    // 知识库：模拟表存在但完全没有 FTS 索引的历史库
    db.exec('DROP TRIGGER IF EXISTS 知识库_插入; DROP TRIGGER IF EXISTS 知识库_删除; DROP TRIGGER IF EXISTS 知识库_更新; DROP TABLE IF EXISTS 知识库检索')
    db.prepare('INSERT INTO 知识库表 (title, source, chunk_index, content, created_at) VALUES (?, ?, 0, ?, ?)').run(
      '知识标题',
      '测试',
      '知识正文内容',
      Date.now()
    )
    数据库.关闭数据库()
    数据库.初始化数据库()
    db = 数据库.获取数据库()
    断言(Number(db.prepare('SELECT count(*) AS n FROM 知识库检索').get().n) === 1, '知识库重建后回填历史 1 条')
    db.prepare('INSERT INTO 知识库表 (title, source, chunk_index, content, created_at) VALUES (?, ?, 0, ?, ?)').run(
      '知识标题2',
      '测试',
      '知识正文二',
      Date.now()
    )
    断言(Number(db.prepare('SELECT count(*) AS n FROM 知识库检索').get().n) === 2, '知识库新数据继续入索引')

    数据库.关闭数据库()
    console.log('P2_FTS_OK')
    app.quit()
  } catch (错误) {
    console.error('P2_FTS_FAIL=' + (错误 && 错误.stack ? 错误.stack : String(错误)))
    app.exit(1)
  }
})
