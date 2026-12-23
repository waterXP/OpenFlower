import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import * as vue from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'

const filename = 'menu.vue'
const { descriptor } = parse(readFileSync(new URL('../src/views/client/menu.vue', import.meta.url), 'utf8'), { filename })
const { content } = compileScript(descriptor, { id: 'menu' })
const { outputText } = ts.transpileModule(content, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})

// Run the component's setup with the API boundary stubbed, without mounting a browser.
function setupMenu(setMenu) {
  const modules = {
    'vue': { ...vue, onMounted() {} },
    'element-plus': { ElMessage: { success() {}, error() {} } },
    '@/api/modules/menu': { setMenu, quertMenu: async () => ({ data: [] }) },
  }
  const exports = {}
  new Function('exports', 'require', 'computed', outputText)(exports, name => modules[name], vue.computed)
  return exports.default.setup({}, { expose() {} })
}

const row = { id: 1, isToolbox: false, isToolTop: true, menuIframeUrl: 'https://example.com', menuPath: '' }

function beforeChange(view, field) {
  const switches = descriptor.template.content.match(/<el-switch\b(?:[^">]|"[^"]*")*>/g)
  const tag = switches.find(tag => tag.includes(`v-model="scope.row.${field}"`))
  const [, handler] = tag.match(/:before-change="([^"]+)"/)
  return new Function('scope', 'changeMenu', `return ${handler}`)({ row }, view.changeMenu)
}

test('toolbox switches wait for a successful save and submit only the changed field', async () => {
  const requests = []
  const view = setupMenu(async body => {
    requests.push(body)
    return { data: true }
  })
  for (const field of ['isToolbox', 'isToolTop']) {
    assert.equal(await beforeChange(view, field)(), true)
  }
  assert.deepEqual(requests, [{ id: 1, isToolbox: true }, { id: 1, isToolTop: false }])
})

test('failed and repeated submissions leave the switch unchanged and allow retry', async () => {
  const pending = Promise.withResolvers()
  const responses = [pending.promise, { data: false }, { data: true }]
  const view = setupMenu(() => responses.shift())
  const toggle = beforeChange(view, 'isToolbox')
  const first = toggle()
  assert.equal(await toggle(), false)
  pending.reject(new Error('request failed'))
  assert.equal(await first, false)
  assert.equal(await toggle(), false)
  assert.equal(row.isToolbox, false)
  assert.equal(await toggle(), true)
})

test('editing a third-party menu keeps its link mode and adding starts with a fresh form', async () => {
  const view = setupMenu()
  view.handleEditMenu(row)
  assert.equal(view.formInline.value.isSystem, true)
  await view.handleAddMenu()
  assert.equal(view.formInline.value.menuIframeUrl, '')
  assert.equal(view.formInline.value.id, undefined)
})
