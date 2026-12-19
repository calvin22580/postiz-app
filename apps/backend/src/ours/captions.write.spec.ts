// OURS (2026-12-12): "Write next week's posts" names the business the weekly
// screen was showing; the signed-in session still decides the business.
// No database, AI or network.
import { describe, expect, it, vi } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import type { Organization } from '@prisma/client';
import { CaptionsController } from '@gitroom/backend/ours/captions.controller';
import { WriteCaptionsDto } from '@gitroom/nestjs-libraries/ours/captions/dtos/caption.dto';

vi.mock('@gitroom/nestjs-libraries/ours/captions/caption.service', () => ({ CaptionService: class {} }));

// as in apps/backend/src/main.ts
const pipe = new ValidationPipe({ transform: true });
const validate = (body: unknown): Promise<WriteCaptionsDto> =>
  pipe.transform(body, { type: 'body', metatype: WriteCaptionsDto });

const businessA = { id: 'business-a' } as Organization;
const businessB = { id: 'business-b' } as Organization;

describe('POST /ours/captions/write', () => {
  it('refuses a page from before the check (no business named) before reaching the service', async () => {
    for (const body of [{}, { organizationId: '' }, { organizationId: 42 }, { organizationId: 'x'.repeat(129) }]) {
      await expect(validate(body)).rejects.toMatchObject({
        status: 400,
        response: { message: expect.arrayContaining([expect.stringContaining('Reload this page')]) },
      });
    }
  });

  it('passes the session business and the one the screen showed, never the body’s as the business', async () => {
    const service = {
      startWritingFromScreen: vi.fn(async (orgId: string) => ({ week: null, nextWeekStart: '2026-12-14', organizationId: orgId })),
    };
    const controller = new CaptionsController(service as never);
    const body = await validate({ organizationId: 'business-a' });
    await controller.write(businessB, body);
    expect(service.startWritingFromScreen).toHaveBeenCalledExactlyOnceWith('business-b', 'business-a');
  });

  it('answers the week with the session business it belongs to', async () => {
    const service = {
      getWeekForScreen: vi.fn(async (orgId: string) => ({ week: null, nextWeekStart: '2026-12-14', organizationId: orgId })),
    };
    const controller = new CaptionsController(service as never);
    expect(await controller.getWeek(businessA)).toMatchObject({ organizationId: 'business-a' });
    expect(service.getWeekForScreen).toHaveBeenCalledExactlyOnceWith('business-a');
  });
});
