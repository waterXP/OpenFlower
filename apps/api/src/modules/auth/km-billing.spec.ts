import { kmContext } from './km-models';
import { VideoEnhanceService } from '../video-enhance/video-enhance.service';
import { PicWishService } from '../pic-wish/pic-wish.service';
import { QueueService } from '../queue/queue.service';
import { MjBatchService } from '../mj-batch/mj-batch.service';
import { AudioMusicService } from '../audio/audioMusic.service';
import { ChatgptService } from '../chatgpt/chatgpt.service';
import { OrderService } from '../order/order.service';
import { CramiService } from '../crami/crami.service';

const req = { user: { km: true, id: 7 } } as any;
const image = { image_url: 'https://example.test/source.png' };
const video = { video_url: 'https://example.test/source.mp4', resolution: '1080P' };
const hd = Object.create(VideoEnhanceService.prototype);
const pic = Object.create(PicWishService.prototype);
const queue = Object.create(QueueService.prototype);

describe('KM sessions cannot start platform-only operations', () => {
  it.each([
    ['HD', () => hd.superResolve(req, video)],
    ...['segmentation', 'scale', 'colorize', 'imgStyle', 'enhance', 'watermark', 'inpaint'].map(type =>
      [type, () => pic.modifyPic(req, image, type)] as const),
    ['angle', () => pic.generateMultiAngle(req, image)],
    ['focus', () => pic.focusSegment(req, image)],
    ['poster', () => pic.generatePoster(req, { title: 'test' })],
    ['modeling', () => queue.addModelingTask({}, req)],
    ['music', () => queue.addSunoQueue({}, req)],
    ['try-on', () => queue.addEcommerce({}, req)],
    ['outpainting', () => queue.addRealisticoutpainter({}, req)],
    ['replacement', () => queue.addRealistic({}, req)],
    ['music tool', () => Object.create(AudioMusicService.prototype).submit(req, {})],
    ['old draw', () => Object.create(ChatgptService.prototype).draw({}, req)],
    ['batch', () => Object.create(MjBatchService.prototype).createBatchTask(7, {}, req)],
    ['order', () => Object.create(OrderService.prototype).buy({}, req)],
    ['redeem', () => Object.create(CramiService.prototype).useCrami(req, {})],
  ] as const)('rejects %s before accessing providers or balances', async (_, submit) => {
    await expect(submit()).rejects.toMatchObject({ status: 403, message: expect.stringContaining('暂未开放') });
  });

  it('also checks the authenticated scope and preserves local account access', async () => {
    const start = jest.fn().mockRejectedValue(new Error('concurrency check'));
    const local = Object.assign(Object.create(VideoEnhanceService.prototype), { userConcurrencyService: { assertCanStartTask: start } });
    const user = { user: { id: 7 } };
    await kmContext.run({ owner: 7 } as any, async () => {
      await expect(local.superResolve(user, video)).rejects.toMatchObject({ status: 403 });
    });
    await expect(local.superResolve(user, video)).rejects.toThrow('concurrency check');
    expect(start).toHaveBeenCalledTimes(1);
  });
});
