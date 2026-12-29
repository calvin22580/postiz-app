'use client';
// OURS: photos into scheduled posts, in one go: choose photos, press "Create
// and schedule", see what goes out where and when. That press is the owner's
// yes, so the line above it says where and how often, the list after it shows
// every post, "Undo all" takes them back, and anything we weren't sure of
// waits under "Needs you".
import { FC, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { getTimezone, newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { PLATFORMS } from '@gitroom/frontend/ours/captions/caption.card';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { Notice, Shell } from '@gitroom/frontend/ours/plans/plan.ui';
import { BusinessSwitchedError, profileNavigation } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { isSandboxChannel } from '@gitroom/frontend/ours/sandbox/sandbox.markers';
import { SandboxNotice } from '@gitroom/frontend/ours/sandbox/sandbox.notice';
import { ChoosePhotos, DropPhotos, primary, StartCard } from '@gitroom/frontend/ours/photo-posts/photo.posts.picker';
import {
  PhotoBatch,
  PhotoBatchPost,
  PhotoBatchSummary,
  PhotoPostsReady,
  photosArrived,
  photosOnTheirWay,
  PickedPhoto,
  sendPhotos,
  Sent,
  takePhotos,
  usePhotoBatch,
  usePhotoPosts,
  usePhotoPostsActions,
  usePickedPhotos,
} from '@gitroom/frontend/ours/photo-posts/photo.posts.hooks';
import { platformForProvider } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';

// what the owner has typed and chosen beside the photos
type Said = Pick<Sent, 'note' | 'about' | 'choices'>;

const EVERY: Record<number, string> = { 1: 'A post a day', 2: 'A post every other day', 7: 'A post a week' };
const textLink = clsx('rounded-[4px] underline underline-offset-4 disabled:opacity-60', focusRing);
const panel = 'rounded-[20px] border border-newBorder bg-newBgColorInner';
const field = clsx(
  'w-full rounded-[14px] border border-newBorder bg-newBgColorInner px-[14px] py-[12px] text-[16px] leading-[1.5] text-textColor placeholder:text-textItemBlur',
  focusRing
);

const count = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const list = (names: string[], last = 'and') =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}`;
const platformName = (identifier: string) => {
  const platform = platformForProvider(identifier);
  return platform ? PLATFORMS[platform.key].label : isSandboxChannel(identifier) ? 'the Sandbox' : '';
};
interface Place {
  id: string;
  name: string;
  identifier: string;
}
// "Facebook", or the Page's own name when there is another one among these
const hasTwin = (c: Place, among: Place[]) => among.some((x) => x.id !== c.id && platformName(x.identifier) === platformName(c.identifier));
const placeOf = (c: Place, among: Place[]) => (!hasTwin(c, among) && platformName(c.identifier)) || c.name;
const placesOf = (channels: Place[], among: Place[]) => {
  const ids = new Set(channels.map((c) => c.id));
  const named = new Set(channels.filter((c) => hasTwin(c, among)).map((c) => c.id));
  return named.size > 3 ? `${ids.size} channels` : list([...new Set(channels.map((c) => placeOf(c, among)))]);
};
// a post without a date comes last
const firstDate = (post: PhotoBatchPost) => post.channels.flatMap((c) => c.date || []).sort()[0] || '9';
// with the year when it is far away
const when = (date: string) => newDayjs(date).format(newDayjs(date).diff(newDayjs(), 'day') > 180 ? 'ddd D MMM YYYY, HH:mm' : 'ddd D MMM, HH:mm');

// "Mon 4 Jan, 12:30 on Facebook, 18:30 on Instagram", as each platform has its
// own usual time
const whenEach = (channels: PhotoBatchPost['channels']) => {
  const dated = channels.filter((c) => c.date).sort((a, b) => a.date!.localeCompare(b.date!));
  const times = [...new Set(dated.map((c) => when(c.date!)))];
  if (times.length < 2) return times.join('');
  return times
    .map((time, i) => {
      const [day, hour] = time.split(', ');
      const places = [...new Set(dated.filter((c) => when(c.date!) === time).map((c) => placeOf(c, channels)))];
      return `${i && day === times[i - 1].split(', ')[0] ? hour : time} on ${list(places)}`;
    })
    .join(', ');
};
const ChannelIcon: FC<{ identifier: string; name: string }> = ({ identifier, name }) => (
  <img src={`/icons/platforms/${identifier}.png`} alt={platformName(identifier) || name} title={name} className="h-[24px] w-[24px] shrink-0 rounded-[6px]" />
);

const Heading: FC<{ children: ReactNode; focus?: boolean }> = ({ children, focus }) => {
  const ref = useRef<HTMLHeadingElement>(null);
  // a new step is read out, and Tab carries on from it
  useEffect(() => {
    if (focus) ref.current?.focus({ preventScroll: true });
  }, [focus]);
  return (
    <h1 ref={ref} tabIndex={-1} className="k-display text-[30px] leading-[1.15] mobile:text-[25px]">
      {children}
    </h1>
  );
};

const Problem: FC<{ children: ReactNode }> = ({ children }) => (
  <Notice tone="attention" testId="photo-posts-problem">
    {children}
  </Notice>
);

const Choices: FC<{
  data: PhotoPostsReady;
  // the day the first one goes out, where we know it
  from: string | null;
  channels: string[];
  setChannels: (ids: string[]) => void;
  everyDays: number;
  setEveryDays: (days: number) => void;
  askPeople: boolean;
  setAskPeople: (ask: boolean) => void;
  askAll: boolean;
  setAskAll: (ask: boolean) => void;
}> = ({ data, from, channels, setChannels, everyDays, setEveryDays, askPeople, setAskPeople, askAll, setAskAll }) => {
  const chosen = data.channels.filter((c) => !c.why && channels.includes(c.id));
  const missing = data.channels.filter((c) => c.why && channels.includes(c.id));
  const [open, setOpen] = useState(!chosen.length);
  const box = 'mt-[2px] h-[18px] w-[18px] shrink-0 accent-btnPrimary';
  return (
    <div className="flex flex-col gap-[14px]">
      <p className="-mb-[4px] text-[15px] font-[600] leading-[1.4] [overflow-wrap:anywhere]" data-testid="photo-posts-where">
        {chosen.length ? `On ${placesOf(chosen, data.channels)}` : 'Choose where these go'}
      </p>
      <div className="flex items-center gap-[10px]">
        <div className="flex shrink-0 gap-[6px]">
          {chosen.slice(0, 5).map((c) => (
            <ChannelIcon key={c.id} {...c} />
          ))}
        </div>
        <span className="min-w-0 flex-1 text-[15px] leading-[1.4]" data-testid="photo-posts-summary">
          {EVERY[everyDays]}, from {from ? newDayjs(`${from}T12:00`).format('ddd D MMM') : 'your next free day'}{askAll ? ', once you’ve said yes to each' : ''}
        </span>
        <button type="button" aria-expanded={open} className={clsx(textLink, 'text-[15px] font-[600]')} data-testid="photo-posts-change" onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Change'}
        </button>
      </div>
      {missing.map((c) => (
        <Notice key={c.id} tone="attention" testId="photo-posts-missing">
          {/* a business often has the same name on each platform */}
          {`These posts won’t go to ${[c.name, platformName(c.identifier)].filter(Boolean).join(' on ')}. ${c.why}.`}
        </Notice>
      ))}
      {open && (
        <div className="flex flex-col gap-[18px] border-t border-newBorder pt-[16px] text-[15px]" data-testid="photo-posts-choices">
          <fieldset className="flex flex-col gap-[10px]">
            <legend className="mb-[8px] font-[600]">Where</legend>
            {data.channels.map((c) => (
              <label key={c.id} className={clsx('flex items-start gap-[10px]', c.why && 'opacity-60')}>
                <input
                  type="checkbox"
                  className={box}
                  // one that stopped working can still be taken off
                  disabled={!!c.why && !channels.includes(c.id)}
                  checked={channels.includes(c.id)}
                  onChange={(e) => setChannels(e.target.checked ? [...channels, c.id] : channels.filter((id) => id !== c.id))}
                />
                <ChannelIcon {...c} />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {c.name}
                  {c.why && <span className="block text-[13px]">{c.why}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset className="flex flex-col gap-[10px]">
            <legend className="mb-[8px] font-[600]">How often</legend>
            {Object.entries(EVERY).map(([days, label]) => (
              <label key={days} className="flex items-start gap-[10px]">
                <input type="radio" name="photo-posts-every" className={box} checked={everyDays === Number(days)} onChange={() => setEveryDays(Number(days))} />
                {label}
              </label>
            ))}
          </fieldset>
          <label className="flex items-start gap-[10px]">
            <input type="checkbox" className={box} checked={askAll} onChange={(e) => setAskAll(e.target.checked)} data-testid="photo-posts-ask-all" />
            <span>
              Ask me before every post
              <span className="block text-[13px] text-textItemBlur">Nothing is scheduled until you’ve read it and pressed Schedule.</span>
            </span>
          </label>
          <label className={clsx('flex items-start gap-[10px]', askAll && 'hidden')}>
            <input type="checkbox" className={box} checked={askPeople} onChange={(e) => setAskPeople(e.target.checked)} />
            <span>
              Ask me first when someone’s face can be seen
              <span className="block text-[13px] text-textItemBlur">We always ask about children.</span>
            </span>
          </label>
        </div>
      )}
    </div>
  );
};

const Tile: FC<{ photo: PickedPhoto; onRemove: () => void; busy: boolean; number: number }> = ({ photo, onRemove, busy, number }) => (
  <li className="relative aspect-square overflow-hidden rounded-[12px] bg-newBgLineColor" data-testid="photo-posts-tile" data-state={photo.state}>
    {photo.preview && <img src={photo.preview} alt={`Photo ${number}`} className="h-full w-full object-cover" />}
    {photo.state === 'sending' && <span className="absolute inset-0 animate-pulse bg-white/40" aria-hidden="true" />}
    {(photo.state === 'lost' || photo.state === 'unreadable') && (
      <span className="absolute inset-x-0 bottom-0 bg-black/70 px-[6px] py-[4px] text-center text-[12px] text-white">
        {photo.state === 'lost' ? 'Didn’t send' : 'Can’t open'}
      </span>
    )}
    {!busy && (
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Take out photo ${number}`}
        className={clsx('absolute end-0 top-0 flex h-[36px] w-[36px] items-start justify-end p-[5px]', focusRing)}
      >
        <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-black/70 text-white">
          <svg width="9" height="9" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="M1 1L11 11M11 1L1 11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </span>
      </button>
    )}
  </li>
);

