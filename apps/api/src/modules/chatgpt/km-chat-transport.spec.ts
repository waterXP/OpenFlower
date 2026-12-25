import axios from 'axios';
import { promises as dns } from 'dns';
import { kmContext } from '../auth/km-models';
import { ModelDisplayConfigService } from '../modelDisplayConfig/modelDisplayConfig.service';
import { runNativeChat } from './native';

jest.mock('./openai', () => ({ getTokenCount: () => 0 }));
jest.mock('dns', () => ({ ...jest.requireActual('dns'), promises: { lookup: jest.fn() } }));

const params = {
  apiKey: 'fixture', model: 'deepseek-flash-official', km: true, restrictToPublicUrl: true,
  proxyUrl: 'https://model-api.forwe.store', messages: [{ role: 'user', content: 'test' }],
};
const addresses = [{ address: '8.8.8.8', family: 4 }];
const lookup = dns.lookup as jest.Mock;
const response = { data: { choices: [{ message: { content: 'ok' } }] } };

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  lookup.mockReset();
});

it('overlaps DNS with listing chat models, shares one validated lookup and reuses the connection pool', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
  let resolve!: (value: typeof addresses) => void;
  lookup.mockReturnValueOnce(new Promise(done => { resolve = done; })).mockResolvedValue(addresses);
  const post = jest.spyOn(axios, 'post').mockResolvedValue(response);
  const display = new ModelDisplayConfigService({ find: async () => [] } as any);
  const models = [{ id: params.model, name: 'test', type: 'chat', systemCode: 'model-api' }];
  const scope = { gateway: { read: async () => ({ models }) } as any, owner: 2, jti: 'test' };
  await kmContext.run(scope, async () => {
    expect(await display.clientList('chat')).toHaveLength(1);
  });
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(lookup).toHaveBeenCalledWith('model-api.forwe.store', { all: true });
  const chat = runNativeChat(params);
  resolve(addresses);
  await chat;
  await runNativeChat({ ...params, apiKey: 'another-key' });
  const first = post.mock.calls[0][2];
  const second = post.mock.calls[1][2];
  expect(first).toMatchObject({ proxy: false, maxRedirects: 0 });
  expect(second.httpsAgent).toBe(first.httpsAgent);
  expect(second.httpsAgent.keepAlive).toBe(true);
  expect(second.headers.Authorization).toBe('Bearer another-key');
  const connect = (host: string, all: boolean) => new Promise((done, reject) =>
    first.httpsAgent.options.lookup(host, { all }, (err, address) => err ? reject(err) : done(address)));
  await expect(connect('model-api.forwe.store', true)).resolves.toEqual(addresses);
  await expect(connect('model-api.forwe.store', false)).resolves.toEqual('8.8.8.8');
  await expect(connect('unlisted.invalid', true)).rejects.toThrow();
  expect(lookup).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(121_000);
  lookup.mockResolvedValueOnce([...addresses, { address: '127.0.0.1', family: 4 }]);
  await expect(runNativeChat(params)).rejects.toThrow();
  expect(post).toHaveBeenCalledTimes(2);
  await expect(runNativeChat(params)).resolves.toMatchObject({ text: 'ok' });
  expect(lookup).toHaveBeenCalledTimes(3);
});

it('does not cache failed resolutions or pool user-supplied endpoints', async () => {
  const post = jest.spyOn(axios, 'post').mockResolvedValue(response);
  lookup.mockRejectedValueOnce(new Error('lookup unavailable')).mockResolvedValue(addresses);
  const other = { ...params, proxyUrl: 'https://model-info.forwe.store' };
  await expect(runNativeChat(other)).rejects.toThrow();
  await runNativeChat(other);
  await runNativeChat({ ...other, km: false, model: 'claude-test' });
  await runNativeChat({ ...other, km: false, model: 'claude-test' });
  expect(lookup).toHaveBeenCalledTimes(4);
  expect(post.mock.calls[1][2].httpsAgent).not.toBe(post.mock.calls[0][2].httpsAgent);
  expect(post.mock.calls[2][2].httpsAgent).not.toBe(post.mock.calls[1][2].httpsAgent);
});

it('passes two assistant images as ordered attachments alongside the text for DeepSeek Flash', async () => {
  lookup.mockResolvedValue(addresses);
  const post = jest.spyOn(axios, 'post').mockResolvedValue(response);
  const text = '@图片1 按图中的动物替换成@图片2';
  const url = 'https://cdn.example.org/second.png';
  await runNativeChat({ ...params, messages: [{ role: 'user', content: [
    { type: 'text', text },
    { type: 'image', data: 'ZmFrZQ==', mimeType: 'image/png' },
    { type: 'image', url },
  ] }] });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1]).toMatchObject({
    model: params.model,
    messages: [{ role: 'user', content: [
      { type: 'text', text },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,ZmFrZQ==' } },
      { type: 'image_url', image_url: { url } },
    ] }],
  });
});
