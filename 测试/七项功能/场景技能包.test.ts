import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 场景技能包, 场景技能原文 } from '../../主进程/技能/场景技能包'
import { 任务模板清单 } from '../../主进程/任务/模板'
import { 工具定义 } from '../../主进程/工具/定义清单'

const 内置工具 = new Set(工具定义.map((项) => 项.function.name))

test('场景技能包：五个办公场景齐全且文件名唯一', () => {
  assert.deepEqual(
    场景技能包.map((项) => 项.名称),
    ['周报', '会议纪要', '报价单', '数据清洗', '竞品调研']
  )
  assert.equal(new Set(场景技能包.map((项) => 项.文件名)).size, 5)
  for (const 技能 of 场景技能包) {
    assert.match(技能.文件名, /^场景-.+\.md$/)
    assert.ok(技能.描述.trim().length >= 20, `${技能.名称} 的描述过短`)
    assert.ok(技能.标签.split(',').includes('办公'), `${技能.名称} 缺少办公标签`)
  }
})

test('场景技能包：声明的工具都存在且不引入外部副作用', () => {
  for (const 技能 of 场景技能包) {
    assert.ok(技能.依赖工具.length > 0, `${技能.名称} 没有声明工具`)
    for (const 工具 of 技能.依赖工具) {
      assert.ok(内置工具.has(工具), `${技能.名称} 声明了不存在的工具 ${工具}`)
      assert.ok(
        !['send_email', 'create_event', 'run_command', 'run_skill_script'].includes(工具),
        `${技能.名称} 不应声明外部动作或命令工具 ${工具}`
      )
    }
  }
})

test('场景技能包：每个技能都有产物、命名规则和读回校验', () => {
  for (const 技能 of 场景技能包) {
    assert.match(技能.内容, /## 步骤/)
    assert.match(技能.内容, /read_office/)
    assert.match(技能.内容, /(write_docx|write_xlsx)/)
    assert.match(技能.内容, /读回/)
    assert.match(技能.内容, /不要报完成|不报完成|不要只说|不要假装修好/)
  }
})

test('场景技能包：落盘原文带 front matter、工具声明和完整正文', () => {
  for (const 技能 of 场景技能包) {
    const 原文 = 场景技能原文(技能)
    assert.ok(原文.startsWith('---\n'))
    assert.match(原文, new RegExp(`name: ${技能.名称}`))
    assert.match(原文, /allowed-tools: .*read_office/)
    assert.ok(原文.includes(技能.内容.trim()))
    assert.ok(原文.endsWith('\n'))
  }
})

test('场景技能包：会议纪要待办可列表或管道表，竞品调研有检索上限和写回门禁', () => {
  const 会议 = 场景技能包.find((项) => 项.名称 === '会议纪要')!
  const 竞品 = 场景技能包.find((项) => 项.名称 === '竞品调研')!
  assert.match(会议.内容, /列表逐条写/)
  assert.match(会议.内容, /标准 Markdown 管道表/)
  assert.match(会议.内容, /write_docx 会渲染成 Word 表格/)
  assert.match(竞品.内容, /不超过 8 次/)
  assert.match(竞品.内容, /没有 write_docx 的成功返回/)
  assert.match(竞品.内容, /没有 read_office 的成功返回/)
})

test('任务模板：五个办公场景都有入口并明确先载入技能', () => {
  const 期望: Record<string, string> = {
    'weekly-report': '周报',
    'meeting-notes': '会议纪要',
    'quote-sheet': '报价单',
    'data-clean': '数据清洗',
    'competitor-research': '竞品调研'
  }
  const 模板 = new Map(任务模板清单.map((项) => [项.id, 项]))
  for (const [id, 技能名] of Object.entries(期望)) {
    const 项 = 模板.get(id)
    assert.ok(项, `缺少任务模板 ${id}`)
    assert.ok(项!.提示词.includes('use_skill'), `${id} 未要求先载入技能`)
    assert.ok(项!.提示词.includes(`「${技能名}」`), `${id} 未点名技能 ${技能名}`)
    assert.ok(项!.工具.length > 0)
    for (const 工具 of 项!.工具) assert.ok(内置工具.has(工具), `${id} 声明了不存在的工具 ${工具}`)
  }
  assert.equal(new Set(任务模板清单.map((项) => 项.id)).size, 任务模板清单.length)
})
