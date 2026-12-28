// OURS (2026-12-21): a single scheduled post saved with a date that has
// passed: the question says "Just update" keeps the time it is queued for and
// only "Post Now" sends it straight away (QA round 4, R04-010).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';

// a real i18next instance with the app's defaults, so its HTML escaping of
// interpolated values (a date's "/" becomes "&#x2F;") shows up here too
const i18n = vi.hoisted(() => ({ t: undefined as any }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => i18n.t,
}));

const paused = vi.hoisted(() => ({ ids: [] as (string | undefined)[] }));
vi.mock('@gitroom/frontend/ours/post-pause/post.pause.hooks', () => ({
  useWaitingPost: () => (id?: string) => paused.ids.includes(id),
}));

import { OursPastDateQuestion } from '@gitroom/frontend/ours/calendar/past.date.question';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';

const ask = (publishDate?: string) =>
  renderToStaticMarkup(
    createElement(OursPastDateQuestion, { posts: [{ posts: publishDate ? [{ publishDate }] : [] }] })
  );

beforeAll(async () => {
  const instance = i18next.createInstance();
  await instance.init({ lng: 'en', resources: {}, showSupportNotice: false } as any);
  i18n.t = instance.t.bind(instance);
  setUserTimezone('Europe/London');
});
afterAll(() => setUserTimezone(null));

describe('past-date question for a scheduled post', () => {
  it('names the time the post stays queued for, in the owner\'s time zone', () => {
    expect(ask('2026-12-26T15:35:00.000Z')).toBe(
      'That date has already passed. Post now to send it straight away, or just update the details and it stays scheduled for 26/12/2026 15:35.'
    );
    expect(ask('2026-12-26T15:35:00.000Z')).not.toContain('&#x2F;');
    // British Summer Time
    expect(ask('2027-06-01T08:00:00.000Z')).toContain('scheduled for 01/06/2027 09:00.');
  });

  it('still explains the choice without a stored time', () => {
    expect(ask()).toBe(
      'That date has already passed. Post now to send it straight away, or just update the details and it stays scheduled for its current time.'
    );
  });

  it('says that a post whose time passed while posts were paused never went out', () => {
    paused.ids = ['held'];
    const html = renderToStaticMarkup(createElement(OursPastDateQuestion, { posts: [{ posts: [{ id: 'held', publishDate: '2026-12-26T15:35:00.000Z' }] }] }));
    paused.ids = [];
    expect(html).toMatch(/hasn’t gone out.*keeps waiting for you to choose a new time/);
  });

  it('is drawn in place of upstream\'s sentence only, so a published post keeps the republish question', () => {
    const modal = readFileSync(
      join(__dirname, '../../components/new-launch/manage.modal.tsx'),
      'utf8'
    );
    expect(modal).not.toContain("'post_date_passed_post_now_warning'");
    expect(modal).toMatch(/\{waits \? \(\s*<OursPastDateQuestion posts=\{republishing\} \/>/);
    expect(modal).toContain("'post_already_published_republish_warning'");
  });
});
