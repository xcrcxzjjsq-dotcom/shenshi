import test from 'node:test'
import assert from 'node:assert/strict'
import { 判定工具权限动作, 判定权限策略, 是高风险权限动作 } from '../../共享/智能体'

test('自我改造、技能脚本和文档生成不再被当成只读工具', () => {
  assert.equal(判定工具权限动作('begin_self_modification'), 'self_modify')
  assert.equal(判定工具权限动作('validate_self_modification'), 'self_modify')
  assert.equal(判定工具权限动作('rollback_self_modification'), 'self_modify')
  assert.equal(判定工具权限动作('run_skill_script'), 'execute')
  assert.equal(判定工具权限动作('write_docx'), 'write')
  assert.equal(判定工具权限动作('generate_image'), 'write')
  assert.equal(判定工具权限动作('save_memory'), 'write')
  assert.equal(判定工具权限动作('spawn_agents'), 'execute')
})

test('删除与移动按删除动作处理，补丁预览按只读处理', () => {
  assert.equal(判定工具权限动作('delete_file'), 'delete')
  assert.equal(判定工具权限动作('coding_delete'), 'delete')
  assert.equal(判定工具权限动作('move_file'), 'delete')
  assert.equal(判定工具权限动作('coding_move'), 'delete')
  assert.equal(判定工具权限动作('coding_patch', '{"previewOnly":true}'), 'read')
  assert.equal(判定工具权限动作('coding_patch', '{"previewOnly":false}'), 'write')
})

test('高风险动作集合覆盖执行、删除、桌面与自我改造', () => {
  assert.equal(是高风险权限动作('execute'), true)
  assert.equal(是高风险权限动作('delete'), true)
  assert.equal(是高风险权限动作('desktop'), true)
  assert.equal(是高风险权限动作('self_modify'), true)
  assert.equal(是高风险权限动作('write'), false)
  assert.equal(是高风险权限动作('read'), false)
})

test('逐次确认对写入和执行都要求确认，只读仍放行', () => {
  assert.equal(判定权限策略('始终', 'write', false), 'ask')
  assert.equal(判定权限策略('始终', 'execute', false), 'ask')
  assert.equal(判定权限策略('始终', 'delete', false), 'ask')
  assert.equal(判定权限策略('始终', 'read', true), 'allow')
})

test('按需只对高风险动作确认，常规写入不弹窗', () => {
  assert.equal(判定权限策略('按需', 'write', false), 'allow')
  assert.equal(判定权限策略('按需', 'execute', false), 'ask')
  assert.equal(判定权限策略('按需', 'delete', false), 'ask')
  assert.equal(判定权限策略('按需', 'desktop', false), 'ask')
  assert.equal(判定权限策略('按需', 'self_modify', false), 'ask')
  assert.equal(判定权限策略('按需', 'read', true), 'allow')
})

test('完全访问和 ROOT 一律放行', () => {
  assert.equal(判定权限策略('全部', 'execute', false), 'allow')
  assert.equal(判定权限策略('ROOT', 'self_modify', false), 'allow')
  assert.equal(判定权限策略('全部', 'write', false), 'allow')
})
