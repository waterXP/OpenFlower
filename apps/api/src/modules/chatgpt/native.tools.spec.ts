import axios from 'axios';
import { Readable } from 'node:stream';
import { compileNetwork } from '@/common/utils/compileNetwork';
import { runNativeChat } from './native';

jest.mock('axios');
jest.mock('./openai', () => ({ getTokenCount: () => 0 }));
jest.mock('@/common/utils/compileNetwork', () => ({ compileNetwork: jest.fn() }));

const post = jest.mocked(axios.post);
const params = {
  km: true,
  apiKey: 'fixture',
  model: 'deepseek-flash-official',
  proxyUrl: 'https://fixture.invalid',
  messages: [{ role: 'user', content: '测试' }],
  enableTools: true,
  onProgress: jest.fn(),
};

function sse(...events: unknown[]) {
  return { data: Readable.from(events.map(event => `data: ${JSON.stringify(event)}\n\n`)) };
}

function chunk(delta: object, finish_reason: string | null = null) {
  return { choices: [{ delta, finish_reason }] };
}

function progress() {
  return params.onProgress.mock.calls.map(([event]) => event);
}

beforeEach(() => jest.resetAllMocks());

it('streams normal text with tools enabled before the upstream response ends', async () => {
  async function* stream() {
    const first = Buffer.from(`data: ${JSON.stringify(chunk({ content: '你' }))}\n\n`);
    const split = first.indexOf('你') + 1;
    yield first.subarray(0, split);
    yield first.subarray(split);
    expect(progress()).toContainEqual(expect.objectContaining({ text: '你', isFinish: false }));
    yield `data: ${JSON.stringify(chunk({ content: '好' }, 'stop'))}\n\ndata: [DONE]\n\n`;
  }
  post.mockResolvedValueOnce({ data: stream() });
  const result = await runNativeChat(params);
  expect(post.mock.calls[0][1]).toMatchObject({ stream: true, tools: expect.any(Array), tool_choice: 'auto' });
  expect(post.mock.calls[0][2].responseType).toBe('stream');
  expect(result.text).toBe('你好');
  expect(progress().at(-1)).toMatchObject({ text: '你好', isFinish: true });
});

it('joins interleaved tool arguments and streams the continuation with cumulative text, reasoning and usage', async () => {
  const usage = { choices: [], usage: { prompt_tokens: 12, completion_tokens: 5 } };
  post.mockResolvedValueOnce(sse(
    chunk({ reasoning_content: '思考' }),
    chunk({ content: '先算。' }),
    chunk({ tool_calls: [
      { index: 0, id: 'a', type: 'function', function: { name: 'calc', arguments: '{"expression":"1+' } },
      { index: 1, id: 'b', type: 'function', function: { name: 'search_web', arguments: '{"que' } },
    ] }),
    chunk({ tool_calls: [{ index: 1, function: { arguments: 'ry":"天气"}' } }] }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: '2"}' } }] }, 'tool_calls'),
    usage,
  )).mockResolvedValueOnce(sse(
    chunk({ reasoning_content: '完成' }),
    chunk({ content: '答案' }),
    { ...chunk({ content: '是3' }, 'stop'), id: 'final' },
    usage,
  ));
  jest.mocked(compileNetwork).mockResolvedValueOnce('晴');
  const result = await runNativeChat(params);
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[1][1]).toMatchObject({
    stream: true, stream_options: { include_usage: true },
    messages: [
      ...params.messages,
      { role: 'assistant', content: '先算。', reasoning_content: '思考', tool_calls: [
        { id: 'a', type: 'function', function: { name: 'calc', arguments: '{"expression":"1+2"}' } },
        { id: 'b', type: 'function', function: { name: 'search_web', arguments: '{"query":"天气"}' } },
      ] },
      { role: 'tool', tool_call_id: 'a', content: '3' },
      { role: 'tool', tool_call_id: 'b', content: '晴' },
    ],
  });
  expect(compileNetwork).toHaveBeenCalledTimes(1);
  expect(compileNetwork).toHaveBeenCalledWith('天气');
  expect(progress()).toContainEqual(expect.objectContaining({ text: '先算。答案', isFinish: false }));
  expect(progress().filter(p => p.isFinish)).toEqual([{ id: 'final', text: '先算。答案是3', reasoningContent: '思考完成', isFinish: true }]);
  expect(result).toMatchObject({
    id: 'final', text: '先算。答案是3', reasoningContent: '思考完成', tool_calls: [],
    usage: { prompt_tokens: 24, completion_tokens: 10, total_tokens: 34 },
  });
});

