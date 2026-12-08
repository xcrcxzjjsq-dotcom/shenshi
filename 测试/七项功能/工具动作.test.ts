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

test('删除与移动按删除动作处理，补丁预览按只读处理', () => {
  assert.equal(判定工具动作类型('delete_file'), 'delete')
  assert.equal(判定工具动作类型('coding_delete'), 'delete')
  assert.equal(判定工具动作类型('move_file'), 'delete')
  assert.equal(判定工具动作类型('coding_move'), 'delete')
  assert.equal(判定工具动作类型('coding_patch', '{"previewOnly":true}'), 'read')
  assert.equal(判定工具动作类型('coding_patch', '{"previewOnly":false}'), 'write')
})
