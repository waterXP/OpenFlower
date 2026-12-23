import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { getHomeCopy, resolveSiteName } from '../packages/ui/home/index.mjs';

const root = resolve(import.meta.dirname, '..');
const read = path => readFileSync(resolve(root, path), 'utf8');

const productSurfaces = [
  'apps/web/index.html',
  'apps/web/src/App.vue',
  'apps/web/src/layout/components/Nav.vue',
  'apps/web/src/layout/components/OpenFlowerTopNav.vue',
  'apps/web/src/layout/components/openFlowerTopNav.ts',
  'apps/web/src/locales/zh-CN.ts',
  'apps/admin/index.html',
  'apps/admin/src/settings.default.ts',
  'apps/admin/src/layouts/components/Tools/index.vue',
  'apps/admin/src/views/client/base.vue',
  'apps/landing/index.html',
];

test('user-facing product surfaces exclude obsolete branding', () => {
  const forbiddenBrands = [
    /OpenMosaic/i,
    /AIGC[\s-]*AI/i,
    /RocKet[\s-]*AI/i,
    /Nine[\s-]*AI/i,
    /Fantastic[\s-]*admin/i,
    /chatgpt-web-midjourney-proxy/i,
  ];

  for (const path of productSurfaces) {
    const content = read(path);
    for (const pattern of forbiddenBrands) {
      assert.doesNotMatch(content, pattern, `${path} still contains ${pattern}`);
    }
  }
});

test('standalone pages retain the default name and web navigation uses the configured brand', () => {
  assert.match(read('apps/web/src/layout/components/Nav.vue'), /authStore\.siteName/);
  assert.equal(resolveSiteName('   '), 'KM Flower');
  assert.equal(getHomeCopy('zh-CN').title, 'KM Flower — 让灵感，自由生长');
  assert.equal(getHomeCopy('en-US').title, 'KM Flower — Give your ideas room to grow');
  assert.equal(resolveSiteName('  My Studio  '), 'My Studio');
  assert.match(read('apps/admin/src/views/client/base.vue'), /网站名称【\$\{DEFAULT_SITE_NAME\}】/);
  assert.match(read('apps/admin/.env.example'), /VITE_APP_TITLE=KM Flower Admin/);
  assert.match(read('apps/web/vite.config.ts'), /short_name: DEFAULT_SITE_NAME/);
  for (const path of ['apps/web/public/password-reset.html', 'apps/landing/index.html']) {
    assert.match(read(path), /KM Flower/);
  }

  const navigation = read('apps/web/src/layout/components/openFlowerTopNav.ts');
  assert.doesNotMatch(navigation, /modelsell\.com/i);
  assert.match(read('apps/web/src/layout/components/Nav.vue'), /:href="authStore\.isLogin \? undefined : ROUTE_PATHS\.home"/);
  assert.match(navigation, /resolveOpenFlowerTopNavItems/);
});
