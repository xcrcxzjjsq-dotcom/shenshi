import test from 'node:test'
import assert from 'node:assert/strict'
import { 判定工具动作类型 } from '../../共享/智能体'

test('自我改造、技能脚本和文档生成不再被当成只读工具', () => {
  assert.equal(判定工具动作类型('begin_self_modification'), 'self_modify')
  assert.equal(判定工具动作类型('validate_self_modification'), 'self_modify')
  assert.equal(判定工具动作类型('rollback_self_modification'), 'self_modify')
  assert.equal(判定工具动作类型('run_skill_script'), 'execute')
  assert.equal(判定工具动作类型('write_docx'), 'write')
  assert.equal(判定工具动作类型('generate_image'), 'write')
  assert.equal(判定工具动作类型('spawn_agents'), 'execute')
})

test('读取 Office 与文本读取一样按只读动作处理', () => {
  assert.equal(判定工具动作类型('read_office'), 'read')
  assert.equal(判定工具动作类型('read_file'), 'read')
  assert.equal(判定工具动作类型('draft_email'), 'read')
  assert.equal(判定工具动作类型('list_events'), 'read')
  assert.equal(判定工具动作类型('mcp_read_office'), 'external')
})

test('发信与建日程按外部动作处理，必须逐次确认', () => {
  assert.equal(判定工具动作类型('send_email'), 'external')
  assert.equal(判定工具动作类型('create_event'), 'external')
})

test('删除与移动按删除动作处理，补丁预览按只读处理', () => {
  assert.equal(判定工具动作类型('delete_file'), 'delete')
  assert.equal(判定工具动作类型('coding_delete'), 'delete')
  assert.equal(判定工具动作类型('move_file'), 'delete')
  assert.equal(判定工具动作类型('coding_move'), 'delete')
  assert.equal(判定工具动作类型('coding_patch', '{"previewOnly":true}'), 'read')
  assert.equal(判定工具动作类型('coding_patch', '{"previewOnly":false}'), 'write')
})
