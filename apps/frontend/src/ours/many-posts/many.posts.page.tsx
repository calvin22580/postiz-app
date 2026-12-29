'use client';
// OURS: many posts at once: paste a list or add a spreadsheet, look every
// post through, then schedule them all into the next free times. That last
// press shows them all by day, and "Yes, schedule them" there is the owner's
// yes. A post that can't go as it is says why and waits, and "Undo all" takes
// the others back.
import { ChangeEvent, DragEvent, FC, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import Link from 'next/link';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { PLATFORMS } from '@gitroom/frontend/ours/captions/caption.card';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { Notice } from '@gitroom/frontend/ours/plans/plan.ui';
import { BusinessSwitchedError, profileNavigation } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { isSandboxChannel, SandboxChannelName } from '@gitroom/frontend/ours/sandbox/sandbox.markers';
import { SandboxNotice } from '@gitroom/frontend/ours/sandbox/sandbox.notice';
import { BoardChoice, ChannelIcon, PostCard, Thumb } from '@gitroom/frontend/ours/many-posts/many.posts.card';
import {
  doubts,
  isCells,
  namesDay,
  quoted,
  ReadError,
  ReadList,
  readCells,
  readFile,
  readPieces,
  Split,
  splitsOf,
} from '@gitroom/frontend/ours/many-posts/many.posts.read';
import {
  ManyPostsChannel,
  ManyPostsReady,
  useChecks,
  useFreeTimes,
  useManyPosts,
  usePictures,
  useSaving,
} from '@gitroom/frontend/ours/many-posts/many.posts.hooks';
import { holdPage } from '@gitroom/frontend/ours/editor/signed.out';
import { alreadyThere, channelName, isMonthFirst, isOwnTwin, isToCome, look, photosFor, placesFor, placesOf, repeatsOf, saysDay, spread, when } from '@gitroom/frontend/ours/many-posts/many.posts.look';
import {
  changeRow,
  Goes,
  goesAt,
  isOut,
  Kind,
  Row,
  rowOf,
  setManyPosts,
  startAfresh,
  useManyPostsStore,
} from '@gitroom/frontend/ours/many-posts/many.posts.store';
import { platformForProvider } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';

const EVERY: Record<number, string> = {
  0: 'At every free time',
  1: 'A post a day',
  2: 'A post every other day',
  7: 'A post a week',
};
const SPLITS: Record<Split, string> = {
  days: 'at each day',
  dashes: 'at each line of dashes',
  numbers: 'at each number',
  gaps: 'at each blank line',
  lines: 'at each new line',
  one: 'nowhere, it’s one post',
};

const primary = clsx(
  'flex min-h-[48px] items-center justify-center rounded-full bg-btnPrimary px-[24px] py-[10px] text-[16px] font-[600] text-white disabled:opacity-60',
  focusRing
);
const textLink = clsx('rounded-[4px] underline underline-offset-4 disabled:opacity-60', focusRing);
const box = 'mt-[2px] h-[18px] w-[18px] shrink-0 accent-btnPrimary';
const panel = 'rounded-[20px] border border-newBorder bg-newBgColorInner';

const count = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const list = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
const platformName = (identifier: string) => {
  const platform = platformForProvider(identifier);
  return platform ? PLATFORMS[platform.key].label : isSandboxChannel(identifier) ? 'the Sandbox' : '';
};
const today = () => newDayjs().format('YYYY-MM-DD');

// The other pages' Shell scrolls by itself, which would hold the look-through's
// bar at the end of the list. Here the window scrolls.
const Shell: FC<{ children: ReactNode }> = ({ children }) => (
  <div className="min-w-0 flex-1 bg-newBgColorInner p-[40px] mobile:p-[16px]">
    {/* the app's frame would otherwise hold the bar at the end of the list */}
    <style>{`.blurMe {overflow: clip !important;}`}</style>
    <div className="mx-auto flex max-w-[820px] flex-col gap-[28px]">{children}</div>
  </div>
);

const Heading: FC<{ children: ReactNode; focus?: boolean }> = ({ children, focus }) => {
  const ref = useRef<HTMLHeadingElement>(null);
  // a new step is read out, and Tab carries on from it
  useEffect(() => {
    if (focus) ref.current?.focus({ preventScroll: true });
  }, [focus]);
  return (
    <h1 ref={ref} tabIndex={-1} className="k-display text-[30px] leading-[1.15] outline-none mobile:text-[25px]">
      {children}
    </h1>
  );
};

const ChooseFiles: FC<{
  accept: string;
  multiple?: boolean;
  onChosen: (files: File[]) => void;
  className?: string;
  children: ReactNode;
  testId: string;
}> = ({ accept, multiple, onChosen, className = textLink, children, testId }) => {
  const input = useRef<HTMLInputElement>(null);
  const chosen = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length) onChosen(files);
  };
  return (
    <>
      <input ref={input} type="file" multiple={multiple} accept={accept} className="hidden" aria-hidden="true" tabIndex={-1} data-testid={`${testId}-input`} onChange={chosen} />
      <button type="button" className={className} data-testid={testId} onClick={() => input.current?.click()}>
        {children}
      </button>
    </>
  );
};

const holdsFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
const DropFiles: FC<{ onChosen: (files: File[]) => void; className?: string; children: ReactNode; testId?: string }> = ({
  onChosen,
  className,
  children,
  testId,
}) => {
  const [over, setOver] = useState(false);
  return (
    <section
      data-testid={testId}
      className={clsx(className, over && 'ring-2 ring-btnPrimary ring-offset-2 ring-offset-newBgColorInner')}
      onDragOver={(e) => {
        if (!holdsFiles(e)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!holdsFiles(e)) return;
        e.preventDefault();
        setOver(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) onChosen(files);
      }}
    >
      {children}
    </section>
  );
};

// ------------------------------------------------------------------ start