const Picked: FC<{
  data: PhotoPostsReady;
  picked: ReturnType<typeof usePickedPhotos>;
  tooMany: number;
  before: Said | null;
  pressed: boolean;
  problem: string | null;
  onAdd: (files: File[]) => void;
  onSaid: (said: Said) => void;
  onSend: (said: Said) => void;
}> = ({ data, picked, tooMany, before, pressed, problem, onAdd, onSaid, onSend }) => {
  const { photos } = picked;
  const [note, setNote] = useState(before?.note || '');
  const [about, setAbout] = useState(before?.about || '');
  // null: as they are, also when that is newer than what this page opened with
  const [ticked, setTicked] = useState<string[] | null>(before?.choices.channels || null);
  const channels = data.channels.filter((c) => (ticked ? ticked.includes(c.id) : c.chosen)).map((c) => c.id);
  const [everyDays, setEveryDays] = useState(before?.choices.everyDays ?? data.everyDays);
  const [askPeople, setAskPeople] = useState(before?.choices.askPeople ?? data.askPeople);
  const [askAll, setAskAll] = useState(before?.choices.askAll ?? data.askAll);
  const [wrong, setWrong] = useState<string | null>(null);
  const error = wrong || problem;
  const of = (state: PickedPhoto['state']) => photos.filter((p) => p.state === state).length;
  const [left, lost, unreadable, ready] = [of('sending'), of('lost'), of('unreadable'), of('ready')];

  const said = { note, about, choices: { channels, everyDays, askPeople, askAll } };
  useEffect(() => {
    onSaid(said);
  });

  const press = () => {
    setWrong(null);
    if (data.about && about.trim().length < 3) {
      setWrong('Tell us what your business does first, in a few words.');
      document.getElementById('photo-posts-about')?.focus();
      return;
    }
    if (!data.channels.some((c) => !c.why && channels.includes(c.id))) {
      setWrong('Choose at least one channel.');
      return;
    }
    if (lost) picked.again();
    onSend(said);
  };

  return (
    <DropPhotos onChosen={(files) => !pressed && onAdd(files)} testId="photo-posts-picked" className={clsx(panel, 'flex flex-col gap-[18px] p-[24px] mobile:p-[16px]')}>
      <div className="flex items-baseline justify-between gap-[12px]">
        <Heading focus>{count(photos.length, 'photo', 'photos')}</Heading>
        {!pressed && photos.length < data.most && (
          <ChoosePhotos onChosen={onAdd} className={clsx(textLink, 'text-[15px] font-[600]')} testId="photo-posts-more">
            Add more
          </ChoosePhotos>
        )}
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-[8px]">
        {photos.map((p, i) => (
          <Tile key={p.key} photo={p} number={i + 1} busy={pressed} onRemove={() => picked.remove([p.key])} />
        ))}
      </ul>
      {tooMany > 0 && <Notice>{`You can send ${data.most} photos at a time. We left out the last ${tooMany === 1 ? 'one' : tooMany}.`}</Notice>}
      {unreadable > 0 && (
        <Notice testId="photo-posts-unreadable">
          {`We can’t open ${count(unreadable, 'photo', 'photos')} here${ready + left ? ', so we’ll leave ' + (unreadable === 1 ? 'it' : 'them') + ' out' : ''}. iPhone HEIC photos open on your iPhone, or save them as JPEGs first.`}
        </Notice>
      )}
      <fieldset disabled={pressed} className="flex flex-col gap-[18px]">
        {data.about && (
          <label className="flex flex-col gap-[8px] text-[15px] font-[600]">
            {data.about.question}
            <input
              id="photo-posts-about"
              className={clsx(field, 'font-[400]')}
              maxLength={data.about.max}
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder="We fit kitchens and bathrooms around Hove"
            />
          </label>
        )}
        <textarea
          rows={2}
          aria-label="Anything to add?"
          className={field}
          maxLength={data.noteMax}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Anything to add? You can leave this empty."
          data-testid="photo-posts-note"
        />
        <Choices {...{ data, from: ticked || everyDays !== data.everyDays ? null : data.next, channels, setChannels: setTicked, everyDays, setEveryDays, askPeople, setAskPeople, askAll, setAskAll }} />
      </fieldset>
      {(error || (lost > 0 && !pressed)) && (
        <Problem>
          <PlanMessage text={error || `${count(lost, 'photo', 'photos')} didn’t send. Check your connection and press the button again.`} />
        </Problem>
      )}
      <div className="flex flex-col gap-[10px]">
        <button type="button" className={clsx(primary, 'w-full')} disabled={pressed || (!ready && !left && !lost)} onClick={press} data-testid="photo-posts-create">
          {pressed ? (left ? `Sending your photos: ${ready} of ${ready + left}` : 'One moment') : askAll ? 'Create my posts' : 'Create and schedule'}
        </button>
        <p className="text-center text-[14px] leading-[1.5] text-textItemBlur">
          {pressed && left
            ? 'You can use the rest of the app meanwhile. Keep this tab open.'
            : askAll
              ? 'You’ll read every post before it is scheduled.'
              : 'Nothing goes out before tomorrow, and you can undo it before then.'}
        </p>
      </div>
    </DropPhotos>
  );
};

