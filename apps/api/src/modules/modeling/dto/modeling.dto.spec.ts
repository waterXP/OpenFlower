import { ValidationPipe } from '@nestjs/common';
import { addModelingDto, modelingFindDto } from './modeling.dto';

const pipe = new ValidationPipe({
  whitelist: true, transform: true, forbidUnknownValues: false,
  transformOptions: { enableImplicitConversion: true },
});
const validateTask = (body: object) => pipe.transform(body, { type: 'body', metatype: addModelingDto });

describe('3D generator request validation', () => {
  it.each([
    { type: 'text_to_model', prompt: '陶瓷杯', negative_prompt: '字', text_seed: 0, model_seed: null, face_limit: 5000, texture: true, texture_seed: 0, pbr: false },
    { type: 'image_to_model', fileList: ['https://cdn.example/a.jpg'], model_seed: 123 },
    { type: 'multiview_to_model', fileList: ['front.png', 'right.png', 'back.png'], viewMode: 'RIGHT', orthographic_projection: false },
  ])('preserves $type fields through the global whitelist', async fields => {
    const body = { mode: 'tripo3d', model_version: 'v2.0-20240919', ...fields };
    await expect(validateTask({ ...body, userId: 42 })).resolves.toEqual(body);
  });

  it.each([{}, { mode: 'other', type: 'text_to_model', prompt: '杯子' }, { mode: 'tripo3d', type: 'invalid' },
    { mode: 'tripo3d', type: 'text_to_model', prompt: '   ' }, { mode: 'tripo3d', type: 'image_to_model' },
  ])('rejects incomplete or unsupported requests %j', async body => {
    await expect(validateTask(body)).rejects.toThrow();
  });

  it('keeps numeric pagination when loading more history', async () => {
    await expect(pipe.transform({ page: '2', pageSize: '10' }, { type: 'query', metatype: modelingFindDto }))
      .resolves.toEqual({ page: 2, pageSize: 10 });
  });
});
