// @vitest-environment jsdom
// OURS (2026-12-27): upstream's own editor (manage.modal.tsx), with its parts
// that have nothing to do with the post buttons left out.
import { createElement, forwardRef, useImperativeHandle } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';

const run = vi.hoisted(() => vi.fn());
const request = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const blank = vi.hoisted(() => (...names: string[]) => () => Object.fromEntries(names.map((name) => [name, () => null])));

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: toast }) }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@gitroom/frontend/ours/calendar/use.calendar.save', () => ({
  useCalendarSave: () => ({ run, pending: () => true, capture: () => undefined, save: async () => false, saving: false }),
}));
vi.mock('@gitroom/frontend/ours/channels/composer.channel.label', () => ({ useComposerChannelLabel: () => (p: any) => p.name }));
vi.mock('@gitroom/frontend/ours/calendar/failed.post.notice', blank('FailedPostNotice'));
vi.mock('@gitroom/frontend/ours/ai/ai.helper', blank('OursIfAiHelper'));
vi.mock('@copilotkit/react-ui', blank('CopilotPopup'));
vi.mock('@gitroom/frontend/components/settings/shortlink-preference.component', () => ({
  useShortlinkPreference: () => ({ data: { shortlink: 'NO' } }),
}));
vi.mock('@gitroom/frontend/components/new-launch/picks.socials.component', blank('PicksSocialsComponent'));
vi.mock('@gitroom/frontend/components/new-launch/editor', blank('EditorWrapper'));
vi.mock('@gitroom/frontend/components/new-launch/select.current', blank('SelectCurrent'));
vi.mock('@gitroom/frontend/components/new-launch/providers/high.order.provider', () => ({ getProviderSettingsMeta: () => undefined }));
vi.mock('@gitroom/frontend/components/new-launch/media.settings.section', () => ({
  MediaSettingsSection: () => null, useMediaSettingsValues: () => [],
}));
vi.mock('@gitroom/frontend/components/new-launch/dummy.code.component', blank('DummyCodeComponent'));
vi.mock('@gitroom/frontend/components/launches/helpers/date.picker', blank('DatePicker', 'DatePickerPanel'));
vi.mock('@gitroom/frontend/components/launches/repeat.component', blank('RepeatComponent'));
vi.mock('@gitroom/frontend/components/launches/tags.component', blank('Check', 'TagsComponent'));
vi.mock('@gitroom/frontend/components/launches/select.customer', blank('SelectCustomer'));
vi.mock('@gitroom/frontend/components/launches/creation.method.badge', blank('CreationMethodBadge'));
vi.mock('@gitroom/frontend/components/new-launch/providers/show.all.providers', () => ({
  Providers: [],
  ShowAllProviders: forwardRef((_props, ref) => {
    useImperativeHandle(ref, () => ({ getAllValues: async () => channels.map(({ id }) => ({ id, settings: {}, values: [] })) }));
    return null;
  }),
}));

import { ManageModal } from '@gitroom/frontend/components/new-launch/manage.modal';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';

const channels = [
  { id: 'page', name: 'Shop', identifier: 'facebook' },
  { id: 'photos', name: 'Shop photos', identifier: 'instagram' },
] as any[];
const store = () => useLaunchStore.getState();
const words = [{ id: '1', delay: 0, content: '<p>Open late on Thursday</p>', media: [] as any[] }];

const button = (name: string) => screen.getAllByText(name).map((el) => el.closest('button')!)
  .find((el) => !el.closest('.mobile\\:flex.sticky'))!;
const arrow = () => document.querySelector('.arrow-change')!;
const postNow = () => button('Post Now');

beforeEach(() => {
  useLaunchStore.setState({
    date: newDayjs().add(1, 'day'), integrations: channels, global: words, current: 'global', internal: [],
    // as high.order.provider.tsx does it
    selectedIntegrations: channels.map((integration) => ({
      integration, settings: {},
      ref: { current: Object.fromEntries(['fix', 'preview'].map((name) => [name, () => store().setCurrent(integration.id)])) } as any,
    })),
  });
  render(createElement(ManageModal, { date: newDayjs(), integrations: channels, reopenModal: () => undefined, mutate: () => undefined }));
});
afterEach(() => {
  cleanup();
  store().reset();
  vi.clearAllMocks();
});

describe('the second half of a double-click', () => {
  it.each(['Schedule', 'Save as Draft'])('does not press %s, and a click of its own still does', (name) => {
    // the first click was on the media library, over the button
    fireEvent.click(button(name), { detail: 2 });
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(button(name), { detail: 1 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not press Post Now', () => {
    fireEvent.click(arrow(), { detail: 1 });
    fireEvent.click(postNow(), { detail: 2 });
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(postNow(), { detail: 1 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('leaves the keyboard alone: a key press counts no clicks', () => {
    fireEvent.click(button('Schedule'), { detail: 0 });
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('the Post Now menu', () => {
  // group-hover:flex is what brought it up under the mouse
  it('opens from its arrow, not from the mouse passing over Schedule', () => {
    // Tab can still reach it (ours/a11y)
    expect(postNow().classList).toContain('pointer-events-none');
    expect(postNow().className).not.toContain('group-hover');
    fireEvent.click(arrow(), { detail: 1 });
    expect(postNow().classList).not.toContain('pointer-events-none');
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(arrow(), { detail: 1 });
    expect(postNow().classList).toContain('pointer-events-none');
  });

  it('stays open when its arrow is double-clicked', () => {
    fireEvent.click(arrow(), { detail: 1 });
    fireEvent.click(arrow(), { detail: 2 });
    expect(postNow().classList).not.toContain('pointer-events-none');
    expect(run).not.toHaveBeenCalled();
  });
});

describe('a post a channel refuses', () => {
  const answers = (answer: object) => {
    run.mockImplementation((save: () => Promise<void>) => save());
    request.mockResolvedValue(Response.json([{ id: 'photos', name: 'Shop photos', identifier: 'instagram', valid: true, errors: true, ...answer }]));
  };
  const schedule = async () => {
    await act(async () => fireEvent.click(button('Schedule'), { detail: 1 }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
  };
  const photo = 'Add a photo or video first';

  it('opens the shared post, so one photo serves every channel', async () => {
    answers({ errors: photo });
    act(() => store().setCurrent('photos'));
    await schedule();
    expect(toast.mock.calls[0][0]).toContain(photo);
    expect(store().current).toBe('global');
    expect(store().internal).toEqual([]);
  });

  it.each([{ emptyContent: true }, { tooLong: true }])('also for %o', async (answer) => {
    answers(answer);
    await schedule();
    expect(store().current).toBe('global');
  });

  it('opens the channel’s own tab when it has words of its own', async () => {
    answers({ errors: photo });
    act(() => store().addRemoveInternal('photos'));
    await schedule();
    expect(store().current).toBe('photos');
  });

  it('opens the channel’s own tab for its settings, which are not shared', async () => {
    answers({ valid: false });
    await schedule();
    expect(store().current).toBe('photos');
  });

  it('goes back to writing on a phone that was showing the preview', async () => {
    answers({ errors: photo });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByRole('button', { name: 'Preview' }).getAttribute('aria-pressed')).toBe('true');
    await schedule();
    expect(screen.getByRole('button', { name: 'Preview' }).getAttribute('aria-pressed')).toBe('false');
  });
});
