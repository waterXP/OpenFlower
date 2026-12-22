import { Logger } from '@nestjs/common';
import axios from 'axios';
import { Readable } from 'node:stream';
import { inspect } from 'node:util';
import { sendMessageFromOpenAi } from '@/modules/chatgpt/openai';
import * as media from './publicHttpTarget';
import { getTripo3dTaskInfo, uploadFile } from '@/modules/modeling/common/utils';

jest.mock('axios', () => ({ default: jest.fn() }));
jest.mock('@dqbd/tiktoken', () => ({ get_encoding: () => ({ encode: () => [] }) }));
jest.mock('@/common/utils', () => jest.requireActual('@/common/utils/removeSpecialCharacters'));

describe('provider log privacy', () => {
  const request = axios as unknown as jest.Mock;
  const inputs = { apiKey: 'private-key', model: 'gpt-4', axiosData: { user: 'private-user' } };
  const messages = [{ role: 'user', content: 'private-prompt' }];
  const logs: unknown[] = [];

  beforeEach(() => {
    request.mockReset();
    logs.length = 0;
    const capture = (...args: unknown[]) => { logs.push(...args); };
    for (const level of ['log', 'debug', 'warn', 'error'] as const) {
      jest.spyOn(Logger, level).mockImplementation(capture);
      jest.spyOn(console, level).mockImplementation(capture);
    }
  });
  afterEach(() => {
    jest.restoreAllMocks();
    expect(inspect(logs, { depth: null })).not.toContain('private-');
  });

  it('keeps credentials, history, streamed output and malformed chunks out of logs', async () => {
    const events = [
      'data: private-invalid\n\n',
      'data: {"choices":[{"delta":{"content":"private-reply"}}]}\n\n',
      'data: {"choices":[{"finish_reason":"stop"}]}\n\n',
    ];
    request.mockResolvedValue({ data: Readable.from(events) });
    await expect(sendMessageFromOpenAi(messages, inputs)).resolves.toMatchObject({ text: 'private-reply' });
    expect(request.mock.calls[0][0]).toMatchObject({
      headers: { Authorization: 'Bearer private-key' },
      data: { messages, user: 'private-user' },
    });
  });

  it('propagates upstream failures without printing the response or error text', async () => {
    const failure = { message: 'private-error', response: { status: 401, data: { error: 'private-body' } } };
    request.mockRejectedValue(failure);
    await expect(sendMessageFromOpenAi(messages, inputs)).rejects.toBe(failure);
  });

  it('keeps Tripo polling credentials, task IDs and returned file links private', async () => {
    const data = { url: 'https://example.invalid/private-result' };
    request.mockResolvedValue({ data: { data } });
    await expect(getTripo3dTaskInfo('private-task', 'https://example.invalid', 'private-key')).resolves.toEqual(data);
    expect(request.mock.calls[0][0].headers.Authorization).toBe('Bearer private-key');
  });

  it('does not print upstream errors or task URLs on a failed poll', async () => {
    request.mockRejectedValue({ response: { status: 400, data: { message: 'private-body' } } });
    await expect(getTripo3dTaskInfo('private-task', 'https://example.invalid', 'private-key')).rejects.toThrow();
  });

  it('does not log the Tripo source URL or upload errors', async () => {
    const failure = new Error('private-error');
    const config = { getConfigs: async ([name]: string[]) => name === 'tripo3dToken' ? 'private-key' : 'https://example.invalid' };
    const upload = () => uploadFile(config as any, 'https://example.invalid/private-file.png');
    jest.spyOn(media, 'downloadPublicImage').mockResolvedValueOnce(Buffer.from('89504e470d0a1a0a', 'hex')).mockRejectedValueOnce(failure);
    request.mockResolvedValue({ data: { data: { image_token: 'private-image' } } });
    await expect(upload()).resolves.toEqual({ type: 'png', file_token: 'private-image' });
    await expect(upload()).rejects.toBe(failure);
  });
});
