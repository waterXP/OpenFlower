import type { Request, Response } from 'express';
import { ChatgptService } from './chatgpt.service';
import * as native from './native';
import { kmContext } from '../auth/km-models';

function setup() {
  const model = 'deepseek-flash-official';
  const wishGet = jest.fn();
  const getConfigs = jest.fn();
  const history = {
    buildMessageFromParentMessageId: async () => ({ context: [{ role: 'user', content: 'test' }] }),
    setData: jest.fn(),
  };
  const saveChatLog = jest.fn();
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
    chatLogService: { saveChatLog },
  }) as ChatgptService;
  return { model, service, saveChatLog, wishGet, getConfigs };
}

it('sends both image attachments to the assistant and writes one text field containing only the original URLs', async () => {
  const { model, service, saveChatLog } = setup();
  const req = { user: { id: 7 }, headers: {} } as Request;
  const urls = ['http://localhost:12002/service_file/cat.png', 'https://cdn.example.org/b.png?q=a,b'];
  const images = ['data:image/png;base64,ZmFrZQ==', urls[1]];
  const run = jest.spyOn(native, 'runNativeChat').mockResolvedValueOnce({ text: '完成' });
  try {
    await service.chatProcess({ model, prompt: '@图片1 替换为@图片2', options: {}, file_url: images }, req, undefined,
      () => undefined, { logFileUrls: urls });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0].messages.at(-1).content).toMatchObject([
      { type: 'text' }, { type: 'image', data: 'ZmFrZQ==' }, { type: 'image', url: urls[1] },
    ]);
    expect(saveChatLog.mock.calls[0][0]).toMatchObject({ role: 'user', fileType: 'image', fileContent: JSON.stringify(urls) });
    expect(JSON.stringify(saveChatLog.mock.calls)).not.toContain('ZmFrZQ==');
  } finally {
    run.mockRestore();
  }
});

it('does not blame model permissions if the reply was received but its log failed to save', async () => {
  const { model, service, saveChatLog } = setup();
  const gateway = {
    read: async () => ({ models: [{ id: model, type: 'chat', systemCode: 'model-api' }] }),
    modelKey: async () => 'fixture',
  };
  const run = jest.spyOn(native, 'runNativeChat').mockResolvedValueOnce({ text: '完成' });
  saveChatLog.mockRejectedValueOnce(new Error('private database detail'));
  try {
    const req = { user: { id: 7 }, headers: {} } as Request;
    await expect(kmContext.run({ owner: 7, jti: 'fixture', gateway: gateway as any }, () =>
      service.chatProcess({ model, prompt: 'test', options: {} }, req, undefined, () => undefined),
    )).rejects.toThrow('模型已返回结果，但处理回复时出错');
    expect(run).toHaveBeenCalledTimes(1);
  } finally {
    run.mockRestore();
  }
});

it('flushes reasoning before any answer text and flushes each following snapshot', async () => {
  const { model, service, wishGet, getConfigs } = setup();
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
