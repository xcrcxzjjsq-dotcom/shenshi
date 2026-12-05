import test from 'node:test'
import assert from 'node:assert/strict'
import { 是否副作用工具 } from '../../主进程/智能体/幂等'

test('文档生成、生图、生视频、记忆与技能写入都算副作用', () => {
  for (const 名 of [
    'write_docx',
    'write_xlsx',
    'write_pptx',
    'write_pdf',
    'generate_image',
    'generate_video',
    'save_memory',
    'create_skill',
    'run_skill_script',
    'spawn_agents'
  ]) {
    assert.equal(是否副作用工具(名), true, `${名} 应算副作用`)
  }
})

test('只读检索工具不算副作用，联网请求按外部副作用处理', () => {
  for (const 名 of ['read_file', 'list_directory', 'search_files', 'coding_read', 'coding_search', 'search_memory', 'search_connectors']) {
    assert.equal(是否副作用工具(名), false, `${名} 不应算副作用`)
  }
  // 联网检索会向外部服务发请求，恢复时不能静默重放
  assert.equal(是否副作用工具('web_search'), true)
  assert.equal(是否副作用工具('fetch_url'), true)
})

test('桌面、浏览器、自我改造与定时前缀仍按副作用处理', () => {
  assert.equal(是否副作用工具('desktop_control'), true)
  assert.equal(是否副作用工具('browser_open'), true)
  assert.equal(是否副作用工具('self_update'), true)
  assert.equal(是否副作用工具('定时发布'), true)
})
