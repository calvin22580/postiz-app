// OURS (2026-12-27): Day is never a blank screen.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const calendar = vi.hoisted(() => ({ integrations: [] as { id: string }[], loading: false, failed: false }));
const channels = vi.hoisted(() => ({ data: [] as { id: string }[], error: undefined as Error | undefined }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@gitroom/frontend/components/launches/calendar.context', () => ({ useCalendar: () => calendar }));
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration.list', () => ({ useIntegrationList: () => channels }));
vi.mock('@gitroom/frontend/components/launches/add.provider.component', () => ({ useAddProvider: () => vi.fn() }));

import { EmptyDay } from '@gitroom/frontend/ours/calendar/empty.day';

const html = () => renderToStaticMarkup(createElement(EmptyDay));

describe('EmptyDay', () => {
  beforeEach(() => {
    calendar.integrations = [];
    calendar.loading = false;
    calendar.failed = false;
    channels.error = undefined;
  });

  it('offers a new owner their first channel', () => {
    expect(html()).toContain('Connect your first channel');
    expect(html()).toMatch(/<button[^>]*>Add Channel<\/button>/);
  });

  it('only says the day is empty when there is a channel without posting times', () => {
    calendar.integrations = [{ id: 'a' }];
    expect(html()).toContain('No posts to show for this day');
    expect(html()).not.toContain('<button');
    // not before the day's posts have had the chance to load
    calendar.loading = true;
    expect(html()).toBe('');
  });

  // the notice above it says the channels and posts are safe
  it('says nothing when the channels or the posts couldn’t be loaded', () => {
    channels.error = new Error('502');
    expect(html()).toBe('');
    channels.error = undefined;
    calendar.integrations = [{ id: 'a' }];
    calendar.failed = true;
    expect(html()).toBe('');
  });
});
