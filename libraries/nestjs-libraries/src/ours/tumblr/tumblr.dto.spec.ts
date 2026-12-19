import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TumblrDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/tumblr.dto';

// Upstream's Tumblr settings form sends title "" when the owner leaves the
// optional Title box empty. Those posts must still be accepted.
const errors = async (settings: Record<string, unknown>) =>
  (await validate(plainToInstance(TumblrDto, settings) as object)).flatMap(
    (e) => Object.keys(e.constraints || {})
  );

describe('Tumblr post settings', () => {
  it('accepts a post with the Title box left empty', async () => {
    expect(await errors({ title: '', link: '', sourceUrl: '', tags: '' })).toEqual([]);
    expect(await errors({})).toEqual([]);
  });

  it('still checks a title that was typed', async () => {
    expect(await errors({ title: 'Hello Tumblr' })).toEqual([]);
    expect(await errors({ title: 'x'.repeat(4097) })).toEqual(['maxLength']);
    expect(await errors({ title: 42 })).toContain('isString');
  });
});
