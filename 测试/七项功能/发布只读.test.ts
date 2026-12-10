import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { 设为只读, 解除只读, 遍历发布文件 } from '../../主进程/发布/只读'

test('release 只读：目录可枚举，但不能新建文件、子目录或修改已有文件', () => {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'xm-release-ro-'))
  try {
    fs.mkdirSync(path.join(根, '资源'))
    fs.writeFileSync(path.join(根, '资源', 'app.txt'), 'ok')
    fs.mkdirSync(path.join(根, '空目录'))

    设为只读(根)

    // 枚举必须仍然可用；这是 (W) 与 (WD,AD) 的关键差别。
    assert.deepEqual(遍历发布文件(根).sort(), ['资源/app.txt'])

    assert.throws(() => fs.writeFileSync(path.join(根, '新文件.txt'), 'x'))
    assert.throws(() => fs.mkdirSync(path.join(根, '新目录')))
    assert.throws(() => fs.writeFileSync(path.join(根, '资源', 'app.txt'), '改'))
  } finally {
    解除只读(根)
    fs.rmSync(根, { recursive: true, force: true })
  }
})

test('release 只读：解除后可以正常删除候选', () => {
  const 根 = fs.mkdtempSync(path.join(os.tmpdir(), 'xm-release-unlock-'))
  try {
    fs.writeFileSync(path.join(根, 'a.txt'), 'a')
    设为只读(根)
    解除只读(根)
    fs.writeFileSync(path.join(根, 'b.txt'), 'b')
    fs.rmSync(根, { recursive: true, force: true })
    assert.equal(fs.existsSync(根), false)
  } finally {
    if (fs.existsSync(根)) fs.rmSync(根, { recursive: true, force: true })
  }
})
