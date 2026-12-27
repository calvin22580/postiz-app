'use client';
// OURS (2026-12-27): the Photos screen, on every plan. The owner's own photos,
// with everything they can do to one ("Your photos", photos.panel.tsx). A
// finished photo or advert opens in the ordinary post editor as a picture from
// the media library; only the owner schedules the post.
import { FC, useState } from 'react';
import Link from 'next/link';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { AddEditModal } from '@gitroom/frontend/components/new-launch/add.edit.modal';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import type { Integrations } from '@gitroom/frontend/components/launches/calendar.context';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { BrandKitPanel } from '@gitroom/frontend/ours/graphics/brand.kit.panel';
import { Notice, Shell } from '@gitroom/frontend/ours/plans/plan.ui';
import { usePlanFeatures } from '@gitroom/frontend/ours/plans/plans.hooks';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { aboutPhotos, PhotosPanel, PhotoInPost } from '@gitroom/frontend/ours/photos/photos.panel';
import { Photo, usePhotos } from '@gitroom/frontend/ours/photos/photos.hooks';

const NOT_OPENED = { message: 'We couldn’t open the post editor. Please try again.', reload: false };

const NO_CHANNEL = { message: 'Add a channel first, then use your photo in a post.', reload: false };

// as the editor's own channel picker (picks.socials.component.tsx)
const canPost = (channel: Integrations) => !channel.inBetweenSteps && !channel.disabled && !channel.refreshNeeded;

const usePhotoInPost = (onSaved: () => void): PhotoInPost => {
  const fetch = useFetch();
  const modal = useModals();
  const { data: integrations, isLoading, mutate } = useIntegrationList();
  const [busy, setBusy] = useState(false);

  // the next free time, then the picture: nothing is saved for an editor that
  // can't open
  const prepare = async (photo: Photo) => {
    // a list that couldn't be read looks like an empty one, so it's read again
    const channels: Integrations[] | undefined = integrations?.length ? integrations : await mutate();
    if (!channels) return { refused: NOT_OPENED };
    if (!channels.some(canPost)) return { refused: NO_CHANNEL };
    const slot = await fetch('/posts/find-slot').then((res) => (res.ok ? res.json() : null));
    if (!slot?.date) return { refused: NOT_OPENED };
    const res = await fetch(`/ours/photos/${photo.id}/copy`, {
      method: 'POST',
      body: JSON.stringify({ version: photo.version }),
    });
    if (!res.ok) {
      // changed or deleted meanwhile, say: show the photos as they are now
      return { refused: { message: (await readError(res)) || NOT_OPENED.message, reload: true } };
    }
    return { channels, date: slot.date as string, image: (await res.json()) as { id: string; path: string } };
  };

  const open: PhotoInPost['open'] = async (photo) => {
    const opener = document.activeElement as HTMLElement | null;
    setBusy(true);
    const ready = await prepare(photo).catch(() => ({ refused: NOT_OPENED }));
    setBusy(false);
    if ('refused' in ready) return ready.refused;
    const usable = ready.channels.filter(canPost);
    let saved = false;
    modal.openModal({
      id: 'add-edit-modal',
      closeOnClickOutside: false,
      removeLayout: true,
      closeOnEscape: false,
      withCloseButton: false,
      askClose: true,
      fullScreen: true,
      classNames: { modal: 'w-[100%] max-w-[1400px] text-textColor' },
      children: (
        <AddEditModal
          allIntegrations={ready.channels.map((p) => ({ ...p }))}
          integrations={ready.channels}
          // with one channel there's nothing to choose
          selectedChannels={usable.length === 1 ? [usable[0].id] : []}
          onlyValues={[{ content: '', image: [ready.image] }]}
          reopenModal={() => open(photo)}
          // The editor also calls this when it can't tell whether a save went
          // through. Only a confirmed save closes the editor in the same step.
          mutate={() => {
            saved = true;
            setTimeout(() => { saved = false; });
          }}
          onClose={() => {
            modal.closeAll();
            if (saved) onSaved();
            else opener?.focus();
          }}
          date={fromUtc(ready.date)}
        />
      ),
      size: '80%',
      title: '',
    });
    return null;
  };

  const channels = isLoading || integrations?.some(canPost) ? 'ready' : integrations?.length ? 'unusable' : 'none';
  return { open, busy, channels };
};

export const PhotosPage: FC = () => {
  const { data, error, mutate } = usePhotos();
  const { data: features } = usePlanFeatures(useUser()?.orgId);
  const [saved, setSaved] = useState(false);
  const { open, ...rest } = usePhotoInPost(() => setSaved(true));
  const use: PhotoInPost = {
    ...rest,
    open: (photo) => {
      setSaved(false);
      return open(photo);
    },
  };

  return (
    <Shell>
      <div className="flex flex-col gap-[6px]">
        <h1 className="k-display text-[28px] leading-[1.15]" data-testid="photos-heading">
          Photos
        </h1>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">
          {data?.on ? aboutPhotos(data) : 'Use your own photos in your posts.'}
        </p>
      </div>
      {saved && (
        <Notice testId="photos-post-saved">
          <span role="status">Your post is saved in your calendar.</span>{' '}
          <Link href="/launches" className="underline">
            Open your calendar
          </Link>
        </Notice>
      )}
      {!data && !error && <div className="h-[220px] rounded-[18px] bg-newBgLineColor animate-pulse" aria-busy="true" />}
      {/* once the photos are on screen, the panel says so itself */}
      {!data && error && !(error instanceof BusinessSwitchedError) && (
        <Notice testId="photos-first-error">
          We couldn’t load your photos.{' '}
          <button type="button" className="underline" onClick={() => mutate()}>
            Try again
          </button>
        </Notice>
      )}
      {data && !data.on && (
        <Notice testId="photos-off">
          This isn’t switched on yet. You can still add pictures to your posts from{' '}
          <Link href="/media" className="underline">
            your media library
          </Link>
          .
        </Notice>
      )}
      <PhotosPanel use={use} weeklyPosts={features?.weeklyPosts !== false} />
      {/* never another business's, after a switch in another tab */}
      {data?.on && !(error instanceof BusinessSwitchedError) && (data.words || data.allowance.limit > 0) && (
        <BrandKitPanel
          onSaved={() => mutate()}
          about={`Your colour and logo, for your photos${data.adverts ? ' and adverts' : ''}.`}
        />
      )}
    </Shell>
  );
};