it('keeps consecutive tool rounds separate and reports completion only after the final answer', async () => {
  function calculation(id: string, expression: string) {
    const call = { index: 0, id, type: 'function', function: { name: 'calc', arguments: JSON.stringify({ expression }) } };
    return sse(chunk({ tool_calls: [call] }), chunk({}, 'tool_calls'));
  }
  post.mockResolvedValueOnce(calculation('a', '1+2'))
    .mockResolvedValueOnce(calculation('b', '3*2'))
    .mockResolvedValueOnce(sse(chunk({ content: '6' }, 'stop')));
  const result = await runNativeChat(params);
  expect(post.mock.calls[2][1]).toMatchObject({
    messages: [
      ...params.messages,
      { role: 'assistant', tool_calls: [{ id: 'a' }] },
      { role: 'tool', tool_call_id: 'a', content: '3' },
      { role: 'assistant', tool_calls: [{ id: 'b' }] },
      { role: 'tool', tool_call_id: 'b', content: '6' },
    ],
  });
  expect(result.text).toBe('6');
  expect(progress()).toEqual([expect.objectContaining({ text: '6', isFinish: true })]);
});

it('never runs a truncated tool request or a call beyond the round limit', async () => {
  const call = { index: 0, id: 'a', type: 'function', function: { name: 'search_web', arguments: '{"query":"天气"}' } };
  post.mockResolvedValueOnce(sse(chunk({ tool_calls: [call] }, 'length')));
  await expect(runNativeChat(params)).rejects.toThrow('工具调用不完整');
  post.mockResolvedValueOnce(sse(chunk({ tool_calls: [call] })));
  await expect(runNativeChat(params)).rejects.toThrow('工具调用不完整');
  const partial = { ...call, index: 1, id: 'b', function: { name: 'calc', arguments: '{"expression":"1+' } };
  post.mockResolvedValueOnce(sse(chunk({ tool_calls: [call, partial] }, 'tool_calls')));
  await expect(runNativeChat(params)).rejects.toThrow('工具调用不完整');
  post.mockResolvedValueOnce(sse(chunk({ tool_calls: [call] }, 'tool_calls')));
  await expect(runNativeChat({ ...params, maxIterations: 0 })).rejects.toThrow('轮次上限');
  expect(compileNetwork).not.toHaveBeenCalled();
  expect(post).toHaveBeenCalledTimes(4);
});

it('does not execute a tool when an upstream error follows its argument fragments', async () => {
  const call = { index: 0, id: 'a', type: 'function', function: { name: 'search_web', arguments: '{"query":"天气"}' } };
  post.mockResolvedValueOnce(sse(chunk({ tool_calls: [call] }), { error: { message: 'error' } }));
  await expect(runNativeChat(params)).rejects.toThrow('流式响应未完成');
  expect(compileNetwork).not.toHaveBeenCalled();
  expect(progress()).toEqual([]);
});

it('keeps synchronous tool calls working when no progress callback is provided', async () => {
  const call = { id: 'a', type: 'function', function: { name: 'calc', arguments: '{"expression":"2*3"}' } };
  post.mockResolvedValueOnce({ data: { choices: [{ message: { tool_calls: [call] } }] } })
    .mockResolvedValueOnce({ data: { choices: [{ message: { content: '6' } }] } });
  const result = await runNativeChat({ ...params, onProgress: undefined });
  expect(result.text).toBe('6');
  expect(post.mock.calls[0][1]).not.toHaveProperty('stream', true);
  expect(post.mock.calls[1][1]).toMatchObject({
    messages: expect.arrayContaining([{ role: 'tool', tool_call_id: 'a', content: '6' }]),
  });
});