const Photos: FC<{ post: PhotoBatchPost }> = ({ post }) => (
  <div className="relative h-[72px] w-[72px] shrink-0">
    <img src={post.photos[0]?.path} alt="" className="h-full w-full rounded-[12px] bg-newBgLineColor object-cover" />
    {post.photos.length > 1 && (
      <span className="absolute bottom-[4px] end-[4px] rounded-full bg-black/70 px-[7px] py-[1px] text-[12px] text-white">
        {count(post.photos.length, 'photo', 'photos')}
      </span>
    )}
  </div>
);

// Whole, not cut to a square: what the owner says yes to is what goes out.
const AllPhotos: FC<{ post: PhotoBatchPost }> = ({ post }) => (
  <ul className="flex flex-wrap gap-[8px]" data-testid="photo-posts-whole">
    {post.photos.map((p, i) => (
      <li key={p.id}>
        <a href={p.path} target="_blank" rel="noreferrer" className={clsx('block rounded-[12px]', focusRing)}>
          <img src={p.path} alt={`Photo ${i + 1}, open it full size`} className="max-h-[240px] w-auto max-w-full rounded-[12px] bg-newBgLineColor" />
        </a>
      </li>
    ))}
  </ul>
);

// The privacy policy and terms promise AI drafts are labelled. Example posts
// say what they are above the list.
const WrittenByAi: FC<{ batch: PhotoBatch }> = ({ batch }) =>
  batch.demo ? null : (
    <span className="text-[13px] font-[400] text-textItemBlur" data-testid="photo-posts-written-by-ai">
      Written by AI
    </span>
  );

