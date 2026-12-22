// OURS (QA R11-003): an approval names the version of the post the owner
// saw, and in "Approve all" the posts still to come. A body without them, or
// with a malformed list, is refused before it reaches the service.
// No database, AI or network.
import { describe, expect, it, vi } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import type { Organization } from '@prisma/client';
import { CaptionsController } from '@gitroom/backend/ours/captions.controller';
import { ApproveCaptionDto, EditCaptionDto } from '@gitroom/nestjs-libraries/ours/captions/dtos/caption.dto';

vi.mock('@gitroom/nestjs-libraries/ours/captions/caption.service', () => ({ CaptionService: class {} }));

// as in apps/backend/src/main.ts
const pipe = new ValidationPipe({ transform: true });
const validate = (body: unknown): Promise<ApproveCaptionDto> =>
  pipe.transform(body, { type: 'body', metatype: ApproveCaptionDto });

const refused = { status: 400, response: { message: expect.arrayContaining([expect.stringContaining('Reload this page')]) } };
const VERSION = '2030-01-01T09:00:00.000Z~1893456000000~-';
const base = { integrationId: 'sbx', version: VERSION };

describe('POST /ours/captions/:id/approve', () => {
  it('refuses an approval that names no version of the post', async () => {
    for (const version of [undefined, '', 42, null, 'x'.repeat(65)]) {
      await expect(validate({ integrationId: 'sbx', version })).rejects.toMatchObject(refused);
    }
  });

  it('refuses a malformed "Approve all" list rather than reading it as no other posts', async () => {
    for (const batch of [null, 'd2', {}, [[]], [null], ['d2'], [{}], [{ id: 'd2' }], [{ id: 'd2', version: '' }], [{ id: 5, version: VERSION }]]) {
      await expect(validate({ ...base, batch }), JSON.stringify(batch)).rejects.toMatchObject(refused);
    }
    const tooMany = Array.from({ length: 101 }, (_, i) => ({ id: `d${i}`, version: VERSION }));
    await expect(validate({ ...base, batch: tooMany })).rejects.toMatchObject(refused);
  });

  it('passes the version and the posts still to come to the service', async () => {
    const service = { approve: vi.fn(async () => ({ week: null })) };
    const controller = new CaptionsController(service as never);
    const org = { id: 'business-a' } as Organization;

    await controller.approve(org, 'd1', await validate(base));
    expect(service.approve).toHaveBeenLastCalledWith('business-a', 'd1', 'sbx', undefined, VERSION, undefined, undefined);

    await controller.approve(org, 'd1', await validate({ ...base, batch: [] }));
    expect(service.approve).toHaveBeenLastCalledWith('business-a', 'd1', 'sbx', undefined, VERSION, [], undefined);

    const batch = [{ id: 'd2', version: VERSION }];
    await controller.approve(org, 'd1', await validate({ ...base, choice: 'general', batch }));
    expect(service.approve).toHaveBeenLastCalledWith('business-a', 'd1', 'sbx', 'general', VERSION, [
      expect.objectContaining(batch[0]),
    ], undefined);

    // photo touch-ups: the photo version the owner saw goes along too
    await controller.approve(org, 'd1', await validate({ ...base, photoVersion: 3 }));
    expect(service.approve).toHaveBeenLastCalledWith('business-a', 'd1', 'sbx', undefined, VERSION, undefined, 3);
  });
});

// QA R13-001: an edit names the version of the post the editor opened
describe('PUT /ours/captions/:id/text', () => {
  const validateEdit = (body: unknown): Promise<EditCaptionDto> =>
    pipe.transform(body, { type: 'body', metatype: EditCaptionDto });

  it('refuses an edit that names no version of the post', async () => {
    for (const version of [undefined, '', 42, null, 'x'.repeat(65)]) {
      await expect(validateEdit({ text: 'New words', version })).rejects.toMatchObject({
        status: 400,
        response: { message: expect.arrayContaining([expect.stringContaining('Reload this page')]) },
      });
    }
  });

  it('passes the version the editor opened to the service', async () => {
    const service = { editText: vi.fn(async () => ({ week: null })) };
    const controller = new CaptionsController(service as never);
    await controller.editText({ id: 'business-a' } as Organization, 'd1', await validateEdit({ text: 'New words', version: VERSION }));
    expect(service.editText).toHaveBeenCalledWith('business-a', 'd1', 'New words', VERSION);
  });
});
