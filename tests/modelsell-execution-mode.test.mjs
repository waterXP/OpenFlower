import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = relativePath => fs.readFileSync(path.join(root, relativePath), 'utf8')

test('avatar menu hides the execution mode chooser while personal keys are disabled', () => {
  const source = read('apps/web/src/layout/components/UserInfo.vue')
  const features = read('apps/web/src/constants/accountFeatures.ts')

  assert.match(features, /personalKey: false/)
  assert.match(source, /v-if="accountFeatures.personalKey && !userInfo.km" class="avatar-menu__mode"/)
  assert.match(source, /if \(!accountFeatures.personalKey\) return/)
  assert.match(source, /v-if="userInfo.km \|\| accountFeatures.personalKey" class="header-mode-badge"/)
})

test('the mode route uses the authenticated account and platform image requests are not forced through BYOK', () => {
  const controller = read('apps/api/src/modules/modelsell/modelsell.controller.ts')
  const queue = read('apps/api/src/modules/queue/queue.service.ts')

  assert.match(controller, /@Post\('mode'\)/)
  assert.match(controller, /return this\.credentialService\.setExecutionMode\(Number\(req\.user\.id\), body\.mode\)/)
  assert.doesNotMatch(queue, /if \(body\.catalogModel\) \{\s*this\.modelsellJobRunner\.assertCurrentCredential\(\)/)
})

test('platform subscription mode does not trigger the chat BYOK setup gate', () => {
  const chat = read('apps/web/src/views/chat/chatBase.vue')

  assert.match(chat, /modelsellStatus\.executionMode === 'platform_subscription'/)
})

test('platform subscription hides credential fields and user-facing entries use the model settings name', () => {
  const settings = read('apps/web/src/components/common/Setting/Modelsell.vue')
  const userInfo = read('apps/web/src/layout/components/UserInfo.vue')
  const userCenter = read('apps/web/src/views/userCenter/index.vue')

  assert.match(settings, /v-if="showCredentialConfig" class="modelsell-card"/)
  assert.match(settings, /v-if="showCredentialConfig" class="modelsell-actions"/)
  assert.match(settings, /当前使用平台订阅模式/)
  assert.match(settings, /自有KEY/)
  assert.doesNotMatch(settings, /Modelsell\s+(?:API\s+)?KEY/i)
  assert.doesNotMatch(userInfo, /Modelsell 模型配置/)
  assert.match(userInfo, />模型配置</)
  assert.match(userCenter, /title: "模型配置"/)
})

test('account entry points respect hidden security, phone, subscription and entitlement settings', () => {
  const features = read('apps/web/src/constants/accountFeatures.ts')
  const account = read('apps/web/src/views/userCenter/components/user.vue')
  const userInfo = read('apps/web/src/layout/components/UserInfo.vue')
  const userCenter = read('apps/web/src/views/userCenter/index.vue')
  for (const setting of ['security', 'phone', 'subscriptions', 'rights']) {
    assert.ok(features.includes(setting + ': false'))
  }
  assert.match(account, /accountFeatures.security.*accountSecurity/)
  assert.match(account, /phoneNumber.*accountFeatures.phone/)
  assert.match(userInfo, /key: 'subscribe', show: showSubscriptions.value/)
  assert.match(userInfo, /key: 'rights', show: showRights.value/)
  assert.match(userInfo, /if \(!showSubscriptions.value\) return/)
  assert.match(userCenter, /show: accountFeatures.rights && !isApiMode.value && globalConfig.value.packageStatus/)
  assert.match(userCenter, /:menuList="rendermenuList"/)
})

test('team settings stay hidden in every account mode, including platform subscriptions', () => {
  const features = read('apps/web/src/constants/accountFeatures.ts')
  const userInfo = read('apps/web/src/layout/components/UserInfo.vue')

  assert.match(features, /teamSettings: false/)
  assert.match(userInfo, /accountFeatures\.teamSettings && isPlatformMode\.value/)
  assert.match(userInfo, /key: 'team', show: showTeamSettings\.value/)
  assert.match(userInfo, /v-if="showTeamSettings"/)
  assert.match(userInfo, /if \(!showTeamSettings\.value\) return/)
  assert.match(userInfo, /v-else-if="showTeamSettings && accountTab==='team'"/)
  assert.match(userInfo, /v-if="showTeamSettings && !item\.isEnterprise"/)
})

test('API mode hides sign-in controls while top navigation follows admin configuration', () => {
  const userCenter = read('apps/web/src/views/userCenter/index.vue')
  const topNav = read('apps/web/src/layout/components/OpenFlowerTopNav.vue')
  const nav = read('apps/web/src/layout/components/Nav.vue')

  assert.match(userCenter, /show: !isApiMode\.value && globalConfig\.value\.signInStatus/)
  assert.match(nav, /fetchQueryMenuAPI\(\{ menuPlatform: 2 \}\)/)
  assert.doesNotMatch(topNav, /platformOnly|showPlatformFeatures/)
})