const STATE: Partial<Record<PhotoBatchPost['channels'][number]['state'], string>> = {
  sent: 'Gone out',
  removed: 'Taken off your calendar',
  draft: 'Back in drafts',
};
// "Gone out", or "Gone out on Facebook" when that is so of only some
const stateOf = ({ channels }: PhotoBatchPost) => {
  const dated = channels.filter((c) => c.date);
  return Object.entries(STATE).flatMap(([state, said]) => {
    const these = dated.filter((c) => c.state === state);
    if (!these.length) return [];
    return these.length === dated.length ? said : `${said} ${state === 'sent' ? 'on' : 'for'} ${list([...new Set(these.map((c) => placeOf(c, channels)))])}`;
  });
};

// Every post in full, for each place it goes
const Words: FC<{ post: PhotoBatchPost }> = ({ post }) => (
  <ul className="mt-[10px] flex flex-col gap-[12px]">
    {post.channels.map((c) => (
      <li key={c.id} className="flex items-start gap-[10px]">
        <ChannelIcon {...c} />
        <div className="min-w-0 flex-1 text-[14px] leading-[1.5]">
          <span className="text-textItemBlur">
            {c.name}
            {c.date ? `, ${when(c.date)}` : ''}
            {STATE[c.state] ? `. ${STATE[c.state]}` : ''}
          </span>
          {c.text && <p className="whitespace-pre-line [overflow-wrap:anywhere]">{c.text}</p>}
          {c.problem && (
            <p>
              <PlanMessage text={`Not scheduled here. ${c.problem}`} />
            </p>
          )}
        </div>
      </li>
    ))}
  </ul>
);

// says so when a platform has words of its own, which only the full post shows
const readMore = (post: PhotoBatchPost) => {
  const places = [...new Set(post.channels.filter((c) => c.text).map((c) => platformName(c.identifier) || c.name))];
  const same = new Set(post.channels.map((c) => c.text).filter(Boolean)).size < 2;
  return same || places.length < 2 ? 'Read it in full' : `Read the words for ${list(places)}`;
};

// the places a post never got to, by why
const missedBy = (post: PhotoBatchPost) => {
  const why = new Map<string, string[]>();
  for (const c of post.channels.filter((x) => x.state === 'failed' && !x.date)) {
    why.set(c.problem || '', [...(why.get(c.problem || '') || []), placeOf(c, post.channels)]);
  }
  return [...why].map(([problem, places]) => `on ${list([...new Set(places)])}. ${problem}`.trim());
};

// told: what is said once above the list, for several posts
const Scheduled: FC<{ batch: PhotoBatch; post: PhotoBatchPost; told: string[] }> = ({ batch, post, told }) => {
  const { schedule } = usePhotoPostsActions();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = post.channels.filter((c) => c.date && c.state !== 'removed').sort((a, b) => a.date!.localeCompare(b.date!))[0] || post.channels[0];
  const missed = missedBy(post).filter((why) => !told.includes(why));
  // these were scheduled, and then didn't go out
  const broken = post.channels.filter((c) => c.state === 'failed' && c.date);
  // one we have no words for can only be added by hand
  const retry = post.channels.filter((c) => c.state === 'failed' && !c.date && c.text);
  const tryAgain = async () => {
    setBusy(true);
    setError(null);
    const answer = await schedule(batch.id, post.key);
    setBusy(false);
    const now = 'batch' in answer && answer.batch.posts.find((p) => p.key === post.key);
    setError('error' in answer ? answer.error : now ? missedBy(now).map((why) => `Still not scheduled ${why}`).join(' ') || null : null);
  };
  return (
    <li className="border-t border-newBorder p-[16px] first:border-t-0" data-testid="photo-posts-post">
      <div className="flex items-start gap-[14px]">
        <Photos post={post} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-[10px] text-[15px] font-[600]">
            <span>
              {[whenEach(post.channels), ...stateOf(post)].filter(Boolean).join('. ')}
            </span>
            <WrittenByAi batch={batch} />
          </p>
          {!open && <p className="line-clamp-2 text-[15px] leading-[1.45] [overflow-wrap:anywhere]">{shown?.text}</p>}
          {!open &&
            !error &&
            missed.map((why) => (
              <p key={why} className="mt-[4px] text-[14px]">
                <PlanMessage text={`Not scheduled ${why}`} />
              </p>
            ))}
          {error && (
            <p className="mt-[4px] text-[14px]" role="alert">
              <PlanMessage text={error} />
            </p>
          )}
          {broken.length > 0 && !open && (
            <p className="mt-[4px] text-[14px]">{`This didn’t go out on ${list(broken.map((c) => placeOf(c, post.channels)))}. Your calendar says why.`}</p>
          )}
          <div className="mt-[4px] flex flex-wrap gap-x-[16px] gap-y-[4px] text-[14px]">
            <button type="button" aria-expanded={open} className={textLink} onClick={() => setOpen(!open)}>
              {open ? 'Show less' : readMore(post)}
            </button>
            {retry.length > 0 && (
              <button type="button" className={textLink} disabled={busy} onClick={tryAgain} data-testid="photo-posts-retry">
                {busy ? 'One moment' : `Try ${list(retry.map((c) => placeOf(c, post.channels)))} again`}
              </button>
            )}
          </div>
        </div>
      </div>
      {open && (
        <div className="mt-[14px]">
          <AllPhotos post={post} />
          <Words post={post} />
        </div>
      )}
    </li>
  );
};