it('replays Responses output items and executes a streamed call once even when item and call IDs differ', async () => {
  const item = { type: 'function_call', id: 'fc1', call_id: 'call1', name: 'search_web', arguments: '' };
  const completed = { ...item, arguments: '{"query":"天气"}' };
  const reasoning = { type: 'reasoning', id: 'rs1', summary: [] };
  post.mockResolvedValueOnce(sse(
    { type: 'response.output_item.added', item },
    { type: 'response.function_call_arguments.delta', item_id: item.id, delta: '{"query":' },
    { type: 'response.function_call_arguments.delta', item_id: item.id, delta: '"天气"}' },
    { type: 'response.output_item.done', item: completed },
    { type: 'response.completed', response: { id: 'r1', output: [reasoning, completed] } },
  )).mockResolvedValueOnce(sse(
    { type: 'response.output_text.delta', delta: '晴' },
    { type: 'response.completed', response: { id: 'r2', output_text: '晴天' } },
  ));
  jest.mocked(compileNetwork).mockResolvedValueOnce('晴');
  const result = await runNativeChat({ ...params, km: false, model: 'gpt-5' });
  expect(post).toHaveBeenCalledTimes(2);
  expect(compileNetwork).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[1][1]).toMatchObject({
    stream: true, tools: expect.any(Array),
    input: [expect.anything(), reasoning, completed, { type: 'function_call_output', call_id: 'call1', output: '晴' }],
  });
  expect(progress()).toContainEqual(expect.objectContaining({ text: '晴', isFinish: false }));
  expect(progress().filter(p => p.isFinish)).toEqual([expect.objectContaining({ text: '晴天' })]);
  expect(result).toMatchObject({ id: 'r2', text: '晴天' });
});

it('replays signed Gemini function parts and continues with streamed text', async () => {
  const part = { thoughtSignature: 'signature', functionCall: { name: 'calc', id: 'c1', args: { expression: '2*3' } } };
  post.mockResolvedValueOnce(sse(
    { candidates: [{ content: { parts: [part] } }] },
    { candidates: [{ finishReason: 'STOP' }] },
  )).mockResolvedValueOnce(sse(
    { responseId: 'g2', candidates: [{ content: { parts: [{ text: '结果' }] } }] },
    { candidates: [{ content: { parts: [{ text: '是6' }] }, finishReason: 'STOP' }] },
  ));
  const result = await runNativeChat({ ...params, km: false, model: 'gemini-pro' });
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[1][0]).toContain('streamGenerateContent?alt=sse');
  expect(post.mock.calls[1][1]).toMatchObject({
    tools: expect.any(Array),
    contents: [
      expect.anything(), { role: 'model', parts: [part] },
      { role: 'user', parts: [{ functionResponse: { id: 'c1', name: 'calc', response: { content: '6' } } }] },
    ],
  });
  expect(progress()).toContainEqual(expect.objectContaining({ text: '结果', isFinish: false }));
  expect(progress().filter(p => p.isFinish)).toEqual([expect.objectContaining({ text: '结果是6' })]);
  expect(result).toMatchObject({ id: 'g2', text: '结果是6' });
});

it('assembles Responses argument fragments when the final event omits the call and echoes only reasoning', async () => {
  const item = { type: 'function_call', id: 'fc1', call_id: 'call1', name: 'calc', arguments: '' };
  const reasoning = { type: 'reasoning', id: 'rs1', summary: [] };
  post.mockResolvedValueOnce(sse(
    { type: 'response.output_item.added', item },
    { type: 'response.function_call_arguments.delta', item_id: 'fc1', delta: '{"expression":"2' },
    { type: 'response.function_call_arguments.delta', item_id: 'fc1', delta: '+3"}' },
    { type: 'response.completed', response: { id: 'r1', output: [reasoning] } },
  )).mockResolvedValueOnce(sse({ type: 'response.completed', response: { output_text: '5' } }));
  const result = await runNativeChat({ ...params, km: false, model: 'gpt-5' });
  expect(result.text).toBe('5');
  expect(post.mock.calls[1][1]).toMatchObject({
    input: [expect.anything(), reasoning, { ...item, arguments: '{"expression":"2+3"}' },
      { type: 'function_call_output', call_id: 'call1', output: '5' }],
  });
});
