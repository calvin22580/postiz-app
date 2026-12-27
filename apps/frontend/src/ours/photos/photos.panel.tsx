'use client';
// OURS: "Your photos" on the weekly posts and Photos screens (photo
// touch-ups). The owner adds their own photos, can ask for one touch-up at a
// time (from a list, or in their own words), sees it next to the original and
// chooses which version their posts get, with words and a logo on it if they
// like. A photo can also be turned into an advert, which joins the photos. On
// the weekly posts screen each post below can then use one of these photos
// instead of its graphic; on the Photos screen one opens in the post editor.
// Hidden unless photo touch-ups are switched on.
import { ChangeEvent, FC, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { PrimarySmallButton, SecondaryButton } from '@gitroom/frontend/ours/captions/caption.card';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { Badge, Notice } from '@gitroom/frontend/ours/photos/photo.ui';
import { PhotoWordsForm } from '@gitroom/frontend/ours/photos/photo.words';
import { AdvertDetail, PhotoAdvertCard } from '@gitroom/frontend/ours/photos/photo.advert';
import {
  editedLabel,
  isOtherBusiness,
  Photo,
  photoShown,
  PhotosOn,
  PhotosOverview,
  SendPhoto,
  usePhotos,
} from '@gitroom/frontend/ours/photos/photos.hooks';

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

// On the Photos screen: opens a photo in the post editor. Answers with why it
// couldn't, and whether the photos should be read again.
export interface PhotoInPost {
  open: (photo: Photo) => Promise<{ message: string; reload: boolean } | null>;
  busy: boolean;
  // whether there is a channel for a post to go to. An empty list may be one
  // that couldn't be read, so with 'none' opening still tries
  channels: 'ready' | 'none' | 'unusable';
}

// what the owner can do with their photos, on their plan
export const aboutPhotos = (data: PhotosOn) =>
  [
    'Use your own photos in your posts.',
    data.allowance.limit > 0 &&
      'You can ask for a touch-up: we only ever improve the photo you took, we never make one up.',
    data.adverts &&
      // without credits, an advert is the photo as it is, with their words
      `You can also turn a photo of something you sell into an advert, ${
        data.adverts.credits.limit > 0 ? 'where only the setting around it is made for you' : 'with your own words on it'
      }.`,
  ]
    .filter(Boolean)
    .join(' ');

// for screen readers, which can't see that it is still being made
const tileState = (p: Photo) => {
  if (p.edit?.status === 'EDITING') return p.advert ? ', being made' : ', being touched up';
  if (!p.canPost) return ', not made';
  return p.useEdited && !p.advert ? ', touched up' : '';
};

const Tile: FC<{ photo: Photo; selected: boolean; onSelect: () => void }> = ({ photo, selected, onSelect }) => {
  const editing = photo.edit?.status === 'EDITING';
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${photo.advert ? 'Advert' : 'Photo'} added ${newDayjs(photo.createdAt).format('DD/MM/YYYY')}${tileState(photo)}`}
      data-testid="photo-tile"
      className={clsx(
        'relative h-[92px] w-[92px] shrink-0 overflow-hidden rounded-[12px] border bg-newBgColorInner',
        selected ? 'border-btnPrimary ring-2 ring-btnPrimary' : 'border-newBorder'
      )}
    >
      <img src={photoShown(photo)} alt="" className="h-full w-full object-cover" />
      {(photo.advert || photo.useEdited) && (
        <span className="absolute bottom-[4px] left-[4px] rounded-full bg-black/70 px-[7px] py-[1px] text-[11px] text-white">
          {photo.advert ? 'Advert' : 'Touched up'}
        </span>
      )}
      {editing && <span className="absolute inset-0 bg-white/50 animate-pulse" aria-hidden="true" />}
    </button>
  );
};

const AddPhoto: FC<{ data: PhotosOn; onAdded: (next: PhotosOverview) => void }> = ({ data, onAdded }) => {
  const fetch = useFetch();
  const input = useRef<HTMLInputElement>(null);
  const [ownPhoto, setOwnPhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = data.photos.length >= data.maxPhotos;
  const maxMb = Math.round(data.maxBytes / 1024 / 1024);

  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > data.maxBytes) {
      setError(`This photo is too big. Use one under ${maxMb} MB.`);
      return;
    }
    setBusy(true);
    setError(null);
    const fallback = 'We couldn’t add that photo. Please try a JPEG or PNG.';
    try {
      const res = await fetch('/ours/photos', {
        method: 'POST',
        body: JSON.stringify({ dataUrl: await readAsDataUrl(file), ownPhoto, organizationId: data.organizationId }),
      });
      if (!res.ok) {
        setError((await readError(res)) || fallback);
        return;
      }
      onAdded(await res.json());
    } catch {
      // the file couldn't be read, or the connection dropped
      setError(fallback);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-[10px]" data-testid="photo-add">
      <label className="flex items-start gap-[10px] text-[14px] leading-[1.5]">
        <input
          type="checkbox"
          checked={ownPhoto}
          onChange={(e) => setOwnPhoto(e.target.checked)}
          className="mt-[3px] h-[16px] w-[16px] shrink-0 accent-btnPrimary"
          data-testid="photo-own-checkbox"
        />
        <span>This is my photo to use, and anyone in it is happy for it to be posted.</span>
      </label>
      <div className="flex flex-wrap items-center gap-[12px]">
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          aria-label="Choose a photo"
          data-testid="photo-input"
          onChange={upload}
        />
        <SecondaryButton onClick={() => input.current?.click()} disabled={!ownPhoto || busy || full} testId="photo-add-button">
          {busy ? 'Adding…' : 'Add a photo'}
        </SecondaryButton>
        <span className="text-[13px] text-textItemBlur">
          {full
            ? `You have ${data.maxPhotos} photos. Delete one to add another.`
            : `JPEG, PNG or WebP, up to ${maxMb} MB. We remove location and camera details.`}
        </span>
      </div>
      {error && (
        <div role="alert" className="text-[14px]">
          {error}
        </div>
      )}
    </div>
  );
};

const Version: FC<{
  title: string;
  src: string | null;
  badge?: string;
  used: boolean;
  onUse?: () => void;
  busy?: boolean;
  testId: string;
  children?: React.ReactNode;
}> = ({ title, src, badge, used, onUse, busy, testId, children }) => (
  <figure className="flex min-w-0 flex-1 basis-[240px] flex-col gap-[8px]" data-testid={testId}>
    <div className="flex h-[260px] items-center justify-center overflow-hidden rounded-[12px] border border-newBorder bg-newBgColorInner">
      {src ? <img src={src} alt={title} className="max-h-full max-w-full object-contain" /> : children}
    </div>
    <figcaption className="flex flex-wrap items-center justify-between gap-[8px]">
      <span className="flex flex-wrap items-center gap-[8px] text-[14px] font-[600]">
        {title}
        {badge && <Badge testId={`${testId}-badge`}>{badge}</Badge>}
      </span>
      {src &&
        (used ? (
          <span className="text-[13px] text-textItemBlur" data-testid={`${testId}-used`}>
            Used in your posts
          </span>
        ) : onUse ? (
          <button type="button" className="text-[13px] underline disabled:opacity-60" onClick={onUse} disabled={busy} data-testid={`${testId}-use`}>
            Use this one
          </button>
        ) : null)}
    </figcaption>
  </figure>
);

const UseInPost: FC<{
  photo: Photo;
  use: PhotoInPost;
  onUse: () => void;
  // words typed but not on the photo yet
  unsaved: boolean;
  busy: boolean;
}> = ({ photo, use, onUse, unsaved, busy }) => (
  <div className="flex flex-wrap items-center gap-[12px]" data-testid="photo-use">
    <PrimarySmallButton
      onClick={onUse}
      disabled={busy || use.busy || use.channels === 'unusable' || unsaved}
      testId="photo-use-button"
    >
      {use.busy ? 'Opening…' : 'Use in a post'}
    </PrimarySmallButton>
    <span className="min-w-0 flex-1 basis-[220px] text-[13px] leading-[1.5] text-textItemBlur">
      {use.channels === 'none' ? (
        <>
          A post needs a channel to go to.{' '}
          <a href="/launches?onboarding=true" className="underline">
            Add a channel
          </a>
        </>
      ) : use.channels === 'unusable' ? (
        <>
          None of your channels can take a post at the moment.{' '}
          <Link href="/launches" className="underline">
            Check them in your calendar
          </Link>
        </>
      ) : unsaved ? (
        photo.words ? (
          'You’ve changed the words. Save them below first, or take them off.'
        ) : (
          'The words you’ve typed aren’t on the picture yet. Save them below first, or clear them.'
        )
      ) : (
        `Opens the post editor with this picture in it${photo.words ? ', words and all' : ''}.`
      )}
    </span>
  </div>
);

const PhotoDetail: FC<{
  photo: Photo;
  data: PhotosOn;
  use?: PhotoInPost;
  weeklyPosts: boolean;
  onChanged: (next?: PhotosOverview) => void;
  // an advert made from this photo has joined the photos
  onAdvert: (next: PhotosOverview) => void;
}> = ({ photo, data, use, weeklyPosts, onChanged, onAdvert }) => {
  const fetch = useFetch();
  const [kind, setKind] = useState<string>(photo.edit?.kind || data.kinds[0].key);
  const [note, setNote] = useState('');
  // what an asked-for change starts from: the version posts get, until the
  // owner says otherwise
  const [from, setFrom] = useState<'original' | 'edited' | null>(null);
  const startFrom = photo.edit?.path ? from || (photo.useEdited ? 'edited' : 'original') : 'original';
  const [background, setBackground] = useState<'white' | 'brand'>('white');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const editing = photo.edit?.status === 'EDITING';
  // a plan without touch-ups isn't shown any
  const touchUps = data.allowance.limit > 0;
  // "Ask for a change" may have been switched off since it was last used
  const chosen = data.kinds.find((k) => k.key === kind) || data.kinds[0];
  const allowanceUsed = data.allowance.used >= data.allowance.limit;

  const send: SendPhoto = async (path, init, fallback) => {
    setBusy(true);
    setError(null);
    const res = await fetch(path, init).catch((): null => null);
    setBusy(false);
    if (!res) {
      setError(fallback);
      return null;
    }
    if (!res.ok) {
      setError((await readError(res)) || fallback);
      // gone: deleted meanwhile, or a switch to another business in another
      // tab, which reading the photos again shows
      if (res.status === 404) onChanged();
      return null;
    }
    const next: PhotosOverview = await res.json();
    onChanged(next);
    return next;
  };

  const takesNote = chosen.key === 'remove' || chosen.key === 'ask';
  const touchUp = () =>
    send(
      `/ours/photos/${photo.id}/edit`,
      {
        method: 'POST',
        body: JSON.stringify({
          kind: chosen.key,
          ...(takesNote ? { note } : {}),
          ...(chosen.key === 'ask' ? { from: startFrom } : {}),
          ...(chosen.key === 'background' ? { background } : {}),
        }),
      },
      'We couldn’t start the touch-up. Please try again.'
    );

  const choose = (version: 'edited' | 'original') =>
    send(
      `/ours/photos/${photo.id}/version`,
      { method: 'PUT', body: JSON.stringify({ version }) },
      'We couldn’t change the version. Please try again.'
    );

  const remove = () =>
    send(`/ours/photos/${photo.id}`, { method: 'DELETE' }, 'We couldn’t delete this photo. Please try again.');

  const openInPost = async () => {
    setError(null);
    const refused = await use?.open(photo);
    if (!refused) return;
    setError(refused.message);
    if (refused.reload) onChanged();
  };
  // an advert that has never been finished can't go on a post
  const useInPost = use && photo.canPost && (
    <UseInPost photo={photo} use={use} onUse={openInPost} unsaved={unsaved} busy={busy} />
  );

  const advert = {
    photo,
    words: data.words,
    brandColour: data.brandColour,
    full: data.photos.length >= data.maxPhotos,
    maxPhotos: data.maxPhotos,
    busy,
    send,
  };

  const versions = (
    <>
      <div className="flex flex-wrap gap-[16px]">
        <Version
          title="Your photo"
          src={photo.originalPath}
          used={!photo.useEdited && (touchUps || !!photo.edit)}
          onUse={photo.edit?.path ? () => choose('original') : undefined}
          busy={busy}
          testId="photo-original"
        />
        {(touchUps || photo.edit) && (
          <Version
            title="Touched up"
            src={photo.edit?.path || null}
            badge={photo.edit?.path ? `${photo.edit.pathLabel}. ${editedLabel(photo.edit.demo)}` : undefined}
            used={photo.useEdited}
            onUse={() => choose('edited')}
            busy={busy}
            testId="photo-edited"
          >
            {editing ? (
              <div className="flex flex-col items-center gap-[8px] px-[16px] text-center" aria-live="polite" data-testid="photo-editing">
                <span className="h-[10px] w-[10px] rounded-full bg-btnPrimary animate-pulse" />
                <span className="text-[14px]">Touching up your photo</span>
                <span className="text-[13px] text-textItemBlur">This usually takes under a minute.</span>
              </div>
            ) : (
              <span className="px-[16px] text-center text-[13px] text-textItemBlur">No touch-up yet</span>
            )}
          </Version>
        )}
      </div>

      {editing && photo.edit?.path && (
        <Notice testId="photo-editing-again">Touching up your photo again. The earlier touch-up stays until the new one is ready.</Notice>
      )}
      {photo.edit?.status === 'FAILED' && photo.edit.error && (
        <Notice role="alert" testId="photo-edit-failed">
          {photo.edit.error}
        </Notice>
      )}

      {useInPost}

      {touchUps && (
        <div className="flex flex-col gap-[12px] rounded-[12px] bg-newBgColorInner p-[16px]">
          <div className="flex flex-wrap items-end gap-[12px]">
            <label className="flex flex-col gap-[6px]">
              <span className="text-[13px] text-textItemBlur">Touch-up</span>
              <select
                value={chosen.key}
                disabled={editing || busy}
                onChange={(e) => {
                  setKind(e.target.value);
                  setNote('');
                }}
                data-testid="photo-edit-kind"
                className="h-[38px] min-w-[220px] rounded-[8px] border border-newBorder bg-newBgColor px-[10px] text-[14px]"
              >
                {data.kinds.map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            {chosen.key === 'ask' && photo.edit?.path && (
              <label className="flex flex-col gap-[6px]">
                <span className="text-[13px] text-textItemBlur">Start from</span>
                <select
                  value={startFrom}
                  disabled={editing || busy}
                  onChange={(e) => setFrom(e.target.value as 'original' | 'edited')}
                  data-testid="photo-edit-from"
                  className="h-[38px] rounded-[8px] border border-newBorder bg-newBgColor px-[10px] text-[14px]"
                >
                  <option value="edited">The touched-up photo</option>
                  <option value="original">Your photo</option>
                </select>
              </label>
            )}
            {chosen.key === 'ask' && (
              <div className="flex basis-full flex-col gap-[8px]">
                <label className="flex flex-col gap-[6px]">
                  <span className="text-[13px] text-textItemBlur">What would you like changed?</span>
                  <textarea
                    rows={2}
                    value={note}
                    maxLength={data.askNoteMax}
                    disabled={editing || busy}
                    onChange={(e) => setNote(e.target.value)}
                    data-testid="photo-ask-note"
                    className="rounded-[8px] border border-newBorder bg-newBgColor px-[10px] py-[8px] text-[14px] leading-[1.5]"
                  />
                </label>
                <div className="flex flex-wrap items-center gap-[6px]">
                  <span className="text-[13px] text-textItemBlur">For example:</span>
                  {data.askExamples.map((example) => (
                    <button
                      key={example}
                      type="button"
                      disabled={editing || busy}
                      onClick={() => setNote(example)}
                      data-testid="photo-ask-example"
                      className="rounded-full border border-newBorder bg-newBgColor px-[10px] py-[3px] text-[13px] disabled:opacity-60"
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {chosen.key === 'remove' && (
              <label className="flex min-w-[220px] flex-1 flex-col gap-[6px]">
                <span className="text-[13px] text-textItemBlur">What should we remove?</span>
                <input
                  type="text"
                  value={note}
                  maxLength={data.removeNoteMax}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="the bin by the door"
                  data-testid="photo-edit-note"
                  className="h-[38px] rounded-[8px] border border-newBorder bg-newBgColor px-[10px] text-[14px]"
                />
              </label>
            )}
            {chosen.key === 'background' && (
              <fieldset className="flex flex-col gap-[6px]">
                <legend className="text-[13px] text-textItemBlur">Background</legend>
                <div className="flex h-[38px] items-center gap-[16px] text-[14px]">
                  <label className="flex items-center gap-[6px]">
                    <input
                      type="radio"
                      name={`bg-${photo.id}`}
                      checked={background === 'white'}
                      onChange={() => setBackground('white')}
                      className="accent-btnPrimary"
                    />
                    <span className="h-[16px] w-[16px] rounded-[4px] border border-newBorder bg-white" aria-hidden="true" />
                    White
                  </label>
                  <label className="flex items-center gap-[6px]">
                    <input
                      type="radio"
                      name={`bg-${photo.id}`}
                      checked={background === 'brand'}
                      onChange={() => setBackground('brand')}
                      className="accent-btnPrimary"
                      data-testid="photo-edit-brand-bg"
                    />
                    <span className="h-[16px] w-[16px] rounded-[4px] border border-newBorder" style={{ background: data.brandColour }} aria-hidden="true" />
                    Your brand colour
                  </label>
                </div>
              </fieldset>
            )}
            <PrimarySmallButton
              onClick={touchUp}
              disabled={editing || busy || photo.editsLeft === 0 || allowanceUsed || (takesNote && !note.trim())}
              testId="photo-edit-button"
            >
              {editing ? 'Touching up…' : photo.edit ? 'Touch up again' : 'Touch up'}
            </PrimarySmallButton>
          </div>
          <p className="text-[13px] leading-[1.6] text-textItemBlur">
            {chosen.hint}{' '}
            {photo.editsLeft === 0
              ? 'This photo has had all its touch-ups. Upload it again to start afresh.'
              : `${photo.editsLeft} ${photo.editsLeft === 1 ? 'touch-up' : 'touch-ups'} left for this photo.`}
          </p>
          <p className="text-[13px] leading-[1.6] text-textItemBlur" data-testid="photo-ai-note">
            {data.demo
              ? 'Demo touch-ups use no AI, so they aren’t labelled “made with AI”.'
              : 'A touched-up photo is labelled “made with AI” on Facebook and Instagram, and Google adds an invisible SynthID watermark to it.'}{' '}
            Nothing is posted until you say so.
          </p>
        </div>
      )}

      {data.adverts && <PhotoAdvertCard {...advert} options={data.adverts} onStarted={onAdvert} />}

      {data.words && (
        <PhotoWordsForm
          photo={photo}
          options={data.words}
          brandColour={data.brandColour}
          busy={busy}
          send={send}
          onUnsaved={setUnsaved}
        />
      )}
    </>
  );

  return (
    <div className="flex flex-col gap-[16px] border-t border-newBorder pt-[16px]" data-testid="photo-detail">
      {photo.advert ? (
        <AdvertDetail {...advert} options={data.adverts} onUnsaved={setUnsaved}>
          {useInPost}
        </AdvertDetail>
      ) : (
        versions
      )}

      {error && (
        <div role="alert" className="text-[14px]" data-testid="photo-error">
          <PlanMessage text={error} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-[12px]">
        {confirmDelete ? (
          <>
            <span className="text-[14px]">
              Delete this {photo.advert ? 'advert' : 'photo'}?
              {use && ' Posts in your calendar keep their own copy.'}
              {weeklyPosts && ` ${use ? 'Weekly posts' : 'Posts'} waiting for approval go back to their graphic.`}
              {photo.advert && photo.edit?.status === 'EDITING' && ' It’s still being made, so its credits may not come back.'}
            </span>
            <SecondaryButton onClick={remove} disabled={busy} testId="photo-delete-confirm">
              Delete
            </SecondaryButton>
            <button type="button" className="text-[14px] underline" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" className="text-[14px] text-textItemBlur underline" onClick={() => setConfirmDelete(true)} data-testid="photo-delete">
            Delete {photo.advert ? 'advert' : 'photo'}
          </button>
        )}
      </div>
    </div>
  );
};

// onChanged: the weekly posts reload, as after a change on one post.
// use: on the Photos screen, which says what the photos are for itself.
// weeklyPosts: posts we write can use these photos.
export const PhotosPanel: FC<{ onChanged?: () => Promise<unknown>; use?: PhotoInPost; weeklyPosts?: boolean }> = ({
  onChanged,
  use,
  weeklyPosts = true,
}) => {
  const { data, error, mutate } = usePhotos();
  const user = useUser();
  const orgId = typeof user?.orgId === 'string' ? user.orgId : '';
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const previous = useRef<string>('');

  // posts using a photo redraw their preview when it changes. If they can't be
  // read just now they stay as they are, with any words the owner is typing:
  // approving one whose photo changed is refused, and reads them again.
  const fingerprint = data?.on ? data.photos.map((p) => `${p.id}:${p.version}`).join(',') : '';
  useEffect(() => {
    if (previous.current && previous.current !== fingerprint) {
      onChanged?.().catch((): undefined => undefined);
    }
    previous.current = fingerprint;
  }, [fingerprint]);

  // what a failed touch-up or advert gives back lands just after it says
  // it failed, so what's used is read once more when nothing is being made
  const failed =
    data?.on && !data.photos.some((p) => p.edit?.status === 'EDITING')
      ? data.photos
          .filter((p) => p.edit?.status === 'FAILED')
          .map((p) => `${p.id}:${p.version}`)
          .join(',')
      : '';
  useEffect(() => {
    if (!failed) return;
    const check = setTimeout(() => void mutate(), 1500);
    return () => clearTimeout(check);
  }, [failed]);

  // switched to another business in another tab or window: nothing here is
  // that business's, so nothing is shown or changed until a reload
  if (error instanceof BusinessSwitchedError) {
    return (
      <div className="rounded-[18px] border border-newBorder bg-newBgColor p-[20px] text-[14px]" role="alert" data-testid="photos-switched">
        You switched to another business in another tab or window. Reload this page to see its photos.
      </div>
    );
  }
  if (!data?.on) return null;

  const selected = data.photos.find((p) => p.id === selectedId) || null;
  const touchUps = data.allowance.limit > 0;
  const changed = (next?: PhotosOverview) => {
    // a change answered for another business is never kept as this one's:
    // reading the photos again shows the switch
    if (!next || isOtherBusiness(next, orgId)) {
      void mutate();
      return;
    }
    // the owner deleted it themselves
    if (next.on && !next.photos.some((p) => p.id === selectedId)) setSelectedId(null);
    mutate(next, { revalidate: false });
  };

  return (
    <section
      className="flex flex-col gap-[16px] rounded-[18px] border border-newBorder bg-newBgColor p-[20px]"
      data-testid="photos-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-[12px]">
        <div className="flex max-w-[620px] flex-col gap-[4px]">
          <h2 className="text-[17px] font-[600]">Your photos</h2>
          {!use && <p className="text-[14px] leading-[1.6] text-textItemBlur">{aboutPhotos(data)}</p>}
        </div>
        {touchUps && (
          <span className="text-[13px] text-textItemBlur" data-testid="photos-allowance">
            {data.allowance.used} of {data.allowance.limit} touch-ups used{' '}
            {data.allowance.resetsOn ? 'this month' : 'in your free trial'}
          </span>
        )}
      </div>

      {/* Only once photo touch-ups are known to be on: switched off, or before
          the first answer, a failed request shows nothing (as the blog panel
          does). The photos stay, with any words the owner is typing. */}
      {error && (
        <div role="alert" className="text-[14px]" data-testid="photos-load-error">
          We couldn’t load your photos.{' '}
          <button type="button" className="underline" onClick={() => mutate()}>
            Try again
          </button>
        </div>
      )}

      {data.demo && touchUps && (
        <Notice tone="demo" testId="photos-demo-notice">
          Demo mode: no AI photo service is connected, so touch-ups are simple adjustments made without AI, and{' '}
          {data.kinds.some((k) => k.key === 'ask')
            ? '“Remove something” and “Ask for a change” can’t follow your words yet.'
            : '“Remove something” can’t remove anything yet.'}
        </Notice>
      )}

      {data.photos.length ? (
        <div className="flex flex-wrap gap-[10px]" data-testid="photo-grid">
          {data.photos.map((p) => (
            <Tile
              key={p.id}
              photo={p}
              selected={p.id === selectedId}
              onSelect={() => {
                setAdding(false);
                setSelectedId(p.id === selectedId ? null : p.id);
              }}
            />
          ))}
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setAdding(!adding);
            }}
            aria-expanded={adding}
            className="flex h-[92px] w-[92px] shrink-0 flex-col items-center justify-center gap-[2px] rounded-[12px] border border-dashed border-newBorder text-[13px] text-textItemBlur"
            data-testid="photo-add-tile"
          >
            <span className="text-[22px] leading-none" aria-hidden="true">
              +
            </span>
            Add a photo
          </button>
        </div>
      ) : (
        <p className="text-[14px] leading-[1.6]" data-testid="photos-empty">
          No photos yet. Add one of your work, your premises or your team, then{' '}
          {use ? 'use it in a post.' : 'choose it for any post below.'}
        </p>
      )}

      {(adding || !data.photos.length) && (
        <AddPhoto
          data={data}
          onAdded={(next) => {
            changed(next);
            setAdding(false);
            if (next.on && next.photos[0]) setSelectedId(next.photos[0].id);
          }}
        />
      )}

      {/* deleted in another tab, or by someone else in the business */}
      {selectedId && !selected && (
        <Notice role="alert" testId="photo-gone">
          That photo isn’t here any more, so it was probably deleted.
        </Notice>
      )}

      {selected && (
        <PhotoDetail
          key={selected.id}
          photo={selected}
          data={data}
          use={use}
          weeklyPosts={weeklyPosts}
          onChanged={changed}
          onAdvert={(next) => {
            // show the new advert being made
            const made = next.on && next.photos.find((p) => p.advert && !data.photos.some((old) => old.id === p.id));
            if (made) setSelectedId(made.id);
          }}
        />
      )}
    </section>
  );
};