const downloadExample = (channels: ManyPostsChannel[]) => {
  const date = newDayjs().add(14, 'day').format(isMonthFirst() ? 'MM/DD/YYYY' : 'DD/MM/YYYY');
  const channel = (channels.find((c) => !c.why)?.name || '').replace(/"/g, '""');
  const lines = [
    'Post,Photo,Date,Time,Channels',
    '"Write your first post here.\nA post can have more than one line.",van.jpg,,,',
    '"Leave the date empty, and the post takes your next free time.",,,,',
    `"Or say when and where it goes out.",,${date},09:30,"${channel}"`,
  ];
  // the first character tells Excel which letters these are
  const url = URL.createObjectURL(new Blob([`\uFEFF${lines.join('\r\n')}\r\n`], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'my-posts.csv';
  link.click();
  URL.revokeObjectURL(url);
};

const Start: FC<{ data: ManyPostsReady }> = ({ data }) => {
  const { pasted, rows } = useManyPostsStore();
  const [chosen, setChosen] = useState<Split | null>(null);
  const [error, setError] = useState('');
  // a file with posts in several sheets, and those the owner wants
  const [sheeted, setSheeted] = useState<{ file: File; names: string[]; chosen: string[] } | null>(null);
  const { collect, put } = usePictures();
  const cellsPasted = isCells(pasted);
  const splits = useMemo(() => (cellsPasted ? [] : splitsOf(pasted)), [pasted, cellsPasted]);
  const split = chosen && splits.includes(chosen) ? chosen : splits[0];
  const read = useMemo((): ReadList | { error: string } => {
    try {
      if (cellsPasted) return readCells(pasted, isMonthFirst(), today());
      return split ? readPieces(pasted, split, isMonthFirst(), today()) : { posts: [], unused: [] };
    } catch (e) {
      return { error: e instanceof ReadError ? e.message : 'We couldn’t read this. Paste it again, one post after another.' };
    }
  }, [pasted, cellsPasted, split]);
  const found = 'posts' in read ? read.posts.length : 0;

  const lookThrough = ({ posts, unused, sheets = [], said = [], checks = [], isSheet = false, hidden = 0, crossed = 0, empty = [] }: ReadList) => {
    if (!posts.length) {
      setError('There are no posts in this file.');
      return;
    }
    const next = posts.slice(0, data.most).map((post) => {
      const { ids, unknown } = placesOf(post.channels, data.channels);
      return rowOf(post, ids, unknown);
    });
    // what the calendar has of the list before stays known, for "Undo all"
    const out = rows.filter(isOut).map((r) => ({ ...r, dropped: true }));
    setManyPosts({ step: 'look', rows: [...out, ...next], unused, sheets, said, checks, isSheet, hidden, crossed, empty, left: posts.length - next.length, stopped: '' });
    for (const row of next) {
      for (const picture of row.pictures) {
        if (/^https?:\/\//i.test(picture.name)) void put(picture.key, collect(picture.name));
      }
    }
  };
  // the file being read, until another is chosen or the owner goes back to the list
  const reading = useRef<File[] | null>(null);
  useEffect(() => () => {
    reading.current = null;
  }, []);
  const open = async (files: File[], chosen?: string[]) => {
    reading.current = files;
    setError('');
    if (files.every((f) => f.type.startsWith('image/'))) {
      setError('Start with your words. You can add the photos in the next step.');
      return;
    }
    try {
      const file = files.find((f) => !f.type.startsWith('image/'))!;
      const answer = await readFile(file, isMonthFirst(), today(), chosen);
      if (reading.current !== files) return;
      if (!chosen) setSheeted('choose' in answer ? { file, names: answer.choose, chosen: [] } : null);
      if ('choose' in answer) return;
      if ('text' in answer) setManyPosts({ pasted: answer.text });
      else lookThrough(answer);
    } catch (e) {
      if (reading.current !== files) return;
      setError(e instanceof ReadError ? e.message : 'We couldn’t open this file. Copy the posts and paste them here instead.');
    }
  };

  return (
    <DropFiles onChosen={(files) => void open(files)} testId="many-posts-start" className={clsx(panel, 'flex flex-col gap-[18px] p-[28px] mobile:p-[16px]')}>
      <div className="flex flex-col gap-[8px]">
        <Heading>Add many posts at once</Heading>
        <p className="text-[16px] leading-[1.5]">Paste your posts, or add a spreadsheet. You see every post before anything is scheduled.</p>
      </div>
      <textarea
        rows={9}
        aria-label="Your posts"
        placeholder={'Our winter opening hours start on Monday.\n\nMeet Sam, who joined the team this week.'}
        className={clsx(
          'w-full resize-y rounded-[14px] border border-newBorder bg-newBgColorInner px-[14px] py-[12px] text-[16px] leading-[1.5] text-textColor placeholder:text-textItemBlur',
          focusRing
        )}
        value={pasted}
        onChange={(e) => {
          setError('');
          setSheeted(null);
          setManyPosts({ pasted: e.target.value });
        }}
        data-testid="many-posts-paste"
      />
      {found > 0 && !cellsPasted && splits.length > 1 && (
        <label className="flex flex-wrap items-center gap-x-[10px] gap-y-[6px] text-[15px]">
          Split into posts
          <select
            className={clsx('min-h-[40px] max-w-full rounded-[10px] border border-newBorder bg-newBgColorInner px-[10px] text-[15px]', focusRing)}
            value={split}
            onChange={(e) => setChosen(e.target.value as Split)}
            data-testid="many-posts-split"
          >
            {splits.map((s) => (
              <option key={s} value={s}>
                {SPLITS[s]}
              </option>
            ))}
          </select>
        </label>
      )}
      {sheeted && (
        <fieldset className="flex flex-col gap-[10px] rounded-[14px] border border-newBorder p-[16px] text-[15px]" data-testid="many-posts-which-sheets">
          <legend className="px-[6px] font-[600]">Which sheets should go out?</legend>
          {sheeted.names.map((name) => (
            <label key={name} className="flex items-start gap-[10px] [overflow-wrap:anywhere]">
              <input
                type="checkbox"
                className={box}
                checked={sheeted.chosen.includes(name)}
                onChange={(e) => setSheeted({ ...sheeted, chosen: sheeted.names.filter((n) => (n === name ? e.target.checked : sheeted.chosen.includes(n))) })}
              />
              {name}
            </label>
          ))}
          <button
            type="button"
            className={clsx(primary, 'mt-[6px] self-start mobile:w-full')}
            disabled={!sheeted.chosen.length}
            onClick={() => void open([sheeted.file], sheeted.chosen)}
            data-testid="many-posts-use-sheets"
          >
            Look through these posts
          </button>
        </fieldset>
      )}
      {(error || 'error' in read) && (
        <Notice tone="attention" testId="many-posts-problem">
          {error || ('error' in read ? read.error : '')}
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-x-[20px] gap-y-[14px] text-[15px]">
        {pasted.trim() ? (
          <button
            type="button"
            className={clsx(primary, 'mobile:w-full')}
            disabled={!found}
            onClick={() => 'posts' in read && lookThrough(read)}
            data-testid="many-posts-look"
          >
            {found ? `Look through ${count(found, 'post', 'posts')}` : 'Look through your posts'}
          </button>
        ) : (
          <ChooseFiles accept=".csv,.tsv,.txt,.xlsx" onChosen={(files) => void open(files)} className={clsx(primary, 'mobile:w-full')} testId="many-posts-file">
            Choose a spreadsheet
          </ChooseFiles>
        )}
        <button type="button" className={textLink} onClick={() => downloadExample(data.channels)} data-testid="many-posts-example">
          Download an example spreadsheet
        </button>
        {rows.some((r) => !r.dropped) && (
          <button type="button" className={textLink} onClick={() => setManyPosts({ step: 'look' })} data-testid="many-posts-back-to-list">
            Back to your list
          </button>
        )}
      </div>
    </DropFiles>
  );
};

// ----------------------------------------------------------- look through

const Choices: FC<{ data: ManyPostsReady; main: string[] }> = ({ data, main }) => {
  const every = useManyPostsStore((s) => s.every);
  const [open, setOpen] = useState(!main.length);
  const chosen = data.channels.filter((c) => main.includes(c.id));
  return (
    <div className={clsx(panel, 'flex flex-col gap-[14px] p-[16px]')}>
      <div className="flex items-center gap-[10px]">
        <div className="flex shrink-0 gap-[6px]">
          {chosen.slice(0, 5).map((c) => (
            <ChannelIcon key={c.id} {...c} />
          ))}
        </div>
        <span className="min-w-0 flex-1 text-[15px] leading-[1.4]" data-testid="many-posts-summary">
          {chosen.length ? `${EVERY[every]}, from tomorrow` : 'Choose where your posts go'}
          {/* the same icon twice says nothing of which page it is */}
          {chosen.length > 1 && <span className="block text-[14px] text-textItemBlur [overflow-wrap:anywhere]" data-testid="many-posts-names">{list(chosen.map(channelName))}</span>}
        </span>
        <button type="button" aria-expanded={open} className={clsx(textLink, 'text-[15px] font-[600]')} data-testid="many-posts-change" onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Change'}
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-[18px] border-t border-newBorder pt-[16px] text-[15px]" data-testid="many-posts-choices">
          <fieldset className="flex flex-col gap-[10px]">
            <legend className="mb-[8px] font-[600]">Where</legend>
            {data.channels.map((c) => (
              <label key={c.id} className={clsx('flex items-start gap-[10px]', c.why && 'opacity-60')}>
                <input
                  type="checkbox"
                  className={box}
                  disabled={!!c.why}
                  checked={main.includes(c.id)}
                  onChange={(e) => setManyPosts({ channels: e.target.checked ? [...main, c.id] : main.filter((id) => id !== c.id) })}
                />
                <ChannelIcon {...c} />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <SandboxChannelName name={channelName(c)} identifier={c.identifier} />
                  {c.why && <span className="block text-[13px]">{c.why}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset className="flex flex-col gap-[10px]">
            <legend className="mb-[8px] font-[600]">How often</legend>
            {Object.entries(EVERY).map(([days, label]) => (
              <label key={days} className="flex items-start gap-[10px]">
                <input type="radio" name="many-posts-every" className={box} checked={every === Number(days)} onChange={() => setManyPosts({ every: Number(days) })} />
                {label}
              </label>
            ))}
            <p className="text-[13px] text-textItemBlur">Posts with their own date keep it.</p>
          </fieldset>
        </div>
      )}
    </div>
  );
};

// What of the list isn't among the posts, for the owner to know
const leftOut = ({ left, unused, said, hidden, crossed, empty, sheets }: ReturnType<typeof useManyPostsStore.getState>, most: number) =>
  Object.entries({
    left: left > 0 && `You can add ${most} posts at a time. We left out the last ${left === 1 ? 'one' : left}.`,
    unused: unused.length > 0 && `We didn’t use ${unused.length === 1 ? 'this column' : 'these columns'}: ${unused.join(', ')}.`,
    said: said.length > 0 && `We left out ${said.map((s) => `“${s}”`).join(' and ')}, as ${said.length === 1 ? 'it doesn’t look like a post' : 'they don’t look like posts'}.`,
    hidden: hidden > 0 && `We left out ${count(hidden, 'row that is', 'rows that are')} hidden in your spreadsheet.`,
    crossed: crossed > 0 && `We left out ${count(crossed, 'row that is', 'rows that are')} crossed out in your spreadsheet.`,
    empty: empty.length > 0 && `We left out ${count(empty.length, 'row that has', 'rows that have')} no post in ${empty.length === 1 ? 'it' : 'them'}: ${quoted(empty)}.`,
    sheets: sheets.length > 0 && `We didn’t read ${sheets.length === 1 ? 'this sheet' : 'these sheets'} of your file: ${sheets.join(', ')}.`,
  }).flatMap(([about, text]) => (text ? [{ about, text }] : []));

const Room: FC<{ data: ManyPostsReady; uses: number }> = ({ data, uses }) =>
  data.stopped ? (
    <Notice tone="attention">
      <PlanMessage text={data.stopped} />
    </Notice>
  ) : data.room !== null && uses > data.room ? (
    <Notice tone="attention" testId="many-posts-room">
      <PlanMessage
        text={`Your plan has room for ${count(data.room, 'more scheduled post', 'more scheduled posts')} now, and these need ${uses}: a post to three channels counts as three. We’ll schedule them in order until it’s full, and keep the rest here. See Plan and usage.`}
      />
    </Notice>
  ) : null;

// One post of a list by day, before and after it is scheduled
const Line: FC<{ row: Row; date: string; text: string; channels: ManyPostsChannel[]; whole?: boolean; children?: ReactNode }> = ({ row, date, text, channels, whole, children }) => (
  <li className="flex items-start gap-[14px] border-t border-newBorder p-[16px] first:border-t-0 mobile:flex-wrap mobile:gap-y-[10px]">
    {row.pictures[0]?.media && <Thumb picture={row.pictures[0]} className="h-[56px] w-[56px] shrink-0 rounded-[12px]" />}
    <div className="min-w-0 flex-1">
      <p className="text-[15px] font-[600]">{when(date)}</p>
      <p className={clsx('text-[15px] leading-[1.45] [overflow-wrap:anywhere]', whole ? 'whitespace-pre-line' : 'line-clamp-2')}>{text}</p>
      {children}
    </div>
    {/* a row of their own on a phone, so that many leave room for the words */}
    <div className="flex shrink-0 gap-[6px] mobile:w-full mobile:flex-wrap">
      {channels.map((c) => (
        <ChannelIcon key={c.id} {...c} />
      ))}
    </div>
  </li>
);

// The last step, for every list: all of it by day, as it will be saved, with
// what may have been read wrong above it
const Sure: FC<{ data: ManyPostsReady; going: Goes[]; needing: Row[]; repeats: number; onBack: () => void; onYes: () => void }> = ({
  data,
  going,
  needing,
  repeats,
  onBack,
  onYes,
}) => {
  const state = useManyPostsStore();
  // a second press of the button that opened this is no yes
  const [isNew, setNew] = useState(true);
  useEffect(() => {
    window.scrollTo(0, 0);
    const timer = setTimeout(() => setNew(false), 1000);
    return () => clearTimeout(timer);
  }, []);
  const posts = going.flatMap((g) => state.rows.filter((r) => r.key === g.key).map((row) => ({ ...g, row, on: data.channels.filter((c) => g.channels.includes(c.id)) })));
  const free = posts.filter((p) => !p.row.date).length;
  // the same icon twice says nothing of which page it is
  const used = data.channels.filter((c) => posts.some((p) => p.on.includes(c)));
  const isNamed = new Set(used.map((c) => c.identifier)).size < used.length;
  const isTest = (c: ManyPostsChannel) => isSandboxChannel(c.identifier);
  const allTests = posts.every((p) => p.on.every(isTest));
  const asides = posts.flatMap((p) => p.row.aside || []);
  const notes = new Set([
    ...state.checks,
    ...doubts(posts.map((p) => p.row.text), state.isSheet),
    ...(asides.length ? [`We left words out of ${count(asides.length, 'post', 'posts')}: “${asides[0]}”${asides.length > 1 ? ', for example' : ''}.`] : []),
    // a column whose marks are named above isn't named again
    ...leftOut({ ...state, unused: state.unused.filter((name) => !state.checks.some((c) => c.startsWith(`“${name}” says`))) }, data.most).map((l) => l.text),
    ...(needing.length ? [`${count(needing.length, 'post still needs', 'posts still need')} you, and won’t be scheduled now: ${quoted(needing.map((r) => r.text || r.pictures[0]?.name || r.unread))}.`] : []),
    ...(repeats ? [`${count(repeats, 'repeat is', 'repeats are')} left out.`] : []),
  ]);
  return (
    <section className="flex flex-col gap-[18px]" data-testid="many-posts-sure">
      <div className="flex flex-col gap-[6px]">
        <Heading focus>Is this right?</Heading>
        <p className="text-[16px] font-[600] leading-[1.5]" data-testid="many-posts-spread">{spread(going)}</p>
        {free > 0 && (
          <p className="text-[16px] leading-[1.5]" data-testid="many-posts-free-days">
            {posts.length === 1
              ? 'It has no day of its own, so it goes out on the next free day.'
              : free === posts.length
              ? 'None of them has a day of its own, so they go out on the next free days.'
              : count(free, 'has no day of its own, so it goes out on a free one.', 'have no day of their own, so they go out on free ones.')}
          </p>
        )}
      </div>
      {notes.size > 0 && (
        <Notice tone="attention" testId="many-posts-check">
          <ul className="flex flex-col gap-[8px]">
            {[...notes].map((n) => (
              <li key={n} className="[overflow-wrap:anywhere]">{n}</li>
            ))}
          </ul>
        </Notice>
      )}
      <Room data={data} uses={posts.reduce((sum, p) => sum + p.channels.length, 0)} />
      {posts.some((p) => p.on.some(isTest)) && <SandboxNotice text="Posts to the Sandbox are tests. They’re recorded here and never published." />}
      <ul className={panel} data-testid="many-posts-going">
        {posts.map(({ row, date, on }) => (
          <Line key={row.key} row={row} date={date} text={row.text} channels={on} whole>
            {isNamed && <p className="mt-[4px] text-[14px] text-textItemBlur [overflow-wrap:anywhere]">{list(on.map(channelName))}</p>}
            {row.pictures.length > 1 && <p className="mt-[4px] text-[14px] text-textItemBlur">{`${row.pictures.length} photos`}</p>}
            {free < posts.length && !row.date && <p className="mt-[4px] text-[14px] text-textItemBlur">On a free day</p>}
          </Line>
        ))}
      </ul>
      <p className="text-[15px] leading-[1.5] text-textItemBlur">{allTests ? 'You can undo it all afterwards.' : `The first goes out ${when(posts[0].date)}. You can undo it all before then, while this page is open.`}</p>
      {/* clear of the Help button on a phone */}
      <div className="sticky bottom-0 z-10 -mx-[16px] flex items-center gap-[20px] border-t border-newBorder bg-newBgColorInner px-[16px] py-[14px] mobile:flex-col mobile:items-start mobile:gap-[10px] mobile:pb-[24px]">
        <button type="button" className={clsx(primary, 'mobile:w-full')} disabled={isNew || !!data.stopped} onClick={onYes} data-testid="many-posts-yes">
          {`Yes, schedule ${posts.length === 1 ? 'it' : 'them'}`}
        </button>
        <button type="button" className={clsx(textLink, 'text-[15px]')} disabled={isNew} onClick={onBack} data-testid="many-posts-not-yet">
          Go back and change something
        </button>
      </div>
    </section>
  );
};

const Look: FC<{ data: ManyPostsReady; main: string[] }> = ({ data, main }) => {
  const { rows: all, every, choices } = useManyPostsStore();
  // those already saved stay out of the way, for "Undo all"
  const rows = useMemo(() => all.filter((r) => !r.dropped && (!r.went.length || placesFor(r, main, data.channels).length)), [all, main, data.channels]);
  const { send, put } = usePictures();
  const { start } = useSaving(data.channels);
  const [strays, setStrays] = useState<string[]>([]);
  const [sure, setSure] = useState<Goes[] | null>(null);
  // a second press of "Go back" saves no drafts
  const [isBack, setBack] = useState(false);
  useEffect(() => {
    if (!isBack) return;
    const timer = setTimeout(() => setBack(false), 1000);
    return () => clearTimeout(timer);
  }, [isBack]);
  const left = leftOut(useManyPostsStore(), data.most);
  const channelsOf = useCallback((row: Row) => placesFor(row, main, data.channels), [main, data.channels]);
  const checks = useChecks(rows, channelsOf, choices);
  const repeated = repeatsOf(rows, channelsOf, checks.of);
  const times = useFreeTimes(rows.filter((r) => !repeated.has(r.key)), main, every);
  const looked = look(rows, {
    channelsOf, timeOf: times.of, timesSettled: times.settled, checkOf: checks.of, repeats: repeated, channels: data.channels, main,
  });
  const ready = looked.filter((l) => l.ready);
  const needing = looked.filter((l) => l.problems.length);
  const repeats = looked.filter((l) => l.repeat);
  const waiting = looked.some((l) => l.waiting);
  const uses = ready.reduce((sum, l) => sum + l.channels.length, 0);
  const boards = data.channels.filter((c) => c.choose && !c.why && looked.some((l) => l.channels.includes(c.id)));
  const isTest = (id: string) => isSandboxChannel(data.channels.find((c) => c.id === id)?.identifier);
  const tests = looked.some((l) => l.channels.some(isTest));
  const unread = rows.filter((r) => r.unread && !r.meant);
  const asked = rows.filter((r) => r.ask === 'when');
  const wrong = rows.filter((r) => r.unread && r.meant && namesDay(r.unread));
  const settles: [string, 'meant' | 'onDay', string][] = [['Use the dates', 'meant', 'many-posts-use-dates']];
  if (wrong.some((r) => r.onDay)) settles.push(['Use the weekdays', 'onDay', 'many-posts-use-weekdays']);
  // "Monday class is on tonight": the day its words name comes first
  if (wrong.some(saysDay)) settles.reverse();
  // a plain Monday to Sunday that starts part way through
  const sooner = rows.filter((r) => r.later && r.date === dayjs(r.later).subtract(7, 'day').format('YYYY-MM-DD'));
  const starts = sooner.map((r) => r.date).sort()[0];
  const inOrder = rows.map((r) => r.later).filter(Boolean).sort()[0];
  const waits = rows.some((r) => r.later && r.later === inOrder && r.date === inOrder);
  const wanted = rows.flatMap((r) => r.pictures.filter((p) => p.state === 'wanted'));

  const addPhotos = (files: File[]) => {
    const places = photosFor(files.map((f) => f.name), rows.flatMap((r) => r.pictures.filter((p) => p.state === 'wanted' || p.state === 'lost')));
    files.forEach((file, i) => {
      if (!places[i].length) return;
      const sent = send(file);
      places[i].forEach((p) => void put(p.key, sent));
    });
    setStrays(files.filter((_, i) => !places[i].length).map((f) => f.name));
  };
  const go = (kind: Kind) => {
    looked.forEach(({ row, repeat }) => {
      const already = checks.of(row)?.already;
      changeRow(row.key, { there: already && repeat === alreadyThere(already, row.text) && !isOwnTwin(row, all, channelsOf(row)) ? already : '' });
    });
    // the first to go out is saved first, should the plan run out of room
    const going = ready.map((l): Goes => ({ key: l.row.key, date: l.date!, channels: l.channels })).sort((a, b) => a.date.localeCompare(b.date));
    if (kind === 'draft') void start(kind, going);
    else setSure(going);
  };
  const goBack = () => {
    setBack(true);
    setSure(null);
  };
  if (sure) {
    return <Sure data={data} going={sure} needing={needing.map((l) => l.row)} repeats={repeats.length} onBack={goBack} onYes={() => void start('schedule', sure)} />;
  }

  return (
    <DropFiles onChosen={addPhotos} className="flex flex-col gap-[18px]" testId="many-posts-look-through">
      <div className="flex flex-wrap items-baseline justify-between gap-x-[16px] gap-y-[6px]">
        <Heading focus>{`Look through ${count(rows.length, 'post', 'posts')}`}</Heading>
        <button type="button" className={clsx(textLink, 'text-[15px]')} onClick={() => setManyPosts({ step: 'start' })} data-testid="many-posts-back">
          Start again
        </button>
      </div>
      {left.map(({ about, text }) => (
        <Notice key={about} testId={`many-posts-${about}`}>{text}</Notice>
      ))}
      <Choices data={data} main={main} />
      {tests && <SandboxNotice text="Posts to the Sandbox are tests. They’re recorded here and never published." />}
      {wrong.length > 1 && (
        <Notice tone="attention" testId="many-posts-wrong-days">
          <span className="flex flex-wrap items-center justify-between gap-[12px]">
            <span>{`In ${wrong.length} posts, the day doesn’t match the date.`}</span>
            <span className="flex flex-wrap gap-x-[20px] gap-y-[8px]">
              {settles.map(([label, which, testId], i) => (
                <button key={which} type="button" className={clsx(textLink, !i && 'font-[600]')} onClick={() => wrong.forEach((r) => r[which] && changeRow(r.key, { date: r[which], unread: '' }))} data-testid={testId}>
                  {label}
                </button>
              ))}
            </span>
          </span>
        </Notice>
      )}
      {sooner.length > 0 && !asked.length && waits && (
        <Notice testId="many-posts-sooner">
          <span className="flex flex-wrap items-center justify-between gap-[12px]">
            <span>{`We start with ${dayjs(starts).format('dddd')}’s post, on ${dayjs(starts).format('D MMMM')}. ${dayjs(inOrder).format('dddd')}’s goes out on ${dayjs(inOrder).format('D MMMM')}.`}</span>
            <button type="button" className={clsx(textLink, 'font-[600]')} onClick={() => sooner.forEach((r) => changeRow(r.key, { date: r.later }))} data-testid="many-posts-in-order">
              {`Start with ${dayjs(inOrder).format('dddd')}’s instead`}
            </button>
          </span>
        </Notice>
      )}
      {asked.length > 1 && (
        <Notice tone="attention" testId="many-posts-starts">
          <span className="flex flex-wrap items-center justify-between gap-[12px]">
            <span>{`${asked.length} posts ${asked.every((r) => r.time) ? 'start with a day and a time' : 'say a day'}. Is that when they go out?`}</span>
            <span className="flex flex-wrap gap-x-[20px] gap-y-[8px]">
              <button type="button" className={clsx(textLink, 'font-[600]')} onClick={() => asked.forEach((r) => goesAt(r.key, true))} data-testid="many-posts-all-when">
                Yes, send them then
              </button>
              <button type="button" className={textLink} onClick={() => asked.forEach((r) => goesAt(r.key, false))} data-testid="many-posts-none-when">
                No, use the next free times
              </button>
            </span>
          </span>
        </Notice>
      )}
      {unread.length > 1 && (
        <Notice tone="attention" testId="many-posts-unread">
          <span className="flex flex-wrap items-center justify-between gap-[12px]">
            <span>{`We couldn’t read when ${unread.length} posts go out.`}</span>
            <button type="button" className={clsx(textLink, 'font-[600]')} onClick={() => unread.forEach((r) => changeRow(r.key, { unread: '' }))} data-testid="many-posts-all-free">
              Use the next free times
            </button>
          </span>
        </Notice>
      )}
      {boards.map((c) => (
        <BoardChoice key={c.id} channel={c} chosen={choices[c.id]} />
      ))}
      {wanted.length > 0 && (
        <Notice tone="attention" testId="many-posts-photos">
          <span className="flex flex-wrap items-center justify-between gap-[12px]">
            <span>{`Your list names ${count(wanted.length, 'photo', 'photos')}. Add them all at once, and we match them by name.`}</span>
            <ChooseFiles accept="image/jpeg,image/png,image/webp" multiple onChosen={addPhotos} className={clsx(textLink, 'font-[600]')} testId="many-posts-add-photos">
              Add the photos
            </ChooseFiles>
          </span>
        </Notice>
      )}
      {strays.length > 0 && (
        <Notice testId="many-posts-strays">{`No post names ${list(strays.slice(0, 5))}${strays.length > 5 ? ` and ${strays.length - 5} more` : ''}. Add a photo to a post with “Edit”.`}</Notice>
      )}
      {(times.error || checks.error) && (
        <Notice tone="attention" testId="many-posts-problem">
          {times.error || checks.error}{' '}
          <button
            type="button"
            className={textLink}
            onClick={() => {
              times.again();
              checks.again();
            }}
          >
            Try again
          </button>
        </Notice>
      )}
      <ul className="flex flex-col gap-[12px]" data-testid="many-posts-list">
        {looked.map((l, i) => (
          <PostCard key={l.row.key} looked={l} number={i + 1} channels={data.channels} above={rows[i - 1]} />
        ))}
      </ul>
      <div className="sticky bottom-0 z-10 -mx-[16px] flex flex-col gap-[10px] border-t border-newBorder bg-newBgColorInner px-[16px] pb-[16px] pt-[14px] mobile:pb-[32px]" data-testid="many-posts-bar">
        {(needing.length > 0 || repeats.length > 0) && !waiting && (
          <p className="text-[15px] leading-[1.45]" role="status" data-testid="many-posts-needs-you">
            {needing.length > 0 && (
              <>
                {`${count(needing.length, 'post needs', 'posts need')} you. `}
                <a href={`#many-posts-${needing[0].row.key}`} className={textLink}>
                  Show the first
                </a>
                {'. '}
              </>
            )}
            {repeats.length > 0 && `${count(repeats.length, 'repeat is', 'repeats are')} left out.`}
          </p>
        )}
        <Room data={data} uses={uses} />
        <div className="flex items-center gap-[20px] mobile:flex-col mobile:gap-[12px]">
          <button type="button" className={clsx(primary, 'mobile:w-full')} disabled={isBack || waiting || !ready.length || !!data.stopped} onClick={() => go('schedule')} data-testid="many-posts-schedule">
            {waiting ? 'Checking your posts' : ready.length ? `Schedule ${count(ready.length, 'post', 'posts')}` : 'Nothing to schedule yet'}
          </button>
          <button type="button" className={clsx(textLink, 'text-[15px]')} disabled={isBack || waiting || !ready.length} onClick={() => go('draft')} data-testid="many-posts-draft">
            Save as drafts instead
          </button>
        </div>
      </div>
    </DropFiles>
  );
};

// ------------------------------------------------------------ saving, done

const Saving: FC<{ data: ManyPostsReady }> = ({ data }) => {
  const { going, finished, stopped, kind, busy } = useManyPostsStore();
  const { carryOn, stopHere } = useSaving(data.channels);
  const done = finished.length;
  return (
    <section className={clsx(panel, 'flex flex-col gap-[16px] p-[28px] mobile:p-[16px]')} data-testid="many-posts-saving">
      <Heading focus>{stopped ? 'We had to stop' : kind === 'draft' ? 'Saving your drafts' : 'Scheduling your posts'}</Heading>
      <p className="text-[16px]" role="status">{`${done} of ${going.length} done`}</p>
      <div className="h-[8px] overflow-hidden rounded-full bg-newBgLineColor" aria-hidden="true">
        <div className="h-full rounded-full bg-btnPrimary transition-[width]" style={{ width: `${(done / going.length) * 100}%` }} />
      </div>
      {stopped ? (
        <>
          <Notice tone="attention" testId="many-posts-stopped">
            <PlanMessage text={stopped} />
          </Notice>
          <div className="flex flex-wrap items-center gap-[20px]">
            <button type="button" className={primary} disabled={busy} onClick={() => void carryOn()} data-testid="many-posts-carry-on">
              Carry on
            </button>
            <button type="button" className={clsx(textLink, 'text-[15px]')} disabled={busy} onClick={() => void stopHere()} data-testid="many-posts-stop-here">
              Stop here
            </button>
          </div>
        </>
      ) : (
        <p className="text-[15px] leading-[1.5] text-textItemBlur">Keep this page open until it’s finished.</p>
      )}
    </section>
  );
};

const Done: FC<{ data: ManyPostsReady; main: string[]; onNew: () => void }> = ({ data, main, onNew }) => {
  const { rows, busy } = useManyPostsStore();
  const { undo, checkNow } = useSaving(data.channels);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState('');
  const saved = rows
    .flatMap((r) => r.went.map((w) => ({ row: r, ...w })))
    .sort((a, b) => a.date.localeCompare(b.date));
  const unsure = rows.filter((r) => r.doubt.length);
  // in the calendar before this list, or the same as another post of it
  const there = rows.filter((r) => !r.dropped && r.there);
  const isTwin = (r: Row) => !r.sent && !r.again && !r.channels && isOwnTwin(r, rows, placesFor(r, main, data.channels));
  const rest = rows.filter((r) => !r.dropped && !r.there && !isTwin(r) && !r.doubt.length && (!r.went.length || placesFor(r, [], data.channels).length));
  const scheduled = saved.filter((s) => s.as === 'schedule');
  const posts = new Set(scheduled.map((s) => s.row.key)).size;
  const drafts = saved.length - scheduled.length;
  const tests = scheduled.length > 0 && scheduled.every((s) => s.saved.every((id) => isSandboxChannel(data.channels.find((c) => c.id === id)?.identifier)));
  const places = [
    ...new Set(
      scheduled.flatMap((s) => s.saved.map((id) => platformName(data.channels.find((c) => c.id === id)?.identifier || ''))).filter(Boolean)
    ),
  ];
  const act = async (work: () => Promise<string>) => setError(await work());
  const lookAgain = () => setManyPosts({ step: 'look', left: 0, unused: [], sheets: [], said: [], hidden: 0, crossed: 0, empty: [] });
  return (
    <>
      <div className="flex flex-col gap-[6px]" role="status" data-testid="many-posts-done">
        <Heading focus>
          {scheduled.length
            ? count(posts, 'post is scheduled', 'posts are scheduled')
            : drafts
            ? count(drafts, 'draft is in your calendar', 'drafts are in your calendar')
            : unsure.length
            ? 'We lost the connection'
            : 'Nothing is scheduled yet'}
        </Heading>
        {scheduled.length > 0 && (
          <p className="text-[16px] text-textItemBlur">{tests ? 'On the Sandbox. These are tests, and nothing is published.' : `On ${list(places)}. The first goes out ${when(scheduled[0].date)}.`}</p>
        )}
        {drafts > 0 && (
          <p className="text-[16px] text-textItemBlur">
            {scheduled.length ? `${count(drafts, 'more is a draft', 'more are drafts')} in your calendar.` : 'Nothing goes out until you schedule them.'}
          </p>
        )}
        {there.length > 0 && (
          <p className="text-[16px] text-textItemBlur" data-testid="many-posts-there">
            {`${count(there.length, 'post was', 'posts were')} in your calendar already. `}
            {!rest.length && (
              <button type="button" className={textLink} disabled={busy} onClick={lookAgain}>
                {there.length === 1 ? 'Look at it' : 'Look at them'}
              </button>
            )}
          </p>
        )}
      </div>
      {unsure.length > 0 && (
        <Notice tone="attention" testId="many-posts-unsure">
          <span className="flex flex-wrap items-center justify-between gap-[12px]">
            <span>{`${count(unsure.length, 'post', 'posts')} may or may not be in your calendar.`}</span>
            <button type="button" className={clsx(textLink, 'font-[600]')} disabled={busy} onClick={() => act(checkNow)} data-testid="many-posts-check-now">
              Check now
            </button>
          </span>
        </Notice>
      )}
      {rest.length > 0 && (
        <Notice tone="attention" testId="many-posts-rest">
          <span className="flex flex-wrap items-center justify-between gap-[12px]">
            <span>{`${count(rest.length, 'post isn’t', 'posts aren’t')} scheduled yet.`}</span>
            <button
              type="button"
              className={clsx(textLink, 'font-[600]')}
              disabled={busy}
              onClick={lookAgain}
              data-testid="many-posts-see-rest"
            >
              {rest.length === 1 ? 'Look at it' : 'Look at them'}
            </button>
          </span>
        </Notice>
      )}
      {saved.length > 0 && (
        <ul className={panel} data-testid="many-posts-scheduled">
          {saved.map(({ row, text, date, saved: on }) => (
            <Line key={`${row.key} ${date} ${text}`} row={row} date={date} text={text} channels={data.channels.filter((c) => on.includes(c.id))}>
              {text !== row.text && (
                <p className="mt-[4px] text-[14px] leading-[1.45] text-textItemBlur" data-testid="many-posts-earlier">
                  This is the version from before you changed it. Change it in your calendar.
                </p>
              )}
            </Line>
          ))}
        </ul>
      )}
      {error && <Notice tone="attention">{error}</Notice>}
      <div className="flex flex-wrap items-center justify-between gap-[16px] text-[15px]">
        <div className="flex flex-wrap items-center gap-[20px]">
          <Link href="/launches" className={primary}>
            Open your calendar
          </Link>
          <button type="button" className={textLink} disabled={busy} onClick={onNew} data-testid="many-posts-new">
            Add more posts
          </button>
        </div>
        {(saved.length > 0 || unsure.length > 0) &&
          (sure ? (
            <span className="flex flex-wrap items-center gap-[16px]">
              Take them all off your calendar?
              <button type="button" className={clsx(textLink, 'font-[600]')} disabled={busy} onClick={() => act(undo)} data-testid="many-posts-undo-yes">
                {busy ? 'Undoing' : 'Yes, undo all'}
              </button>
              <button type="button" className={textLink} disabled={busy} onClick={() => setSure(false)}>
                Keep them
              </button>
            </span>
          ) : (
            <button type="button" className={clsx(textLink, 'font-[600]')} onClick={() => setSure(true)} data-testid="many-posts-undo">
              Undo all
            </button>
          ))}
      </div>
    </>
  );
};

const Undone: FC<{ onNew: () => void }> = ({ onNew }) => {
  const { gone, lost, rows } = useManyPostsStore();
  // left out as they were there already, so nothing here takes them back
  const there = rows.filter((r) => r.there && isToCome(r.there)).length;
  return (
    <>
      <Heading focus>Undone</Heading>
      <p className="text-[16px] leading-[1.5]" role="status" data-testid="many-posts-undone">
        {[
          lost && `We couldn’t find ${count(lost, 'post', 'posts')} to take back, so look for ${lost === 1 ? 'it' : 'them'} in your calendar.`,
          gone && `${count(gone, 'post had', 'posts had')} already gone out.`,
          there && `${count(there, 'post was in your calendar before this, and is', 'posts were in your calendar before this, and are')} still there.`,
          lost || gone || there ? 'The rest are off your calendar.' : 'Nothing from this list will go out.',
        ].filter(Boolean).join(' ')}
      </p>
      <div className="flex flex-wrap items-center gap-[20px] text-[15px]">
        {rows.some((r) => !r.dropped) && (
          <button type="button" className={primary} onClick={() => setManyPosts({ step: 'look' })} data-testid="many-posts-look-again">
            Back to your list
          </button>
        )}
        <button type="button" className={textLink} onClick={onNew}>
          Start with a new list
        </button>
      </div>
    </>
  );
};

// ------------------------------------------------------------------- page

const Loading: FC = () => <div className="h-[320px] animate-pulse rounded-[20px] bg-newBgLineColor" aria-busy="true" aria-label="Loading" />;

const Switched: FC = () => (
  <Notice tone="attention">
    You’ve switched to another business.{' '}
    <button type="button" className={textLink} onClick={() => profileNavigation.reload()}>
      Reload this page
    </button>
  </Notice>
);

// Where posts go until the owner says: every channel that can take them as
// they are, and the Sandbox only when there is nothing else.
const usual = (channels: ManyPostsChannel[]) => {
  const usable = channels.filter((c) => !c.why && !c.choose);
  const real = usable.filter((c) => !isSandboxChannel(c.identifier));
  return (real.length ? real : usable).map((c) => c.id);
};

const Flow: FC<{ data: ManyPostsReady; refresh: () => void }> = ({ data, refresh }) => {
  const { orgId, step, channels, rows } = useManyPostsStore();
  const mine = orgId === data.organizationId;
  useEffect(() => {
    if (!mine) startAfresh(data.organizationId);
  }, [mine, data.organizationId]);
  const main = useMemo(
    () => (channels || usual(data.channels)).filter((id) => data.channels.some((c) => c.id === id && !c.why)),
    [channels, data.channels]
  );
  // closing the page now would lose the list
  const unfinished = step === 'done' && rows.some((r) => r.doubt.length || (!r.dropped && !r.went.length));
  const busy = mine && (step === 'look' || step === 'saving' || unfinished);
  useEffect(() => {
    if (!busy) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    holdPage(true);
    return () => {
      window.removeEventListener('beforeunload', ask);
      holdPage(false);
    };
  }, [busy]);
  // the plan has less room after a run
  useEffect(() => {
    if (step === 'done' || step === 'undone') refresh();
  }, [step, refresh]);

  if (!mine) return <Loading />;
  if (!data.channels.some((c) => !c.why)) {
    return (
      <section className={clsx(panel, 'flex flex-col items-start gap-[12px] p-[24px] mobile:p-[16px]')} data-testid="many-posts-no-channel">
        <Heading>Add many posts at once</Heading>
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
  const onNew = () => startAfresh(data.organizationId);
  if (step === 'look') return <Look data={data} main={main} />;
  if (step === 'saving') return <Saving data={data} />;
  if (step === 'done') return <Done data={data} main={main} onNew={onNew} />;
  if (step === 'undone') return <Undone onNew={onNew} />;
  return <Start data={data} />;
};

export const ManyPostsPage: FC = () => {
  const user = useUser();
  const { data, error, mutate } = useManyPosts();
  const refresh = useCallback(() => void mutate(), [mutate]);
  return (
    <Shell>
      {error instanceof BusinessSwitchedError ? (
        <Switched />
      ) : data?.on ? (
        <Flow key={`${user?.orgId}`} data={data} refresh={refresh} />
      ) : data ? (
        <Notice>This isn’t switched on yet. You can write your posts in the calendar.</Notice>
      ) : error ? (
        <Notice>
          We couldn’t load this page.{' '}
          <button type="button" className={textLink} onClick={refresh}>
            Try again
          </button>
        </Notice>
      ) : (
        <Loading />
      )}
    </Shell>
  );
};
