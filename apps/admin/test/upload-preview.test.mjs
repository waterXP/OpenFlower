import assert from 'node:assert/strict'
import test from 'node:test'
import { previewUpload } from '../src/api/upload-preview.ts'

const page = 'http://127.0.0.1:12003/#/client/base'
const path = '/service_file/avatar%20one.jpg?v=2#preview'

test('admin previews local uploads via the same-origin API mount', () => {
  for (const source of ['http://localhost:12002', 'http://127.0.0.1:9522', '']) {
    assert.equal(previewUpload(source + path, '/proxy', page), '/proxy' + path)
  }
  assert.equal(previewUpload('https://app.example' + path, '/api/', 'https://app.example/admin/'), '/api' + path)
})

test('does not redirect external storage, built-in assets or URLs with credentials', () => {
  for (const value of ['', '/logo.svg', '/favicon.svg?v=1', 'https://cdn.example' + path,
    'http://user@localhost:12002' + path, 'http://localhost:12002/other/a.png', 'blob:http://localhost/1', '/proxy' + path]) {
    assert.equal(previewUpload(value, '/proxy', page), value)
  }
})
