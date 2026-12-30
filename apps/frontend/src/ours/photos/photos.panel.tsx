'use client';
// OURS: "Your photos" on the weekly posts screen (photo touch-ups). The owner
// adds their own photos, can ask for one touch-up at a time (from a list, or
// in their own words), sees it next to the original and chooses which version
// their posts get, with words and a logo on it if they like. Each post below
// can then use one of these photos instead of its graphic. Hidden unless
// photo touch-ups are switched on.
import { ChangeEvent, FC, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { PrimarySmallButton, SecondaryButton } from '@gitroom/frontend/ours/captions/caption.card';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { PhotoWordsForm } from '@gitroom/frontend/ours/photos/photo.words';
import {
  editedLabel,
  isOtherBusiness,
  Photo,
  photoShown,
  PhotosOverview,
  usePhotos,
} from '@gitroom/frontend/ours/photos/photos.hooks';

type Ready = Extract<PhotosOverview, { on: true }>;

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const Notice: FC<{ children: React.ReactNode; tone?: 'plain' | 'demo'; testId?: string }> = ({
  children,
  tone = 'plain',
  testId,
}) => (
  <div
    data-testid={testId}
    className={clsx(
      'rounded-[10px] border px-[14px] py-[10px] text-[14px] leading-[1.6]',
      tone === 'plain' ? 'border-newBorder bg-newBgColorInner' : 'border-amber-500/40 bg-amber-500/10'
    )}
  >
    {children}
  </div>
);

const Tile: FC<{ photo: Photo; selected: boolean; leftOut: boolean; onSelect: () => void }> = ({ photo, selected, leftOut, onSelect }) => {
  const editing = photo.edit?.status === 'EDITING';
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`Photo added ${newDayjs(photo.createdAt).format('DD/MM/YYYY')}${photo.useEdited ? ', touched up' : ''}${leftOut ? ', not used in your months' : ''}`}
      data-testid="photo-tile"
      className={clsx(
        'relative h-[92px] w-[92px] shrink-0 overflow-hidden rounded-[12px] border bg-newBgColorInner',
        selected ? 'border-btnPrimary ring-2 ring-btnPrimary' : 'border-newBorder'
      )}
    >
      <img src={photoShown(photo)} alt="" className="h-full w-full object-cover" />
      {(leftOut || photo.useEdited) && (
        <span className="absolute bottom-[4px] left-[4px] rounded-full bg-black/70 px-[7px] py-[1px] text-[11px] text-white">
          {leftOut ? 'Not used' : 'Touched up'}
        </span>
      )}
      {editing && <span className="absolute inset-0 bg-white/50 animate-pulse" aria-hidden="true" />}
    </button>
  );
};

// open: closed, it stays where it is, so photos on their way still arrive and
// what went wrong is still said.
// finished: every photo chosen was added, so there is nothing more to say
export const AddPhoto: FC<{
  data: Ready;
  open: boolean;
  // something else is on its way
  disabled?: boolean;
  onBusy: (busy: string | null) => void;
  onDone: (next: PhotosOverview | undefined, count: number, finished: boolean) => void;
}> = ({ data, open, disabled = false, onBusy, onDone }) => {
  const fetch = useFetch();
  const input = useRef<HTMLInputElement>(null);
  const [ownPhoto, setOwnPhoto] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string[] | null>(null);
  const [said, setSaid] = useState('');
  const full = data.photos.length >= data.maxPhotos;
  const maxMb = Math.round(data.maxBytes / 1024 / 1024);

  const show = (text: string | null) => {
    setBusy(text);
    onBusy(text);
  };

  // one after another, so one that can't be used never holds up the rest
  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(e.target.files || []);
    e.target.value = '';
    if (!chosen.length) return;
    const room = data.maxPhotos - data.photos.length;
    const problems: string[] = [];
    const say = (file: File, problem: string) => problems.push(chosen.length > 1 ? `${file.name}: ${problem}` : problem);
    const added: PhotosOverview[] = [];
    // not about one photo, so the others would fail too
    const stopped = (i: number) => {
      if (i + 1 < chosen.length) problems.push(`We stopped there. Not added: ${chosen.slice(i + 1).map((f) => f.name).join(', ')}.`);
    };
    setError(null);
    setSaid('');
    for (const [i, file] of chosen.entries()) {
      // one that couldn't be added takes no space
      if (added.length >= room) {
        problems.push(`You can keep ${data.maxPhotos} photos, so we left out the last ${chosen.length - i}.`);
        break;
      }
      if (file.size > data.maxBytes) {
        say(file, `This photo is too big. Use one under ${maxMb} MB.`);
        continue;
      }
      show(chosen.length > 1 ? `Adding ${i + 1} of ${chosen.length}…` : 'Adding…');
      const dataUrl = await readAsDataUrl(file).catch((): null => null);
      if (!dataUrl) {
        say(file, 'We couldn’t open this file. Please try a JPEG or PNG.');
        continue;
      }
      try {
        const res = await fetch('/ours/photos', {
          method: 'POST',
          body: JSON.stringify({ dataUrl, ownPhoto, organizationId: data.organizationId }),
        });
        if (res.ok) {
          added.push(await res.json());
          continue;
        }
        say(file, (await readError(res)) || 'We couldn’t add this photo. Please try again.');
        if (res.status === 400) continue;
      } catch {
        say(file, 'The connection dropped. Check it, then try again.');
      }
      stopped(i);
      break;
    }
    show(null);
    if (problems.length) setError(problems);
    // whatever is added next needs its own yes
    if (!problems.length) setOwnPhoto(false);
    setSaid(added.length ? `${added.length} ${added.length === 1 ? 'photo' : 'photos'} added.` : '');
    onDone(added[added.length - 1], added.length, !problems.length);
  };

  return (
    <>
      <span role="status" className="sr-only">{busy || said}</span>
      <div className={clsx('flex-col gap-[10px]', open ? 'flex' : 'hidden')} data-testid="photo-add">
        <label className="flex items-start gap-[10px] text-[14px] leading-[1.5]">
          <input
            type="checkbox"
            checked={ownPhoto}
            onChange={(e) => setOwnPhoto(e.target.checked)}
            className="mt-[3px] h-[16px] w-[16px] shrink-0 accent-btnPrimary"
            data-testid="photo-own-checkbox"
          />
          <span>These are my photos to use, and anyone in them is happy for them to be posted.</span>
        </label>
        <div className="flex flex-wrap items-center gap-[12px]">
          <input
            ref={input}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            aria-label="Choose photos"
            data-testid="photo-input"
            onChange={upload}
          />
          <SecondaryButton onClick={() => input.current?.click()} disabled={!ownPhoto || !!busy || full || disabled} testId="photo-add-button">
            {busy || 'Choose photos'}
          </SecondaryButton>
          <span className="text-[13px] text-textItemBlur">
            {full
              ? `You have ${data.maxPhotos} photos. Delete one to add another.`
              : `JPEG, PNG or WebP, up to ${maxMb} MB. We remove location and camera details.`}
          </span>
        </div>
        {error && (
          <div role="alert" className="flex flex-col gap-[4px] text-[14px]">
            {error.map((problem) => <span key={problem}>{problem}</span>)}
          </div>
        )}
      </div>
    </>
  );
};

