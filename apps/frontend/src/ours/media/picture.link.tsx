'use client';
// OURS (2026-12-27): "From a link" in the media library, beside upstream's
// Upload and Import: the owner pastes a picture's web link and it's added to
// their library. Shown only while the server has OURS_PICTURE_LINKS=true.
import { FC, FormEvent, useId, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { ThirdPartyMediaLibrary } from '@gitroom/frontend/components/third-parties/third-party.media-library';
import { Notice } from '@gitroom/frontend/ours/plans/plan.ui';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { useToaster } from '@gitroom/react/toaster/toaster';

export const usePictureLinkStatus = () => {
  const fetch = useFetch();
  return useSWR<{ on: boolean }>(
    'ours-picture-link-status',
    async () => {
      const res = await fetch('/ours/picture-link/status');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
};

export const PictureLinkForm: FC<{ onAdded: () => void; close: () => void }> = ({ onAdded, close }) => {
  const fetch = useFetch();
  const toaster = useToaster();
  const orgId = useUser()?.orgId;
  const id = useId();
  const [url, setUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (adding || !url.trim()) return;
    setAdding(true);
    setError(null);
    try {
      const res = await fetch('/ours/picture-link', {
        method: 'POST',
        body: JSON.stringify({ organizationId: orgId, url: url.trim() }),
      });
      if (!res.ok) {
        setError((await readError(res)) || 'We couldn’t add that picture. Please try again.');
        return;
      }
      toaster.show('Picture added to your library', 'success');
      onAdded();
      close();
    } catch {
      setError('We couldn’t reach the server. Check your connection, then look in your library before you try again.');
    } finally {
      setAdding(false);
    }
  };

  return (
    <form onSubmit={add} className="flex w-[520px] max-w-full flex-col gap-[16px] text-textColor">
      <div className="flex flex-col gap-[6px]">
        <label htmlFor={id} className="text-[15px] font-[600]">Link to the picture</label>
        <input
          id={id} type="text" inputMode="url" autoCapitalize="none" autoComplete="off" autoFocus value={url} maxLength={4000}
          placeholder="www.yourbusiness.co.uk/van.jpg" aria-describedby={`${id}-hint`} data-testid="picture-link-url"
          className="h-[44px] w-full min-w-0 rounded-[10px] border border-newBorder bg-newBgColorInner px-[12px] text-[16px] outline-none focus:border-btnPrimary"
          onChange={(e) => setUrl(e.target.value)}
        />
        <span id={`${id}-hint`} className="text-[13px] leading-[1.5] text-textItemBlur">
          On a website, right-click the picture (or press and hold on a phone) and copy its address. Only add pictures you own or have permission to use.
        </span>
      </div>
      {error && <Notice tone="attention" testId="picture-link-error">{error}</Notice>}
      <button
        type="submit" disabled={adding || !url.trim()} data-testid="picture-link-add"
        className="min-h-[44px] rounded-[10px] bg-btnPrimary px-[20px] text-[14px] font-[600] text-white focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2 disabled:opacity-60"
      >
        {adding ? 'Adding…' : 'Add picture'}
      </button>
    </form>
  );
};

// Takes the place of upstream's Import button in the media library, which it
// still shows when a media service is connected.
export const OursMediaImports: FC<{ onImported: () => void }> = ({ onImported }) => {
  const { data } = usePictureLinkStatus();
  const modals = useModals();
  return (
    <>
      <ThirdPartyMediaLibrary onImported={onImported} />
      {data?.on && (
        <button
          type="button"
          data-testid="picture-link-open"
          onClick={() =>
            modals.openModal({
              title: 'Add a picture from a link',
              children: (close) => <PictureLinkForm onAdded={onImported} close={close} />,
            })
          }
          className="flex h-[44px] cursor-pointer items-center justify-center rounded-[8px] bg-btnSimple px-[18px] changeColor"
        >
          From a link
        </button>
      )}
    </>
  );
};
