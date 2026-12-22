// @vitest-environment jsdom
// OURS (2026-12-23): a failed post's editor says why it failed, in the calendar
// card's words, and never shows the raw failure stored with the post.
import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ExistingDataContextProvider } from '@gitroom/frontend/components/launches/helpers/use.existing.data';
import { FailedPostNotice, withFailedReason } from './failed.post.notice';

const raw = '{"failure":{"cause":{"stack":"at internal.ts"}}}';
const editor = (state: string, card: { error?: string | null }) =>
  render(
    h(ExistingDataContextProvider, {
      value: withFailedReason({ integration: 'i', posts: [{ state, error: raw }] }, card),
      children: h(FailedPostNotice),
    })
  );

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

  it('says nothing for a post that has not failed, or a new one', () => {
    editor('QUEUE', { error: null });
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
    render(h(FailedPostNotice));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