// said: the post above it waits for the same reason, so it isn't said again
const NeedsYou: FC<{ batch: PhotoBatch; post: PhotoBatchPost; said?: boolean }> = ({ batch, post, said }) => {
  const { start, schedule, leave } = usePhotoPostsActions();
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const question = post.held!.question;
  const act = async (call: () => Promise<{ batch: PhotoBatch } | { error: string }>) => {
    setBusy(true);
    setError(null);
    const answer = await call();
    setBusy(false);
    if ('error' in answer) setError(answer.error);
    // the calendar still wouldn't take it
    else setError(answer.batch.posts.find((p) => p.key === post.key && !question)?.held?.reason || null);
  };
  const answer = () =>
    start({
      media: post.photos,
      timezone: getTimezone(),
      note: words.trim(),
      replaces: { batch: batch.id, post: post.key },
    });
  // left out only as we had it already, or nearly: nothing more has to be said
  const optional = !!post.held!.unused;
  const written = post.channels.find((c) => c.text)?.text;
  return (
    <li className="flex flex-col gap-[12px] border-t border-newBorder p-[16px] first:border-t-0" data-testid="photo-posts-held">
      {!said && error !== post.held!.reason && (
        <p className="text-[15px] font-[600] leading-[1.45]">
          <PlanMessage text={post.held!.reason} />
        </p>
      )}
      <AllPhotos post={post} />
      {!question && written && (
        <div>
          <WrittenByAi batch={batch} />
          {open ? (
            <Words post={post} />
          ) : (
            <p className="line-clamp-3 text-[15px] leading-[1.45] [overflow-wrap:anywhere]">{written}</p>
          )}
          <button type="button" aria-expanded={open} className={clsx(textLink, 'mt-[4px] text-[14px]')} onClick={() => setOpen(!open)}>
            {open ? 'Show less' : readMore(post)}
          </button>
        </div>
      )}
      {question && (
        <input
          className={field}
          aria-label="Add a few words"
          placeholder="Add a few words"
          maxLength={500}
          value={words}
          disabled={busy}
          onChange={(e) => setWords(e.target.value)}
          data-testid="photo-posts-words"
        />
      )}
      {error && (
        <Problem>
          <PlanMessage text={error} />
        </Problem>
      )}
      <div className="flex items-center gap-[18px]">
        <button
          type="button"
          className={clsx(primary, '!min-h-[42px] !text-[15px]')}
          disabled={busy || (question && !optional && !words.trim())}
          onClick={() => act(() => (question ? answer() : schedule(batch.id, post.key)))}
          data-testid="photo-posts-schedule"
        >
          {busy ? 'One moment' : question ? 'Write my post' : 'Schedule'}
        </button>
        <button type="button" className={clsx(textLink, 'text-[15px]')} disabled={busy} onClick={() => act(() => leave(batch.id, post.key))} data-testid="photo-posts-leave">
          Leave it out
        </button>
      </div>
    </li>
  );
};

// A photo we left out for a reason that needs no answer
const NotUsed: FC<{ batch: PhotoBatch; post: PhotoBatchPost }> = ({ batch, post }) => {
  const [use, setUse] = useState(false);
  if (use) return <NeedsYou batch={batch} post={post} />;
  return (
    <li className="flex items-center gap-[14px] border-t border-newBorder p-[16px] first:border-t-0" data-testid="photo-posts-unused">
      <Photos post={post} />
      <div className="min-w-0 flex-1 text-[15px] leading-[1.45]">
        <p>{post.held!.reason}</p>
        <button type="button" className={clsx(textLink, 'mt-[4px] text-[14px]')} onClick={() => setUse(true)}>
          Use it anyway
        </button>
      </div>
    </li>
  );
};

type OnDone = (batch: PhotoBatch) => void;

// A photo the owner said more about, on its way: a batch of its own. Its
// scheduled posts go to onDone, as the list shows them among the others.
const SentAgain: FC<{ id: string; held: boolean; onDone?: OnDone }> = ({ id, held, onDone }) => {
  const { data } = usePhotoBatch(id);
  useEffect(() => {
    if (data) onDone?.(data);
  }, [data, onDone]);
  if (data?.state === 'undone') return null;
  if (data?.state === 'done') {
    return (
      <>
        {held && data.posts.filter((p) => p.held).map((p) => <NeedsYou key={p.key} batch={data} post={p} />)}
        {data.again.map((next) => (
          <SentAgain key={next} id={next} held={held} onDone={onDone} />
        ))}
      </>
    );
  }
  if (held !== (data?.state === 'failed')) return null;
  return (
    <li className="border-t border-newBorder p-[16px] text-[15px] first:border-t-0" role="status">
      {data?.state === 'failed' ? data.reason : 'Writing the one you told us about'}
    </li>
  );
};

// away from the Help button, which lies over the corner of a phone
const intoView = (question: HTMLElement | null) => question?.scrollIntoView?.({ block: 'center' });

