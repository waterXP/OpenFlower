import { ChatLogService } from './chatLog.service';

describe('ChatLogService chatList', () => {
  it('reads a list of attachment URLs while preserving single URL and empty records', async () => {
    const urls = ['https://cdn.example.org/file.png?a=b,c', 'https://cdn.example.org/b.jpg'];
    const rows = [JSON.stringify(urls), urls[0], null].map(fileContent => ({
      fileContent, role: 'user', createdAt: new Date(),
    }));
    const service = new ChatLogService({ find: async () => rows } as any, {} as any, {} as any);
    const messages = await service.chatList({ user: { id: 3 } } as any, {} as any);
    expect(messages.map(message => message.fileContent)).toEqual([urls, urls[0], null]);
  });

  it('returns no messages when the requested group does not belong to the user', async () => {
    const chatLogRepository = { find: jest.fn() };
    const chatGroupRepository = { findOne: jest.fn().mockResolvedValue(null) };
    const service = new ChatLogService(chatLogRepository as any, {} as any, chatGroupRepository as any);

    await expect(service.chatList({ user: { id: 3 } } as any, { groupId: 9 })).resolves.toEqual([]);

    expect(chatGroupRepository.findOne).toHaveBeenCalledWith({
      where: { id: 9, userId: 3, isDelete: false },
    });
    expect(chatLogRepository.find).not.toHaveBeenCalled();
  });
});
