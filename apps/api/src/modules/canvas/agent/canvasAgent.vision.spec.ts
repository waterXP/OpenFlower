jest.mock('@/common/utils/publicHttpTarget', () => ({ validatePublicHttpUrl: jest.fn() }));
import { validatePublicHttpUrl } from '@/common/utils/publicHttpTarget';
import { canvasAgentSystemMessage, CanvasAgentContext } from './canvasAgent.protocol';
import { collectCanvasAgentImages, resolveCanvasAgentImages } from './canvasAgent.vision';

const publicValidator = validatePublicHttpUrl as jest.Mock;
const node = (id: string, content = `https://cdn.example.com/${id}.png`) => ({ id, type: 'image', content });
const context = (nodes: CanvasAgentContext['nodes'], selectedNodeIds: string[], edges: CanvasAgentContext['edges'] = []): CanvasAgentContext => ({ nodes, selectedNodeIds, edges });

describe('canvas Agent reference images', () => {
  beforeEach(() => {
    publicValidator.mockReset();
    publicValidator.mockImplementation(async (url: string) => {
      if (['127.0.0.1', 'localhost', 'private.example.com'].includes(new URL(url).hostname)) throw new Error('private');
      return url;
    });
  });

  it('does not send images or resolve their URLs if the configured chat model lacks multimodal capability', async () => {
    expect(await collectCanvasAgentImages(context([node('n1')], ['n1']), {})).toEqual([]);
    expect(publicValidator).not.toHaveBeenCalled();
  });

  it('attaches selected images first and direct upstream images once, excluding unrelated and transitive images', async () => {
    const data = context([node('upstream'), node('selected'), node('same', 'https://cdn.example.com/selected.png'), node('transitive'), node('unrelated'), { id: 'output', type: 'video' }], ['selected', 'output'], [
      { id: 'e1', source: 'upstream', target: 'output' },
      { id: 'e2', source: 'transitive', target: 'upstream' },
      { id: 'e3', source: 'same', target: 'output' },
    ]);
    expect(await collectCanvasAgentImages(data, { isMultimodal: true })).toEqual(['https://cdn.example.com/selected.png', 'https://cdn.example.com/upstream.png']);
    expect(publicValidator).toHaveBeenCalledTimes(2);
    expect(publicValidator).toHaveBeenCalledWith('https://cdn.example.com/selected.png', false);
  });

  it('accepts arbitrary-multimodal capability and attaches at most four images', async () => {
    const nodes = Array.from({ length: 8 }, (_, index) => node(`n${index}`));
    expect(await collectCanvasAgentImages(context(nodes, nodes.map((item) => item.id)), { isArbitraryMultimodal: true })).toHaveLength(4);
    expect(publicValidator).toHaveBeenCalledTimes(4);
  });

  it('omits private, credentialed, malformed, blob/data, non-image and unrecognized image URLs', async () => {
    const urls = ['https://127.0.0.1/a.png', 'http://localhost/a.png', 'https://private.example.com/a.png', 'https://user:pass@cdn.example.com/a.png', 'blob:https://example.com/a.png', 'data:image/png;base64,AAAA', 'not-a-url', 'https://cdn.example.com/video.mp4', 'https://cdn.example.com/opaque', 'https://cdn.example.com/valid.png?signature=test'];
    const nodes = urls.map((url, index) => node(`n${index}`, url));
    expect(await collectCanvasAgentImages(context(nodes, nodes.map((item) => item.id)), { isMultimodal: true })).toEqual(['https://cdn.example.com/valid.png?signature=test']);
    expect(publicValidator.mock.calls.every((call) => call[1] === false)).toBe(true);
  });

  it('maps explicit images in prompt order, sharing duplicates and limiting the visual inputs to four', async () => {
    const nodes = [node('other'), node('a'), node('b'), node('c'), node('d'), node('e'), node('same', 'https://cdn.example.com/a.png')];
    const mentions = ['b', 'a', 'same', 'e', 'c', 'd'].map((nodeId, i) => ({ nodeId, token: '@图片' + (i + 1) }));
    const data = { ...context(nodes, ['other']), mentions };
    const result = await resolveCanvasAgentImages(data, { isMultimodal: true });
    expect(result.images).toEqual(['b', 'a', 'e', 'c'].map((id) => node(id).content));
    expect(result.nodeIds).toEqual([['b'], ['a', 'same'], ['e'], ['c']]);
    expect(publicValidator).toHaveBeenCalledTimes(4);
  });

  it('tells the planner whether actual visual inputs were attached', () => {
    expect(canvasAgentSystemMessage(0)).toContain('本次没有附加任何图片视觉输入');
    expect(canvasAgentSystemMessage(2)).toContain('本次实际附加 2 张参考图片');
    expect(canvasAgentSystemMessage(2)).not.toContain('本次没有附加任何图片视觉输入');
  });
});