const Done: FC<{ batch: PhotoBatch }> = ({ batch }) => {
  const { undo } = usePhotoPostsActions();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // with those the owner has answered a question about since
  const [later, setLater] = useState<Record<string, PhotoBatch>>({});
  const onDone = useCallback<OnDone>((answer) => setLater((all) => ({ ...all, [answer.id]: answer })), []);
  // only those still there: one can be undone somewhere else
  const answers = (ids: string[]): PhotoBatch[] => ids.flatMap((id) => (later[id]?.state === 'done' ? [later[id], ...answers(later[id].again)] : []));
  const all = [batch, ...answers(batch.again)];
  // in the order they go out
  const scheduled = all
    .flatMap((b) => b.posts.filter((p) => !p.held).map((post) => ({ batch: b, post })))
    .sort((a, b) => firstDate(a.post).localeCompare(firstDate(b.post)));
  const everyone = scheduled.map(({ post }) => post);
  const loose = (text: string) => text.toLowerCase().replace(/[\s'’]+/g, '');
  const words = loose(all.flatMap((b) => b.posts.flatMap((p) => p.channels.map((c) => c.text))).join(' '));
  const unsaid = batch.unsaid.filter((word) => !words.includes(loose(word)));
  const held = batch.posts.filter((p) => p.held && !p.held.unused);
  const unused = batch.posts.filter((p) => p.held?.unused);
  const waiting = everyone.filter((p) => p.channels.some((c) => c.state === 'scheduled'));
  // also those the owner has answered, which come back written
  const asked = all.flatMap((b) => b.posts.filter((p) => p.held && !p.held.unused));
  // for certain: one that has gone out may repeat, and an answer still loading may be scheduled
  const noneYet = !everyone.length && !batch.again.length && asked.length > 0;
  const leaveAll = noneYet && asked.length > 1;
  // what they were asked is no longer what it would do
  useEffect(() => setSure(false), [leaveAll]);
  const { data: usual } = usePhotoPosts();
  const on = everyone.flatMap((p) => p.channels.filter((c) => c.date && c.state !== 'removed'));
  const places = placesOf(on, [...(usual?.on ? usual.channels : []), ...on]);
  const sent = everyone.filter((p) => p.channels.some((c) => c.state === 'sent'));
  const missed = everyone.flatMap(missedBy);
  const told = [...new Set(missed.filter((why, i) => missed.indexOf(why) !== i))];
  const undoAll = async () => {
    setBusy(true);
    setError(null);
    const answer = await undo(batch.id);
    setBusy(false);
    if ('error' in answer) setError(answer.error);
  };
  return (
    <>
      <div className="flex flex-col gap-[6px]" role="status">
        <Heading focus>
          {waiting.length
            ? count(waiting.length, 'post is scheduled', 'posts are scheduled')
            : sent.length
              ? count(sent.length, 'post has gone out', 'posts have gone out')
              : everyone.length
                ? 'Nothing is scheduled now'
                : batch.replaces
                  ? 'This one isn’t scheduled yet'
                  : !asked.length
                    ? 'Nothing is scheduled yet'
                    : asked.every((p) => p.held!.question)
                      ? count(asked.length, 'post needs a quick answer', 'posts need a quick answer')
                      : count(asked.length, 'post needs a quick look', 'posts need a quick look')}
        </Heading>
        {noneYet && !batch.replaces && <p className="text-[16px] text-textItemBlur">Nothing is scheduled yet.</p>}
        {places && <p className="text-[16px] text-textItemBlur [overflow-wrap:anywhere]">{`On ${places}`}</p>}
      </div>
      {unsaid.length > 0 && (
        <Notice testId="photo-posts-unsaid">
          {`None of these posts mentions ${list(unsaid.map((word) => `“${word}”`), 'or')}, which was in your note. If one should, ${
            waiting.length ? 'change it in your calendar' : 'you can change it in your calendar once it’s scheduled'
          }.`}
        </Notice>
      )}
      {batch.demo && <SandboxNotice text="Example posts. No AI looked at these photos, and nothing is published." />}
      {(held.length > 0 || batch.again.length > 0) && (
        <section className="flex flex-col gap-[10px] [&:not(:has(li))]:hidden" data-testid="photo-posts-needs-you">
          <h2 className="text-[18px] font-[600]">Needs you</h2>
          <ul className={panel}>
            {held.map((p, i) => (
              <NeedsYou key={p.key} batch={batch} post={p} said={p.held!.reason === held[i - 1]?.held!.reason} />
            ))}
            {batch.again.map((id) => (
              <SentAgain key={id} id={id} held={true} />
            ))}
          </ul>
        </section>
      )}
      {told.length > 0 && (
        <Notice testId="photo-posts-missed">
          {told.map((why) => (
            <p key={why}>
              <PlanMessage text={`${count(missed.filter((w) => w === why).length, 'post isn’t', 'posts aren’t')} scheduled ${why}`} />
            </p>
          ))}
        </Notice>
      )}
      {(scheduled.length > 0 || batch.again.length > 0) && (
        <ul className={clsx(panel, '[&:not(:has(li))]:hidden')} data-testid="photo-posts-scheduled">
          {scheduled.map(({ batch: from, post }) => (
            <Scheduled key={`${from.id} ${post.key}`} batch={from} post={post} told={told} />
          ))}
          {batch.again.map((id) => (
            <SentAgain key={id} id={id} held={false} onDone={onDone} />
          ))}
        </ul>
      )}
      {unused.length > 0 && (
        <section className="flex flex-col gap-[10px]">
          <h2 className="text-[18px] font-[600]">Not used</h2>
          <ul className={panel}>
            {unused.map((p) => (
              <NotUsed key={p.key} batch={batch} post={p} />
            ))}
          </ul>
        </section>
      )}
      {error && <Problem>{error}</Problem>}
      <div className="flex flex-wrap items-center justify-between gap-[16px] text-[15px]">
        {waiting.length > 0 ? (
          // the list shows what is still to go out, where today's page is empty
          <Link href="/launches?display=list" className={textLink}>
            Change one in your calendar
          </Link>
        ) : (
          <span />
        )}
        {(waiting.length > 0 || batch.again.length > 0 || leaveAll) &&
          (sure ? (
            <span ref={intoView} className="flex flex-wrap items-center gap-[16px]">
              {leaveAll ? 'Leave out all of these?' : 'Take them all off your calendar?'}
              <button type="button" className={clsx(textLink, 'font-[600]')} disabled={busy} onClick={undoAll} data-testid="photo-posts-undo-yes">
                {busy ? (leaveAll ? 'One moment' : 'Undoing') : leaveAll ? 'Yes, leave them out' : 'Yes, undo all'}
              </button>
              <button type="button" className={textLink} disabled={busy} onClick={() => setSure(false)}>
                Keep them
              </button>
            </span>
          ) : (
            <button type="button" className={clsx(textLink, 'font-[600]')} onClick={() => setSure(true)} data-testid="photo-posts-undo">
              {leaveAll ? 'Leave them all out' : 'Undo all'}
            </button>
          ))}
      </div>
    </>
  );
};

const Batch: FC<{ id: string; picked: PickedPhoto[]; onAgain: () => void; onNew: (files: File[]) => void }> = ({ id, picked, onAgain, onNew }) => {
  const { data: batch, error, mutate } = usePhotoBatch(id);
  const { undo } = usePhotoPostsActions();
  const [stopping, setStopping] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stop = async () => {
    setStopping(true);
    const answer = await undo(id);
    setStopping(false);
    setProblem('error' in answer ? answer.error : null);
  };
  if (error instanceof BusinessSwitchedError) return <Switched />;
  if (!batch) {
    return error ? (
      <Notice>
        We couldn’t load these posts.{' '}
        <button type="button" className={textLink} onClick={() => mutate()}>
          Try again
        </button>
      </Notice>
    ) : (
      <Loading />
    );
  }
  const more = (
    <ChoosePhotos onChosen={onNew} className={clsx(primary, 'self-start')} testId="photo-posts-new">
      {batch.state === 'done' ? 'Choose more photos' : 'Choose photos'}
    </ChoosePhotos>
  );
  if (batch.state === 'writing') {
    return (
      <div className="flex flex-col items-center gap-[14px] py-[48px] text-center" data-testid="photo-posts-writing" role="status">
        <Heading focus>Writing your posts</Heading>
        <p className="max-w-[420px] text-[16px] leading-[1.5]">Back to work. You can close this page, and the bell tells you when they’re ready.</p>
        <div className="flex max-w-[420px] flex-wrap justify-center gap-[8px] motion-safe:animate-pulse" aria-hidden="true">
          {Array.from({ length: Math.min(batch.photos, 10) }, (_, i) => (
            <span key={i} className="h-[56px] w-[56px] overflow-hidden rounded-[12px] bg-newBgLineColor">
              {picked[i]?.preview && <img src={picked[i].preview!} alt="" className="h-full w-full object-cover" />}
            </span>
          ))}
        </div>
        {problem && <Problem>{problem}</Problem>}
        <button type="button" className={clsx(textLink, 'mt-[10px] text-[15px]')} disabled={stopping} onClick={stop} data-testid="photo-posts-stop">
          Stop, and schedule nothing
        </button>
      </div>
    );
  }
  if (batch.state === 'failed') {
    return (
      <>
        <Heading focus>That didn’t work</Heading>
        <Problem>{batch.reason}</Problem>
        {picked.length ? (
          <button type="button" className={clsx(primary, 'self-start')} onClick={onAgain} data-testid="photo-posts-again">
            Try again
          </button>
        ) : (
          more
        )}
      </>
    );
  }
  if (batch.state === 'undone') {
    return (
      <>
        <Heading focus>Undone</Heading>
        <p className="text-[16px] leading-[1.5]" role="status" data-testid="photo-posts-undone">
          {batch.still
            ? `${count(batch.still, 'post is', 'posts are')} still on your calendar.`
            : batch.gone
              ? `${count(batch.gone, 'post had', 'posts had')} already gone out. The rest are off your calendar.`
              : 'Nothing from these photos will go out.'}
        </p>
        {problem && <Problem>{problem}</Problem>}
        {batch.still ? (
          <button type="button" className={clsx(primary, 'self-start')} disabled={stopping} onClick={stop} data-testid="photo-posts-undo-rest">
            {stopping ? 'Undoing' : 'Undo all'}
          </button>
        ) : (
          more
        )}
      </>
    );
  }
  return (
    <>
      <Done key={id} batch={batch} />
      {more}
    </>
  );
};

const Recent: FC<{ batches: PhotoBatchSummary[]; onOpen: (id: string) => void }> = ({ batches, onOpen }) => (
  <section className="flex flex-col gap-[10px]">
    <h2 className="text-[18px] font-[600]">Your last photos</h2>
    <ul className={panel}>
      {batches.map((b) => {
        const said = {
          writing: 'Writing the posts',
          failed: 'Nothing was scheduled',
          undone: 'Undone',
          done: [b.posts ? count(b.posts, 'post', 'posts') : '', b.needsYou ? `${b.needsYou} ${b.needsYou === 1 ? 'needs' : 'need'} you` : ''].filter(Boolean).join(', ') || 'Nothing left to schedule',
        }[b.state];
        return (
          <li key={b.id} className="border-t border-newBorder first:border-t-0">
            <button type="button" onClick={() => onOpen(b.id)} className={clsx('flex w-full items-baseline justify-between gap-[12px] rounded-[20px] px-[16px] py-[14px] text-start text-[15px]', focusRing)}>
              <span>
                <span className="font-[600]">{count(b.photos, 'photo', 'photos')}</span>
                <span className="block text-textItemBlur">{said}</span>
              </span>
              <span className="shrink-0 text-textItemBlur">{newDayjs(b.startedAt).format('DD/MM/YYYY, HH:mm')}</span>
            </button>
          </li>
        );
      })}
    </ul>
  </section>
);

const Loading: FC = () => <div className="h-[220px] animate-pulse rounded-[20px] bg-newBgLineColor" aria-busy="true" aria-label="Loading" />;

const Switched: FC = () => (
  <Notice tone="attention">
    You’ve switched to another business.{' '}
    <button type="button" className={textLink} onClick={() => profileNavigation.reload()}>
      Reload this page
    </button>
  </Notice>
);

const Flow: FC<{ data: PhotoPostsReady }> = ({ data }) => {
  const router = useRouter();
  const batch = useSearchParams().get('batch');
  const picked = usePickedPhotos(data.most);
  const { add, photos, putBack, remove, whenSent } = picked;
  const { start } = usePhotoPostsActions();
  const toaster = useToaster();
  const [tooMany, setTooMany] = useState(0);
  const [sent, setSent] = useState<Sent | null>(null);
  // kept with the photos when the owner opens earlier posts and comes back,
  // and gone with them: other photos start with an empty note
  const typed = useRef<Said | null>(null);
  useEffect(() => {
    if (photos.length) return;
    typed.current = null;
    setSent((now) => (now?.id === '' ? null : now));
  }, [photos.length]);
  const [sending, setSending] = useState(() => photosOnTheirWay(data.organizationId));
  // sent before the owner went to another page, and came back
  const [away, setAway] = useState(!!sending);
  const [problem, setProblem] = useState<string | null>(null);
  const pressedFor = useRef<string[]>([]);
  // chosen on the calendar
  useEffect(() => {
    const files = takePhotos();
    if (files.length) setTooMany(add(files));
  }, [add]);
  const open = (id: string | null) => router.push(id ? `/photo-posts?batch=${id}` : '/photo-posts');
  const started = useRef((now: Sent) => {
    typed.current = null;
    setSent(now);
    router.replace(`/photo-posts?batch=${now.id}`);
  });
  const send = (said: Said) => {
    // the press is for these: more can be chosen under earlier posts meanwhile
    const pressed = photos.map((p) => p.key);
    pressedFor.current = pressed;
    const outcome = async (): Promise<Sent> => {
      const all = await whenSent(pressed);
      const media = all.flatMap((p) => (p.media ? [p.media] : []));
      if (!media.length || all.some((p) => p.state === 'lost')) return { ...said, id: '', photos: all, error: '' };
      const answer = await start({
        media,
        timezone: getTimezone(),
        ...(said.note.trim() ? { note: said.note.trim() } : {}),
        ...(data.about ? { about: said.about.trim() } : {}),
        ...said.choices,
      });
      if ('error' in answer) return { ...said, id: '', photos: all, error: answer.error };
      return { ...said, id: answer.batch.id, photos: all.filter((p) => p.state === 'unreadable' || answer.sent.includes(p.media?.id || '')) };
    };
    setProblem(null);
    setSending(
      sendPhotos(data.organizationId, outcome(), ({ id }) =>
        id
          ? toaster.show('Your photos are in. The bell tells you when your posts are ready.')
          : toaster.show('Your photos haven’t been sent. Open “Photo posts” to try again.', 'warning')
      )
    );
  };
  useEffect(() => {
    if (!sending) return;
    // while posts are open this waits, as on any other page of the app
    if (batch) {
      setAway(true);
      return;
    }
    let here = true;
    sending.shown = true;
    void sending.outcome.then((now) => {
      if (!here) return;
      photosArrived();
      setSending(null);
      setAway(false);
      if (now.id) {
        // sent: they wait here only until the batch opens
        started.current(now);
        return;
      }
      setProblem(now.error || null);
      if (away) {
        setSent(now);
        setTooMany(putBack(now.photos));
      }
    });
    return () => {
      here = false;
      sending.shown = false;
    };
  }, [sending, batch, away, putBack]);
  // once their batch is open they are no longer here to be sent again
  useEffect(() => {
    if (sent && sent.id === batch) remove(sent.photos.map((p) => p.key));
  }, [batch, remove, sent]);

  if (batch) {
    // chosen after a try whose answer was lost, so not among those it sent
    const rest = sent?.id === batch ? photos.filter((p) => !sent.photos.some((s) => s.key === p.key)).length : 0;
    return (
      <>
        {rest > 0 && (
          <Notice testId="photo-posts-rest">
            {`${count(rest, 'photo hasn’t', 'photos haven’t')} been sent yet. `}
            <button type="button" className={textLink} onClick={() => open(null)}>
              See {rest === 1 ? 'it' : 'them'}
            </button>
          </Notice>
        )}
        <Batch
          id={batch}
          // given back while others are being sent, they could push those out
          picked={sent?.id === batch && !sending ? sent.photos : []}
          onAgain={() => {
            setTooMany(putBack(sent!.photos));
            // no longer a batch, only what was typed
            typed.current = null;
            setSent({ ...sent!, id: '' });
            open(null);
          }}
          onNew={(files) => {
            setSent(null);
            setTooMany(add(files));
            open(null);
          }}
        />
      </>
    );
  }
  if (!data.channels.some((c) => !c.why)) {
    return (
      <section className={clsx(panel, 'flex flex-col items-start gap-[12px] p-[24px] mobile:p-[16px]')} data-testid="photo-posts-no-channel">
        <Heading>Turn your photos into posts</Heading>
        <p className="text-[16px] leading-[1.5]">
          {data.channels.length
            ? 'None of your channels can take these posts now. Connect one again, or add another.'
            : 'Connect a channel first, so your posts have somewhere to go.'}
        </p>
        <Link href="/launches" className={primary}>
          Open your channels
        </Link>
      </section>
    );
  }
  if (away) {
    // chosen since the press, and only on this page
    const rest = photos.filter((p) => !pressedFor.current.includes(p.key)).length;
    return (
      <div className="flex flex-col items-center gap-[14px] py-[48px] text-center" data-testid="photo-posts-sending" role="status">
        <Heading focus>Sending your photos</Heading>
        <p className="max-w-[420px] text-[16px] leading-[1.5]">
          {rest
            ? `Stay on this page. ${count(rest, 'photo you added since hasn’t', 'photos you added since haven’t')} been sent yet.`
            : 'You can use the rest of the app meanwhile. Keep this tab open.'}
        </p>
      </div>
    );
  }
  return (
    <>
      {data.demo && <SandboxNotice text="Example posts only: no AI is connected, and nothing is published." />}
      {photos.length ? (
        <Picked
          data={data}
          picked={picked}
          tooMany={tooMany}
          before={typed.current || (sent?.id === '' ? sent : null)}
          pressed={!!sending}
          problem={problem}
          onAdd={(files) => setTooMany(add(files))}
          onSaid={(said) => {
            typed.current = said;
          }}
          onSend={send}
        />
      ) : (
        <>
          <StartCard onChosen={(files) => setTooMany(add(files))} />
          {data.batches.length > 0 && <Recent batches={data.batches} onOpen={open} />}
        </>
      )}
    </>
  );
};

export const PhotoPostsPage: FC = () => {
  const { data, error, mutate } = usePhotoPosts();
  return (
    <Shell>
      {error instanceof BusinessSwitchedError ? (
        <Switched />
      ) : data?.on ? (
        <Flow key={data.organizationId} data={data} />
      ) : data ? (
        <Notice>This isn’t switched on yet. You can post your photos from the calendar.</Notice>
      ) : error ? (
        <Notice>
          We couldn’t load this page.{' '}
          <button type="button" className={textLink} onClick={() => mutate()}>
            Try again
          </button>
        </Notice>
      ) : (
        <Loading />
      )}
      {/* room to scroll the last button above Help */}
      <div className="hidden h-[64px] shrink-0 mobile:block" aria-hidden="true" />
    </Shell>
  );
};
