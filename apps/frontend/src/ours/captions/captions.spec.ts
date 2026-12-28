// OURS: an approved post's card follows its calendar post (QA pass
// 10/12/2026: a post moved and sent in the calendar still said it would go
// out on its planned day).
import { describe, expect, it } from 'vitest';
import { approvedState } from '@gitroom/frontend/ours/captions/captions.hooks';

const planned = '2026-12-14T08:30:00.000Z';
const at = '2026-12-10T14:44:00.000Z';
const calendar = (over: Record<string, unknown> = {}) => ({
  publishDate: at,
  state: 'QUEUE' as const,
  deleted: false,
  sandbox: true,
  ...over,
});

describe('approvedState', () => {
  it('never says scheduled while there is no calendar post', () => {
    expect(approvedState({ scheduledFor: planned, calendar: null, postId: null }).state).toBe('approved');
    expect(approvedState({ scheduledFor: planned, calendar: null, postId: 'post-1' }).state).toBe('scheduled');
  });

  it('falls back to the planned time when the calendar post is unknown', () => {
    expect(approvedState({ scheduledFor: planned, calendar: null })).toEqual({ state: 'scheduled', at: planned });
  });

  it('takes the time and state from the calendar', () => {
    expect(approvedState({ scheduledFor: planned, calendar: calendar() })).toEqual({ state: 'scheduled', at });
    expect(approvedState({ scheduledFor: planned, calendar: calendar({ state: 'PUBLISHED' }) }).state).toBe('sent');
    expect(approvedState({ scheduledFor: planned, calendar: calendar({ state: 'ERROR' }) }).state).toBe('failed');
    expect(approvedState({ scheduledFor: planned, calendar: calendar({ state: 'DRAFT' }) }).state).toBe('draft');
  });

  it('says a deleted post is deleted, whatever its state was', () => {
    expect(
      approvedState({ scheduledFor: planned, calendar: calendar({ state: 'PUBLISHED', deleted: true }) }).state
    ).toBe('deleted');
  });
});

// QA R12-004: an approved post edited in the calendar
describe('approvedState after an edit in the calendar', () => {
  it('says it was edited while it is still going out, and what became of it otherwise', () => {
    expect(approvedState({ scheduledFor: planned, calendar: calendar({ edited: true }) })).toEqual({ state: 'edited', at });
    expect(approvedState({ scheduledFor: planned, calendar: calendar({ edited: true, state: 'PUBLISHED' }) }).state).toBe('sent');
    expect(approvedState({ scheduledFor: planned, calendar: calendar({ edited: true, deleted: true }) }).state).toBe('deleted');
    expect(approvedState({ scheduledFor: planned, calendar: calendar({ edited: false }) }).state).toBe('scheduled');
  });
});
