// @vitest-environment jsdom
// OURS (2026-12-23): a failed post's editor says why it failed, in the calendar
// card's words, and never shows the raw failure stored with the post.
import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExistingDataContextProvider } from '@gitroom/frontend/components/launches/helpers/use.existing.data';
import { FailedPostNotice, withFailedReason } from './failed.post.notice';

const channels = vi.hoisted(() => ({ value: undefined as { id: string; name: string; identifier: string }[] | undefined }));
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration.list', () => ({
  useIntegrationList: () => ({ data: channels.value }),
}));

const raw = '{"failure":{"cause":{"stack":"at internal.ts"}}}';
const platforms: Record<string, string> = { page: 'facebook', insta: 'instagram', company: 'linkedin-page' };
const group = (integration: string, state: string) => ({ integration, posts: [{ state, error: raw }] });
const editor = (state: string, card: { error?: string | null }, siblings: ReturnType<typeof group>[] = []) =>
  render(
    h(ExistingDataContextProvider, {
      value: withFailedReason({ ...group('page', state), siblings }, card),
      children: h(FailedPostNotice),
    })
  );
const lines = () => Array.from(screen.getByRole('status').children, (line) => line.textContent);

beforeEach(() => {
  channels.value = Object.entries(platforms).map(([id, identifier]) => ({ id, identifier, name: 'Ferry Lane Bakery' }));
});
afterEach(cleanup);

describe('the editor of a failed post', () => {
  it("says why it failed, in the calendar card's words", () => {
    editor('ERROR', { error: 'Your Page needs to be reconnected' });
    expect(screen.getByRole('status').textContent).toBe('Failed: Your Page needs to be reconnected.');
  });

  it('never shows the raw failure when the card has no reason', () => {
    editor('ERROR', { error: null });
    expect(screen.getByRole('status').textContent).toBe(
      'Failed: An error occurred while publishing this post.'
    );
  });

  it('names each channel it failed on when it went to more than one, and still shows no raw failure', () => {
    const reason = { error: 'Your Page needs to be reconnected' };
    const siblings = [group('insta', 'PUBLISHED'), group('company', 'ERROR')];
    editor('ERROR', reason, siblings);
    expect(lines()).toEqual([
      'Facebook (Ferry Lane Bakery). Failed: Your Page needs to be reconnected.',
      'Linkedin (Ferry Lane Bakery). Failed: An error occurred while publishing this post.',
    ]);
    cleanup();
    // opened from the channel it did go out on
    editor('PUBLISHED', { error: null }, siblings);
    expect(lines()).toEqual(['Linkedin (Ferry Lane Bakery). Failed: An error occurred while publishing this post.']);
  });

  it('leaves out another channel it cannot name, which would read as this one', () => {
    channels.value = undefined;
    const siblings = [group('company', 'ERROR')];
    editor('PUBLISHED', { error: null }, siblings);
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
    editor('ERROR', { error: 'Your Page needs to be reconnected' }, siblings);
    expect(lines()).toEqual(['Failed: Your Page needs to be reconnected.']);
  });

  it('says nothing for a post that has not failed, or a new one', () => {
    editor('QUEUE', { error: null }, [group('insta', 'QUEUE')]);
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
    render(h(FailedPostNotice));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
