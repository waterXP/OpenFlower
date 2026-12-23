import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

// Route modules contain lazy component imports; importing their metadata never loads a page.
function loadMetadata(path) {
  const source = readFileSync(new URL(`../src/router/${path}`, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  new Function('exports', compiled)(exports)
  return exports
}

const modules = readdirSync(new URL('../src/router/modules/', import.meta.url))
  .filter(name => name.endsWith('.ts')).map(name => loadMetadata(`modules/${name}`).default)
const sections = JSON.parse(readFileSync(new URL('../src/router/navigation.config.json', import.meta.url), 'utf8'))
const { buildAdminNavigation } = loadMetadata('navigation.ts')
const layout = () => Promise.resolve({})
const routes = buildAdminNavigation(modules, sections, layout)
const visible = routes.filter(route => route.meta?.sidebar !== false)
const pages = visible.flatMap(route => route.children || [route])

test('every existing page keeps its path, route name and component exactly once', () => {
  const original = modules.flatMap(parent => parent.children?.length
    ? parent.children.map(child => ({ ...child, path: `${parent.path}/${child.path}` })) : [parent])
  assert.equal(pages.length, 64)
  assert.equal(new Set(pages.map(page => page.path)).size, original.length)
  assert.equal(new Set(routes.flatMap(route => [route.name, ...(route.children || []).map(child => child.name)])).size,
    routes.reduce((count, route) => count + 1 + (route.children?.length || 0), 0))
  for (const page of original) {
    const current = pages.find(item => item.path === page.path)
    assert.ok(current, page.path)
    assert.equal(current.name, page.name)
    assert.equal(current.component, page.component)
  }
})

test('retired WeChat identity settings are absent and the merchant payment page remains available', () => {
  assert.equal(pages.some(page => page.path === '/login/wechat' || page.name === 'systemMenuWechat'), false)
  assert.ok(pages.some(page => page.path === '/pay/wechat' && page.meta.title === '微信支付'))
})

test('category bookmarks and the old SSO alias still resolve to retained pages', () => {
  for (const parent of modules.filter(route => route.children?.length && route.path !== '/login')) {
    const legacy = routes.find(route => route.path === parent.path)
    assert.equal(legacy.meta.sidebar, false)
    assert.equal(legacy.redirect, parent.redirect)
    assert.ok(pages.some(page => page.path === legacy.redirect))
  }
  const sso = pages.find(page => page.path === '/openflower/proxy-sites')
  assert.ok(sso.alias.includes('/openmosaic/proxy-sites'))
  assert.equal(sso.meta.activeMenu, '/openflower/proxy-sites')
  assert.equal(routes.some(route => route.path === '/login'), false)
})

test('regrouping preserves inherited permissions and rejects missing or duplicate page assignments', () => {
  const restricted = [{ path: '/old', meta: { auth: 'owner' }, redirect: '/old/page', children: [
    { path: 'page', name: 'page', component: layout, meta: { auth: 'reader' } },
  ] }]
  const section = [{ title: 'Group', groups: [{ key: 'group', title: 'Group', icon: '', items: [{ path: '/old/page', title: 'Page' }] }] }]
  assert.equal(buildAdminNavigation(restricted, section, layout)[0].children[0].meta.auth, 'owner')
  assert.throws(() => buildAdminNavigation(restricted, [], layout), /missing/)
  assert.throws(() => buildAdminNavigation(restricted, [...section, ...section], layout), /Invalid/)
})

test('the five brand slots have distinct artwork, shared between Admin and Web', () => {
  const images = ['robot-avatar.svg', 'user-avatar.svg', 'logo.svg', 'logo-dark.svg', 'favicon.svg']
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
  const art = images.map(name => read(`../public/${name}`))
  assert.equal(new Set(art).size, 5)
  images.forEach((name, i) => assert.equal(read(`../../web/public/${name}`), art[i]))
  assert.equal(read('../../../design/brand/orbit-cat.svg'), art[0])
  assert.equal(read('../src/assets/images/logo.svg'), art[2])
  assert.equal(read('../src/assets/icons/menu-logo.svg'), art[2])
  assert.equal(read('../../landing/logo.svg'), art[3])
  assert.equal(read('../../landing/favicon.svg'), art[4])
})

test('the management toolbar and brand previews use the bundled avatar when unset', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
  const settings = read('../src/views/client/base.vue')
  for (const key of ['userDefautlAvatar', 'robotAvatar', 'clientLogoPath', 'darkClientLogoPath', 'clientFavoIconPath']) {
    assert.ok(settings.includes(`key: '${key}'`), key)
  }
  assert.ok(settings.includes(':src="previewUpload(brandImage(field.key, formInline))"'))
  assert.ok(settings.includes(`@click="formInline[field.key] = ''"`))
  assert.ok(settings.includes('恢复默认'))
  assert.match(read('../src/layouts/components/Tools/index.vue'), /<el-avatar[^>]+src=[^>]+userAvatar/)
  assert.doesNotMatch(read('../public/logo.svg'), /openflower-gold/)
  assert.deepEqual(readFileSync(new URL('../public/favicon.ico', import.meta.url)), readFileSync(new URL('../../web/public/favicon.ico', import.meta.url)))
})
