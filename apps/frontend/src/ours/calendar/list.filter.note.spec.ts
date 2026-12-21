// OURS (2026-12-21): List → All says what it includes (QA round 7, R07-004).
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ListFilterNote } from '@gitroom/frontend/ours/calendar/list.filter.note';

const html = (state: string) => renderToStaticMarkup(createElement(ListFilterNote, { state }));

describe('ListFilterNote', () => {
  it('explains All, and where posts that have gone out are', () => {
    expect(html('all')).toContain('plus drafts and failed posts from any date');
    expect(html('all')).toContain('Posts that have gone out are under Published.');
  });

  it('says nothing under the other filters', () => {
    for (const state of ['scheduled', 'draft', 'published']) expect(html(state)).toBe('');
  });
});
