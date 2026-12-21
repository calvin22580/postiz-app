// @vitest-environment jsdom
// OURS (2026-12-21): a tag made with Add New Tag while editing a post stays on
// the post (QA R06-003). Upstream's tag picker (components/launches/
// tags.component.tsx) handed the editor the raw tag rows after Add New Tag,
// where ticking a tag hands it { label, value } pairs. The save looks tags up
// by label, so the post lost every tag, the new one and those already on it.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const modals = vi.hoisted(() => ({ openModal: vi.fn(), closeAll: vi.fn(), closeCurrent: vi.fn() }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => modals }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => async () => ({ json: async () => ({}) }) }));

import { TagsComponentInner } from '@gitroom/frontend/components/launches/tags.component';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const saved = { id: 't1', name: 'ورد 🌹', color: '#942828' };
const evening = { id: 't2', name: 'Evening', color: '#2a6f4e' };

// the Add New Tag dialog: the owner types a name and saves
const typeNewTag = (name: string) =>
  modals.openModal.mockImplementation(({ children }: any) => children(() => {}).props.resolve(name));

const picker = (list: boolean) => {
  const onChange = vi.fn();
  render(h(TagsComponentInner, {
    name: 'tags',
    label: 'Tags',
    // as the editor stores a post's tags
    initial: [{ label: saved.name, value: saved.name }],
    allTags: { tags: [saved] },
    // the tag list after the new tag was saved
    mutate: vi.fn(async () => ({ tags: [saved, evening] })),
    onChange,
    list,
  } as any));
  return onChange;
};

describe('Add New Tag while editing a post (R06-003)', () => {
  it.each([
    ['phone sheet', true],
    ['desktop menu', false],
  ])('hands the editor the new tag and the saved ones as { label, value } (%s)', async (_, list) => {
    typeNewTag('Evening');
    const onChange = picker(list);
    // the desktop opener shows the tag already on the post
    if (!list) fireEvent.click(screen.getByText(saved.name));
    await act(async () => { fireEvent.click(screen.getAllByText('Add New Tag').at(-1)!); });
    expect(onChange).toHaveBeenLastCalledWith({
      target: {
        name: 'tags',
        value: [
          { label: 'ورد 🌹', value: 'ورد 🌹' },
          { label: 'Evening', value: 'Evening' },
        ],
      },
    });
  });

  it('changes nothing when the dialog is closed without saving', async () => {
    typeNewTag('');
    const onChange = picker(true);
    await act(async () => { fireEvent.click(screen.getByText('Add New Tag')); });
    expect(onChange).not.toHaveBeenCalled();
  });
});
