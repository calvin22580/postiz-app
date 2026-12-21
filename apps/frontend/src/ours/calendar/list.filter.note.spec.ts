// OURS (2026-12-21): List → All says what it includes (QA round 7, R07-004).
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// a translator with a French text for the note's key, and every other key
// left on its English fallback, as the app's own translator does
const translations: Record<string, string> = {};
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (key: string, fallback: string) => translations[key] ?? fallback,
}));

import { LIST_ALL_NOTE, ListFilterNote } from '@gitroom/frontend/ours/calendar/list.filter.note';

const html = (state: string) => renderToStaticMarkup(createElement(ListFilterNote, { state }));

describe('ListFilterNote', () => {
  it('explains All, and where posts that have gone out are', () => {
    expect(html('all')).toContain('All shows every post dated from now on, plus drafts and failed posts from any date.');
    expect(html('all')).toContain('To see posts that have already gone out, choose Published.');
  });

  it("doesn't say All leaves published posts out, since one moved to a later date is listed there", () => {
    expect(LIST_ALL_NOTE).not.toMatch(/still to go out/);
    expect(LIST_ALL_NOTE).not.toMatch(/are under Published/);
  });

  it('is translated like the other Calendar messages', () => {
    translations.ours_list_all_note = 'Tous montre chaque publication datée à partir de maintenant.';
    try {
      expect(html('all')).toContain('Tous montre chaque publication datée à partir de maintenant.');
      expect(html('all')).not.toContain(LIST_ALL_NOTE);
    } finally {
      delete translations.ours_list_all_note;
    }
  });

  it('says nothing under the other filters', () => {
    for (const state of ['scheduled', 'draft', 'published']) expect(html(state)).toBe('');
  });
});
