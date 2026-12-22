// @vitest-environment jsdom
// OURS (2026-12-22): the first Connect Your Channels step (what an invited
// teammate sees on arrival) lists the connected channels with the Calendar's
// labels and Sandbox mark (QA R11-004). It showed "Fog Blue", "Fog Blue",
// "Fog Blue (2)" with no test-only mark, where Calendar showed "Fog Blue",
// "Fog Blue (3)", "Fog Blue (2)", each marked Test only.
import { createElement as h } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeAll: vi.fn(), closeCurrent: vi.fn() }),
  useDecisionModal: () => ({ open: async () => true }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
vi.mock('copy-to-clipboard', () => ({ default: vi.fn() }));
vi.mock('@gitroom/frontend/components/launches/search.posts.modal', () => ({ SearchPostsModal: () => null }));
vi.mock('@copilotkit/react-textarea', () => ({ CopilotTextarea: () => null }));

const channels = vi.hoisted(() => [
  { id: 'i1', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox', picture: '', disabled: false, type: 'social' },
  { id: 'i3', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox', picture: '', disabled: false, type: 'social' },
  { id: 'i2', name: 'Fog Blue (2)', identifier: 'sandbox', display: 'sandbox', picture: '', disabled: false, type: 'social' },
  { id: 'i4', name: 'Corner Shop', identifier: 'bluesky', display: 'cornershop', picture: '', disabled: false, type: 'social' },
]);
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string) => ({
    status: 200,
    json: async () => (path === '/integrations/list' ? { integrations: channels } : {}),
  }),
}));

import { OnboardingModal } from '@gitroom/frontend/components/onboarding/onboarding.modal';
import { channelLabel } from '@gitroom/frontend/ours/channels/channel.label';

afterEach(cleanup);

describe('Connected Channels on the first onboarding step (R11-004)', () => {
  it("names same-name channels apart, as Calendar does, and marks Sandbox ones Test only", async () => {
    render(h(OnboardingModal, { onClose: vi.fn() }));
    const heading = await screen.findByText(/Connected Channels/);
    const section = heading.parentElement!;
    await within(section).findByText('Fog Blue (3)');
    for (const channel of channels) {
      expect(within(section).getByText(channelLabel(channels, channel))).toBeTruthy();
    }
    expect(within(section).queryAllByText('Fog Blue')).toHaveLength(1);
    // the three Sandbox channels carry the mark, the Bluesky one doesn't
    expect(within(section).getAllByTestId('sandbox-channel-marker')).toHaveLength(3);
    expect(within(section).getAllByTestId('sandbox-channel-marker')[0].textContent).toContain('Test only');
  });
});
