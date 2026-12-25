import { ConfigService } from '@nestjs/config';
import * as tools from '@/common/utils/tools';
import { ChatgptService } from './chatgpt.service';

it('passes Redis credentials to the chat store without interpreting them as a URL', async () => {
  const redis = { host: 'cache.example.invalid', port: 6379, username: 'app', password: 'example#A%7!' };
  const store = jest.fn();
  const loader = tools as unknown as { importDynamic: (path: string) => Promise<unknown> };
  const imports = jest.spyOn(loader, 'importDynamic').mockImplementation(async (modulePath) => {
    if (modulePath === '@keyv/redis') return store;
    if (modulePath === 'keyv') return jest.fn();
    return {};
  });
  try {
    const service = Object.assign(Object.create(ChatgptService.prototype), {
      configService: new ConfigService({ redis }),
    });
    await service.onModuleInit();
    expect(store).toHaveBeenCalledWith(redis);
  } finally {
    imports.mockRestore();
  }
});
