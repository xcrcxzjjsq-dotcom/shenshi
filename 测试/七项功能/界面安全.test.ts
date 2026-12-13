import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

/**
 * 生产包 PDF 预览回归：结果区用 iframe 加载 data:application/pdf。
 * 这条检查直接盯生产 CSP 源，避免再次把 frame-src 收紧成 'none' 后无人发现。
 */
test('生产 CSP 允许 PDF data iframe', () => {
  const 配置 = fs.readFileSync(path.join(process.cwd(), 'vite.config.mts'), 'utf8')
  assert.match(配置, /frame-src 'self' data: blob:/)
  assert.doesNotMatch(配置, /frame-src 'none'/)
})
