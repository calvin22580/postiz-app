// @vitest-environment jsdom
// OURS (2026-12-27): the saved words button in the editor.
import { createElement } from 'react';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { insertWords, SavedWordsPicker, SignatureBox } from '@gitroom/frontend/ours/ideas/saved.words.picker';

const state = vi.hoisted(() => ({ ideas: undefined as boolean | undefined, words: [] as object[] }));
vi.mock('@gitroom/frontend/components/signature', () => ({
  SignatureBox: () => createElement('div', { 'data-testid': 'upstream' }),
}));
vi.mock('@gitroom/frontend/components/settings/signatures.component', () => ({ SignaturesComponent: () => null }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => ({ openModal: vi.fn() }) }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'test' }) }));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({
  usePlanFeatures: () => ({ data: state.ideas === undefined ? undefined : { ideas: state.ideas } }),
}));
vi.mock('@gitroom/frontend/ours/first-week/first.week.prompt', () => ({ focusRing: '' }));
vi.mock('@gitroom/frontend/ours/ideas/ideas.hooks', () => ({
  useSavedWords: () => ({ data: { on: true, words: state.words }, mutate: vi.fn() }),
  useSignatures: () => ({ data: [{ id: 's', content: 'The team' }] }),
  useIdeasAction: () => vi.fn(),
  newId: () => 'id',
}));

const editors: Editor[] = [];
const editorWith = (content: string) => {
  const editor = new Editor({ element: document.createElement('div'), extensions: [Document, Paragraph, Text], content });
  editors.push(editor);
  return editor;
};
afterEach(() => {
  cleanup();
  editors.splice(0).forEach((editor) => editor.destroy());
});

describe('adding the words to the post', () => {
  it.each([
    ['fills an empty post', '', '<p>One</p><p></p><p>Two</p>'],
    ['goes after a blank line', '<p>Post</p>', '<p>Post</p><p></p><p>One</p><p></p><p>Two</p>'],
    ['uses a blank line already there', '<p>Post</p><p></p>', '<p>Post</p><p></p><p>One</p><p></p><p>Two</p>'],
  ])('%s', (_name, post, after) => {
    const editor = editorWith(post);
    insertWords(editor, 'One\n\nTwo');
    expect(editor.getHTML()).toBe(after);
  });

  it('keeps anything that looks like code as the words typed', () => {
    const editor = editorWith('<p>Post</p>');
    insertWords(editor, '<b>Free</b> & <img src=x onerror=alert(1)>');
    expect(editor.getText({ blockSeparator: '\n' })).toBe('Post\n\n<b>Free</b> & <img src=x onerror=alert(1)>');
  });

  it('tells the post that it changed', () => {
    const editor = editorWith('');
    const changed = vi.fn();
    editor.on('update', changed);
    insertWords(editor, 'One');
    expect(changed).toHaveBeenCalled();
  });

  it('does nothing before the editor is ready', () => expect(() => insertWords(undefined, 'One')).not.toThrow());
});

describe('the button', () => {
  it.each([undefined, false])('is upstream’s own while ideas are off (%s)', (ideas) => {
    state.ideas = ideas;
    render(createElement(SignatureBox, { editor: null }));
    expect(screen.getByTestId('upstream')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is ours while they are on', () => {
    state.ideas = true;
    render(createElement(SignatureBox, { editor: null }));
    expect(screen.getByRole('button', { name: 'Saved words' })).toBeTruthy();
    expect(screen.queryByTestId('upstream')).toBeNull();
  });
});

it('puts captions, hashtags and signatures into the post with one click, then closes', () => {
  state.words = [
    { id: '1', kind: 'CAPTION', name: 'Booking', text: 'Call us.' },
    { id: '2', kind: 'HASHTAGS', name: '', text: '#roofing #Ely' },
  ];
  for (const [name, text] of [[/Booking/, 'Call us.'], [/#roofing/, '#roofing #Ely'], [/The team/, 'The team']] as const) {
    const editor = editorWith('');
    const close = vi.fn();
    render(createElement(SavedWordsPicker, { editor, close }));
    fireEvent.click(screen.getByRole('button', { name }));
    expect(editor.getText()).toBe(text);
    expect(close).toHaveBeenCalledOnce();
    cleanup();
  }
});
