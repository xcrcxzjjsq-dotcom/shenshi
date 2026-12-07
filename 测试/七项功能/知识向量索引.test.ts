import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { HNSW索引, 保存索引, 加载索引, 构建索引, 读取索引头, 索引文件路径 } from '../../主进程/数据层/向量索引'

function 造向量(种子: number, 维度: number): Float32Array {
  let 状态 = 种子 >>> 0
  const 值 = new Float32Array(维度)
  for (let i = 0; i < 维度; i += 1) {
    状态 = (状态 * 1664525 + 1013904223) >>> 0
    值[i] = 状态 / 0xffffffff - 0.5
  }
  let 平方 = 0
  for (const x of 值) 平方 += x * x
  const 长度 = Math.sqrt(平方) || 1
  for (let i = 0; i < 维度; i += 1) 值[i] /= 长度
  return 值
}

test('HNSW 检索命中自身且持久化后结果一致', () => {
  const 维度 = 24
  const 条目 = Array.from({ length: 600 }, (_, i) => ({ id: i + 1, 向量: 造向量(i + 1, 维度) }))
  const 索引 = 构建索引(条目, 维度, { M: 12, ef构建: 64 }) as HNSW索引
  assert.ok(索引)
  assert.equal(索引.节点数, 600)
  const 查询 = 造向量(123, 维度)
  const 命中 = 索引.查询(查询, 5, 96)
  assert.equal(命中[0]?.id, 123)
  assert.ok((命中[0]?.相似度 || 0) > 0.99)

  const 文件 = 索引文件路径(fs.mkdtempSync(path.join(os.tmpdir(), 'shenshi-hnsw-')), '测试模型:24')
  保存索引(文件, 索引)
  const 头 = 读取索引头(文件)
  assert.equal(头?.节点数, 600)
  assert.equal(头?.维度, 24)
  const 加载 = 加载索引(文件)
  assert.ok(加载)
  const 再来 = 加载.查询(查询, 5, 96)
  assert.deepEqual(再来.map((项) => 项.id), 命中.map((项) => 项.id))
  fs.rmSync(path.dirname(文件), { recursive: true, force: true })
})
