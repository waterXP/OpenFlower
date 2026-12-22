import type { Request, Response } from 'express';
import { ChatgptService } from './chatgpt.service';
import * as native from './native';

it('flushes reasoning before any answer text and flushes each following snapshot', async () => {
  const model = 'deepseek-flash-official';
  const wishGet = jest.fn();
  const getConfigs = jest.fn();
  const history = {
    buildMessageFromParentMessageId: async () => ({ context: [{ role: 'user', content: 'test' }] }),
    setData: jest.fn(),
  };
  const service = Object.assign(Object.create(ChatgptService.prototype), {
    userBalanceService: { prepareBillingOwner: jest.fn(), queryUserBalance: jest.fn() },
    modelDisplayConfigService: { clientList: async () => [{ model }] },
    customChatCredentialService: { resolveEnabled: async () => ({ apiKey: 'fixture', baseUrl: 'https://fixture.invalid' }) },
    conversationStore: { forConversation: () => history, getUuid: () => 'id' },
    chatGroupService: { getGroupInfoFromId: async () => ({ config: '{"modelInfo":{}}' }) },
    userService: { checkUserStatus: jest.fn() },
    badwordsService: { checkBadWords: jest.fn() },
    autoreplyService: { checkAutoReply: jest.fn() },
    globalConfigService: { getConfigs },
    RedisCacheService: { wishGet },
    chatLogService: { saveChatLog: jest.fn() },
  }) as ChatgptService;
  const delivered: string[] = [];
  let pending = '';
  const res = {
    setHeader: jest.fn(), status: jest.fn(), on: jest.fn(), end: jest.fn(),
    write(chunk: string) { pending += chunk; },
    flush() { delivered.push(pending); pending = ''; },
  };
  const req = { user: { id: 7 } } as Request;
  const run = jest.spyOn(native, 'runNativeChat').mockImplementationOnce(async ({ onProgress }) => {
    onProgress({ text: '', reasoningContent: '推' });
    onProgress({ text: '', reasoningContent: '推理' });
    onProgress({ text: '答', reasoningContent: '推理' });
    return { text: '答', reasoningContent: '推理' };
  });
  try {
    await service.chatProcess({ model, prompt: 'test', options: { enableTools: true } }, req, res as unknown as Response);
    expect(run).toHaveBeenCalledTimes(1);
    expect(wishGet).not.toHaveBeenCalled();
    expect(getConfigs).not.toHaveBeenCalledWith(['openaiTimeoutMs']);
    expect(res.setHeader).toHaveBeenCalledWith('X-Accel-Buffering', 'no');
    expect(delivered.map(line => JSON.parse(line))).toMatchObject([
      { text: '', reasoningContent: '推' },
      { text: '', reasoningContent: '推理' },
      { text: '答', reasoningContent: '推理' },
    ]);
  } finally {
    run.mockRestore();
  }
});
