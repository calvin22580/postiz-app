// @vitest-environment jsdom
// OURS: the post editor is fetched when it is opened, and again after a failure.
import { afterEach, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const connection = vi.hoisted(() => ({ works: false }));
vi.mock('../../components/new-launch/add.edit.modal', () => ({ AddEditModal: () => h('p', null, 'the editor') }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => ({ closeAll: vi.fn() }) }));
vi.mock('@gitroom/frontend/components/layout/loading', () => ({ LoadingComponent: () => h('p', null, 'loading') }));
vi.mock('@gitroom/frontend/ours/speed/load.later', () => ({
  DidNotLoad: () => h('p', null, 'did not load'),
  whenQuiet: vi.fn(),
  part: (load: () => Promise<any>, name: string, failed: unknown) =>
    connection.works ? load().then((all) => all[name]) : Promise.resolve(failed),
}));

import { AddEditModal } from '@gitroom/frontend/ours/speed/add.edit.modal';

afterEach(cleanup);
const open = () => render(h(AddEditModal, {} as any));

it('tries again each time it is opened, until the editor arrives', async () => {
  open();
  await waitFor(() => screen.getByText('did not load'));
  cleanup();

  connection.works = true;
  open();
  await waitFor(() => screen.getByText('the editor'));
  cleanup();

  open(); // there at once from now on
  expect(screen.getByText('the editor')).toBeTruthy();
});
