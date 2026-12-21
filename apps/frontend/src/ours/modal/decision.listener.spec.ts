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
