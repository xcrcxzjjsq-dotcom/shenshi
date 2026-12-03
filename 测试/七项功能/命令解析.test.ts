import { test } from 'node:test'
import assert from 'node:assert/strict'
import { 提取可执行程序, 拆命令段 } from '../../共享/命令解析'

test('换行能拆出第二段命令', () => {
  assert.deepEqual(拆命令段('echo a\ndel b'), ['echo a', 'del b'])
  assert.deepEqual(提取可执行程序('whoami\ncalc.exe'), ['whoami', 'calc.exe'])
})

test('单个 & 与 &&、||、|、; 都能拆段', () => {
  assert.deepEqual(拆命令段('echo a & del b'), ['echo a', 'del b'])
  assert.deepEqual(拆命令段('a && b || c | d ; e'), ['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(提取可执行程序('tasklist | findstr chrome'), ['tasklist', 'findstr'])
})

test('cmd /c 后面的命令必须继续校验', () => {
  assert.deepEqual(提取可执行程序('cmd /c del b'), ['del'])
  assert.deepEqual(提取可执行程序('cmd.exe /c "echo a & del b"'), ['echo', 'del'])
})

test('powershell -Command 后面的命令必须继续校验', () => {
  assert.deepEqual(提取可执行程序('powershell -NoProfile -Command "Remove-Item C:\\x"'), ['remove-item'])
})

test('2>&1 这类重定向里的 & 不算命令分隔符', () => {
  assert.deepEqual(拆命令段('dir 2>&1'), ['dir 2>&1'])
  assert.deepEqual(提取可执行程序('npm run build 2>&1'), ['npm'])
})

test('引号里的分隔符不拆段', () => {
  assert.deepEqual(拆命令段('echo "a & b; c"'), ['echo "a & b; c"'])
  assert.deepEqual(提取可执行程序('echo "a & del b"'), ['echo'])
})

test('带路径的程序同时给出基名与完整路径', () => {
  assert.deepEqual(提取可执行程序('C:\\Windows\\System32\\calc.exe'), ['calc.exe', 'c:\\windows\\system32\\calc.exe'])
})
