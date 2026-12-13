import test from 'node:test'
import assert from 'node:assert/strict'
import { 校验通道参数 } from '../../主进程/注册/校验'

test('设置保存只接受合法的密钥与路径字段', () => {
  assert.doesNotThrow(() => 校验通道参数('设置:保存', [{ workingDir: 'D:\\工作区', searchApiKey: '' }]))
  assert.throws(() => 校验通道参数('设置:保存', [{ workingDir: 123 }]), /必须是字符串/)
  assert.throws(() => 校验通道参数('设置:保存', [{ searchApiKey: 123 }]), /必须是字符串/)
  assert.throws(() => 校验通道参数('设置:保存', [null]), /必须是对象/)
})

test('清除密钥只接受四个已知字段', () => {
  assert.doesNotThrow(() => 校验通道参数('设置:清除密钥', ['searchApiKey']))
  assert.throws(() => 校验通道参数('设置:清除密钥', ['unknownKey']), /不在允许范围/)
})

test('编码保存校验路径、内容与修订号', () => {
  assert.doesNotThrow(() => 校验通道参数('编码:保存', ['src/a.ts', 'const a = 1', 3]))
  assert.throws(() => 校验通道参数('编码:保存', ['', 'x', 1]), /不能为空/)
  assert.throws(() => 校验通道参数('编码:保存', ['a.ts', 1, 1]), /必须是字符串/)
  assert.throws(() => 校验通道参数('编码:保存', ['a.ts', 'x', '3']), /必须是数字/)
})

test('打开、提问、删除类通道拒绝空路径和空 id', () => {
  assert.doesNotThrow(() => 校验通道参数('办公:系统打开', ['D:\\a\\b.docx']))
  assert.throws(() => 校验通道参数('办公:系统打开', ['']), /不能为空/)
  assert.throws(() => 校验通道参数('办公:提问', ['D:\\a.docx', '']), /不能为空/)
  assert.throws(() => 校验通道参数('任务:删除', ['']), /不能为空/)
  assert.throws(() => 校验通道参数('浏览器:打开下载文件', [null]), /必须是字符串/)
})

test('运行时通道只接受三种运行时与合法终端补充目标', () => {
  assert.doesNotThrow(() => 校验通道参数('运行时:快照', ['D:\\工作区']))
  assert.doesNotThrow(() => 校验通道参数('运行时:启动', ['终端', 'D:\\工作区']))
  assert.doesNotThrow(() => 校验通道参数('运行时:启动', ['浏览器', '', 'https://example.com']))
  assert.doesNotThrow(() => 校验通道参数('运行时:停止', ['终端', 'D:\\工作区', { id: 't1', 根目录: 'D:\\工作区' }]))
  assert.doesNotThrow(() => 校验通道参数('运行时:停止', ['浏览器']))
  assert.throws(() => 校验通道参数('运行时:停止', ['设置']), /不在允许范围/)
  assert.throws(() => 校验通道参数('运行时:启动', ['设置']), /不在允许范围/)
  assert.throws(() => 校验通道参数('运行时:启动', ['终端', 123]), /必须是字符串/)
  assert.throws(() => 校验通道参数('运行时:停止', ['终端', '', { id: '', 根目录: '' }]), /不能为空/)
  assert.throws(() => 校验通道参数('运行时:快照', [123]), /必须是字符串/)
})

test('未登记的通道保持原行为', () => {
  assert.doesNotThrow(() => 校验通道参数('聊天:发送', [undefined, 123, { a: 1 }]))
})
