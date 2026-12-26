// @vitest-environment jsdom
// OURS (2026-12-26): the TikTok panel greys out the post buttons while the
// disclosure is unfinished, the video is too long or TikTok refuses posts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, FC } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { FormProvider, useForm, UseFormReturn } from 'react-hook-form';

const tiktok = vi.hoisted(() => ({
  creator: undefined as any,
  duration: undefined as number | undefined,
  Settings: undefined as any,
}));

vi.mock('@gitroom/frontend/components/new-launch/providers/high.order.provider', () => ({
  PostComment: { COMMENT: 0 },
  withProvider: ({ SettingsComponent }: any) => {
    tiktok.Settings = SettingsComponent;
    return SettingsComponent;
  },
}));
vi.mock('@gitroom/frontend/components/new-launch/providers/tiktok/tiktok.preview', () => ({
  TiktokPreview: () => null,
}));
vi.mock('@gitroom/frontend/components/launches/helpers/use.values', async () => {
  const { useFormContext } = await import('react-hook-form');
  return { useSettings: () => useFormContext() };
});
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration', () => ({
  useIntegration: () => ({ integration: { id: 'tiktok-1' }, value: [{ image: [{ path: 'clip.mp4' }] }] }),
}));
vi.mock('@gitroom/frontend/ours/tiktok/tiktok.hooks', () => ({
  useTiktokCreatorInfo: () => ({ data: tiktok.creator, isLoading: false }),
  useVideoDuration: () => tiktok.duration,
}));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, text: string) => text,
}));

import './tiktok.provider';
import { usePostingBlock } from '@gitroom/frontend/ours/editor/posting.block';
import {
  TIKTOK_CANNOT_POST_NOW,
  TIKTOK_PROMOTES_REQUIRED,
  TIKTOK_VIDEO_TOO_LONG,
} from '@gitroom/nestjs-libraries/ours/tiktok/tiktok.settings.dto';

const creator = {
  ok: true,
  nickname: 'Test',
  username: 'test',
  avatar: '',
  privacyLevelOptions: ['SELF_ONLY', 'PUBLIC_TO_EVERYONE'],
  commentDisabled: false,
  duetDisabled: false,
  stitchDisabled: false,
  maxVideoPostDurationSec: 60,
  audited: false,
};

let form: UseFormReturn<any>;
const Editor: FC = () => {
  form = useForm();
  return createElement(
    FormProvider,
    form as any,
    createElement('output', { 'data-testid': 'block' }, usePostingBlock(() => true) ?? 'free'),
    createElement(tiktok.Settings)
  );
};
const shown = () => screen.getByTestId('block').textContent;
const set = (name: string, value: unknown) => act(async () => form.setValue(name, value));

afterEach(() => {
  cleanup();
  tiktok.duration = undefined;
});

describe('TikTok panel and the post buttons', () => {
  it('blocks while the disclosure is on with nothing chosen', async () => {
    tiktok.creator = creator;
    render(createElement(Editor));
    expect(shown()).toBe('free');
    await set('disclose', true);
    expect(shown()).toBe(TIKTOK_PROMOTES_REQUIRED);
    await set('brand_organic_toggle', true);
    expect(shown()).toBe('free');
    await set('brand_organic_toggle', false);
    expect(shown()).toBe(TIKTOK_PROMOTES_REQUIRED);
    await set('disclose', false);
    expect(shown()).toBe('free');
  });

  it('blocks a video longer than the account can post', () => {
    tiktok.creator = creator;
    tiktok.duration = 61;
    render(createElement(Editor));
    expect(shown()).toBe(TIKTOK_VIDEO_TOO_LONG);
  });

  it('blocks while TikTok says the account can’t post', () => {
    tiktok.creator = { ok: false, reason: 'cannot_post' };
    render(createElement(Editor));
    expect(shown()).toBe(TIKTOK_CANNOT_POST_NOW);
  });
});
