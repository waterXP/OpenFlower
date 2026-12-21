import { nextTick } from 'vue'
import type { CanvasAgentCreateInput, CanvasAgentDependencies } from './canvasAgentCommands'

export function createCanvasAgentNodeHandler(deps: {
  create: (input: CanvasAgentCreateInput) => string
  findNode: CanvasAgentDependencies['getNode']
  onCreated: (id: string) => void
}): CanvasAgentDependencies['createNode'] {
  return async (input, context) => {
    context.assertCurrent()
    const id = deps.create(input)
    // Vue Flow rebuilds its lookup when it receives the updated nodes prop.
    await nextTick()
    context.assertCurrent()
    if (!deps.findNode(id)) throw new Error('暂时找不到新节点。如果画布上已有新节点，请选中它并发送“继续”。如果没有，请重新发送原指令。')
    deps.onCreated(id)
    return id
  }
}
