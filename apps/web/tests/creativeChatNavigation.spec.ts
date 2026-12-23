import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { expect, it, vi } from 'vitest'
import i18n from '@/locales'
import CreativeChat from '@/views/creativeChat/index.vue'

vi.mock('@/views/creativeChat/agent/AgentWorkspace.vue', () => ({
  default: { template: '<div class="creative-agent" />' },
}))

it('keeps the creation menu available when entering creative chat and allows switching back', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/creative-chat', component: CreativeChat },
      { path: '/chat', component: { template: '<div>智能对话</div>' } },
    ],
  })
  await router.push('/creative-chat')
  const page = mount(RouterView, {
    global: {
      plugins: [router, i18n],
      stubs: { SvgIcon: true, NConfigProvider: { template: '<slot />' } },
    },
  })
  try {
    const menu = page.get('.creation-rail')
    expect(menu.get('[aria-current="page"]').text()).toBe('对话创作')
    expect(page.find('.creation-workspace__content .creative-agent').exists()).toBe(true)
    await menu.get('button[aria-label="对话"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/chat')
    expect(page.text()).toBe('智能对话')
  } finally {
    page.unmount()
  }
})