const Version: FC<{
  title: string;
  src: string | null;
  badge?: string;
  used: string | false;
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
        {badge && (
          <span className="rounded-full border border-newBorder px-[8px] py-[1px] text-[12px] font-[500] text-textItemBlur" data-testid={`${testId}-badge`}>
            {badge}
          </span>
        )}
      </span>
      {src &&
        (used ? (
          <span className="text-[13px] text-textItemBlur" data-testid={`${testId}-used`}>
            {used}
          </span>
        ) : onUse ? (
          <button type="button" className="text-[13px] underline disabled:opacity-60" onClick={onUse} disabled={busy} data-testid={`${testId}-use`}>
            Use this one
          </button>
        ) : null)}
    </figcaption>
  </figure>
);

const PhotoDetail: FC<{ photo: Photo; data: Ready; forMonth: boolean; onChanged: (next?: PhotosOverview) => void }> = ({
  photo,
  data,
  forMonth,
  onChanged,
}) => {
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
  const editing = photo.edit?.status === 'EDITING';
  // "Ask for a change" may have been switched off since it was last used
  const chosen = data.kinds.find((k) => k.key === kind) || data.kinds[0];
  const allowanceUsed = data.allowance.used >= data.allowance.limit;
  // a plan without touch-ups: nothing to ask for, and no second version to show
  const noTouchUps = data.allowance.limit === 0;
  const usedIn = forMonth && photo.leftOut ? 'Not used in your months' : 'Used in your posts';

  const send = async (path: string, init: RequestInit, fallback: string) => {
    setBusy(true);
    setError(null);
    const res = await fetch(path, init).catch((): null => null);
    setBusy(false);
    if (!res) {
      setError(fallback);
      return false;
    }
    if (!res.ok) {
      setError((await readError(res)) || fallback);
      // gone: deleted meanwhile, or a switch to another business in another
      // tab, which reading the photos again shows
      if (res.status === 404) onChanged();
      return false;
    }
    onChanged(await res.json());
    return true;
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

  const use = (version: 'edited' | 'original') =>
    send(
      `/ours/photos/${photo.id}/version`,
      { method: 'PUT', body: JSON.stringify({ version }) },
      'We couldn’t change the version. Please try again.'
    );

  const remove = () =>
    send(`/ours/photos/${photo.id}`, { method: 'DELETE' }, 'We couldn’t delete this photo. Please try again.');

  return (
    <div className="flex flex-col gap-[16px] border-t border-newBorder pt-[16px]" data-testid="photo-detail">
      {forMonth && photo.leftOut && (
        <Notice testId="photo-left-out">We leave this photo out of your months, because {photo.leftOut}</Notice>
      )}
      <div className="flex flex-wrap gap-[16px]">
        <Version
          title="Your photo"
          src={photo.originalPath}
          used={!photo.useEdited && usedIn}
          onUse={photo.edit?.path ? () => use('original') : undefined}
          busy={busy}
          testId="photo-original"
        />
        {(!noTouchUps || photo.edit) && (
          <Version
            title="Touched up"
            src={photo.edit?.path || null}
            badge={photo.edit?.path ? `${photo.edit.pathLabel}. ${editedLabel(photo.edit.demo)}` : undefined}
            used={photo.useEdited && usedIn}
            onUse={() => use('edited')}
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
        <div role="alert" data-testid="photo-edit-failed">
          <Notice>{photo.edit.error}</Notice>
        </div>
      )}

      <div className={clsx('flex-col gap-[12px] rounded-[12px] bg-newBgColorInner p-[16px]', noTouchUps ? 'hidden' : 'flex')} data-testid="photo-touch-up">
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
          Nothing is posted until you approve the post.
        </p>
      </div>

      {/* a month's pictures bring their own words */}
      {data.words && !forMonth && (
        <PhotoWordsForm photo={photo} options={data.words} brandColour={data.brandColour} busy={busy} send={send} />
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
              Delete this photo? {forMonth ? 'Posts waiting for approval will go without it.' : 'Posts waiting for approval go back to their graphic.'}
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
            Delete photo
          </button>
        )}
      </div>
    </div>
  );
};

// onChanged: the posts on the page reload, as after a change on one post
// forMonth: on the month screen we choose where the photos go, so adding them
// comes first and touch-ups wait until one is opened. "next": this one is
// written, so what is added now is for the one after
// onAdding: photos are on their way
export const PhotosPanel: FC<{
  onChanged?: () => Promise<unknown>;
  forMonth?: 'this' | 'next';
  onAdding?: (adding: boolean) => void;
}> = ({ onChanged, forMonth, onAdding }) => {
  const { data, error, mutate } = usePhotos();
  const user = useUser();
  const orgId = typeof user?.orgId === 'string' ? user.orgId : '';
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [onTheWay, setOnTheWay] = useState<string | null>(null);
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

  // switched to another business in another tab or window: nothing here is
  // that business's, so nothing is shown or changed until a reload
  if (error instanceof BusinessSwitchedError) {
    return (
      <div className="rounded-[18px] border border-newBorder bg-newBgColor p-[20px] text-[14px]" role="alert" data-testid="photos-switched">
        You switched to another business in another tab or window. Reload this page to see its photos.
      </div>
    );
  }
  // Only once photo touch-ups are known to be on: switched off, or before the
  // first answer, a failed request shows nothing (as the blog panel does)
  if (error && data?.on) {
    return (
      <div className="rounded-[18px] border border-newBorder bg-newBgColor p-[20px] text-[14px]">
        We couldn’t load your photos.{' '}
        <button type="button" className="underline" onClick={() => mutate()}>
          Try again
        </button>
      </div>
    );
  }
  if (!data?.on) return null;

  const selected = data.photos.find((p) => p.id === selectedId) || null;
  const touchUps = data.allowance.limit > 0 && (!forMonth || !!selected);
  const changed = (next?: PhotosOverview) => {
    // a change answered for another business is never kept as this one's:
    // reading the photos again shows the switch
    if (!next || isOtherBusiness(next, orgId)) {
      void mutate();
      return;
    }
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
          <p className="text-[14px] leading-[1.6] text-textItemBlur">
            {forMonth
              ? `${forMonth === 'next' ? 'Photos you add now go into your next month. ' : ''}We put your own photos on the posts they fit, because nothing we draw looks as much like you. Our AI looks at each one to see what it shows. You see every post before it goes out.`
              : `Use your own photos in your posts.${data.allowance.limit > 0 ? ' You can ask for a touch-up: we only ever improve the photo you took, we never make one up.' : ''}`}
          </p>
        </div>
        {touchUps && (
          <span className="text-[13px] text-textItemBlur" data-testid="photos-allowance">
            {data.allowance.used} of {data.allowance.limit} touch-ups used{' '}
            {data.allowance.resetsOn ? 'this month' : 'in your free trial'}
          </span>
        )}
      </div>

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
              leftOut={!!forMonth && !!p.leftOut}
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
            {onTheWay || 'Add photos'}
          </button>
        </div>
      ) : (
        <p className="text-[14px] leading-[1.6]" data-testid="photos-empty">
          {forMonth
            ? `Add as many as you like, up to ${data.maxPhotos}: your work, your place, your team, what you sell. Ordinary phone photos are fine.`
            : 'No photos yet. Add one of your work, your premises or your team, then choose it for any post below.'}
        </p>
      )}

      <AddPhoto
        data={data}
        open={adding || !data.photos.length}
        onBusy={(text) => {
          setOnTheWay(text);
          onAdding?.(!!text);
        }}
        onDone={(next, count, finished) => {
          if (next) changed(next);
          setAdding(!finished);
          // one on its own opens, ready for a touch-up
          if (finished && count === 1 && next?.on && next.photos[0]) setSelectedId((open) => open ?? next.photos[0].id);
        }}
      />

      {selected && <PhotoDetail key={selected.id} photo={selected} data={data} forMonth={!!forMonth} onChanged={changed} />}
    </section>
  );
};
