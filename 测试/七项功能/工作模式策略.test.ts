import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 取工作模式, 工作模式执行模式, 工作模式工具白名单 } from '../../共享/工作模式策略'

const 全部工具 = [
  'read_file',
  'read_office',
  'write_file',
  'write_docx',
  'write_xlsx',
  'web_search',
  'fetch_url',
  'run_command',
  'run_skill_script',
  'coding_read',
  'coding_patch',
  'coding_git',
  'coding_run',
  'desktop_control',
  'spawn_agents',
  'notify_user',
  'draft_email',
  'send_email',
  'list_events',
  'create_event',
  'browser__open'
]

test('工作模式：对话固定问答且不下发工具', () => {
  assert.equal(取工作模式('对话'), '对话')
  assert.equal(取工作模式('不认识'), '对话')
  assert.equal(工作模式执行模式('对话', '规划'), '问答')
  assert.deepEqual(工作模式工具白名单('对话', 全部工具), [])
})

test('工作模式：工作保留办公与浏览器，默认排除终端和 Git', () => {
  const 名单 = 工作模式工具白名单('工作', 全部工具)
  assert.equal(工作模式执行模式('工作'), '自动')
  assert.ok(名单.includes('write_docx'))
  assert.ok(名单.includes('read_office'))
  assert.ok(名单.includes('draft_email'))
  assert.ok(名单.includes('send_email'))
  assert.ok(名单.includes('list_events'))
  assert.ok(名单.includes('create_event'))
  assert.ok(名单.includes('web_search'))
  assert.ok(名单.includes('browser__open'))
  assert.ok(!名单.includes('run_command'))
  assert.ok(!名单.includes('run_skill_script'))
  assert.ok(!名单.includes('coding_read'))
  assert.ok(!名单.includes('coding_git'))
  assert.ok(!名单.includes('desktop_control'))
})

test('工作模式：编码只放行代码、终端、Git 与文件，不放 Office 和生图', () => {
  const 名单 = 工作模式工具白名单('编码', 全部工具)
  assert.equal(工作模式执行模式('编码'), '自动')
  assert.ok(名单.includes('coding_patch'))
  assert.ok(名单.includes('coding_run'))
  assert.ok(名单.includes('coding_git'))
  assert.ok(名单.includes('run_command'))
  assert.ok(名单.includes('read_file'))
  assert.ok(!名单.includes('write_docx'))
  assert.ok(!名单.includes('write_xlsx'))
  assert.ok(!名单.includes('read_office'))
  assert.ok(!名单.includes('send_email'))
  assert.ok(!名单.includes('list_events'))
  assert.ok(!名单.includes('notify_user'))
  assert.ok(!名单.includes('browser__open'))
})

test('工作模式：规划只作为工作或编码的高级执行方式', () => {
  assert.equal(工作模式执行模式('工作', '规划'), '规划')
  assert.equal(工作模式执行模式('编码', '规划'), '规划')
  assert.equal(工作模式执行模式('工作', '问答'), '自动')
})
