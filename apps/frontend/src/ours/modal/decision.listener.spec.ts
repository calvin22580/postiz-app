// @vitest-environment jsdom
// OURS (2026-12-21): QA R02-001. Upstream's app layout unmounts and mounts
// again on a client-side round trip (connecting a channel with custom fields
// goes to /integrations/social/... and back). Each "Are you sure?" must still
// open once, and answering it must leave nothing behind.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import {
  areYouSure,
  DecisionEverywhere,
  ModalManager,
} from '@gitroom/frontend/components/layout/new-modal';

const h = createElement;
const layout = () => render(h(ModalManager, null, h(DecisionEverywhere), h('main')));
const prompts = () => screen.queryAllByText('Delete this channel?');

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

it('opens one confirmation after the layout has been mounted again', async () => {
  layout().unmount();
  layout().unmount();
  layout();

  let answer: Promise<boolean> | undefined;
  act(() => {
    answer = areYouSure({ title: 'Delete this channel?', approveLabel: 'Delete Channel', cancelLabel: 'No, cancel!' });
  });
  // The modal may render after its translations load, so wait for it.
  await waitFor(() => expect(prompts()).toHaveLength(1));

  act(() => fireEvent.click(screen.getByText('Delete Channel')));
  await expect(answer).resolves.toBe(true);
  expect(prompts()).toHaveLength(0);
  expect(screen.queryByText('No, cancel!')).toBeNull();
});

// OURS (2026-12-22): areYouSure (and deleteDialog) answered only through its
// buttons, so closing the question another way left its caller waiting for
// good: the dashboard's afterRequest on a 402 or 406, and the Calendar
// editor's save behind it (CodeRabbit, PR 224). Closing now answers No.
it.each(['X', 'Escape', 'a click outside'])('answers No when the question is closed with %s', async how => {
  layout();
  let answer: Promise<boolean> | undefined;
  act(() => {
    answer = areYouSure({ title: 'Delete this channel?', approveLabel: 'Delete Channel', cancelLabel: 'No, cancel!' });
  });
  await waitFor(() => expect(prompts()).toHaveLength(1));
  const dialog = screen.getByRole('dialog', { name: 'Delete this channel?' });
  act(() => {
    if (how === 'X') fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    else if (how === 'Escape') fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
    else fireEvent.click(dialog.closest('.bg-popup')!);
  });
  await expect(answer).resolves.toBe(false);
  await waitFor(() => expect(prompts()).toHaveLength(0));
});
