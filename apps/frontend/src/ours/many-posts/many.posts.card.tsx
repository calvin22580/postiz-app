'use client';
// OURS: one post of the list in the look-through: read at a glance, and
// everything about it changed in place.
import dayjs from 'dayjs';
import { ChangeEvent, FC, useRef, useState } from 'react';
import clsx from 'clsx';
import { showMediaBox } from '@gitroom/frontend/components/media/media.component';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { useChannelChoices } from '@gitroom/frontend/ours/captions/captions.hooks';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';
import { ManyPostsChannel, usePictures } from '@gitroom/frontend/ours/many-posts/many.posts.hooks';
import { channelName, Looked, saysDay, when } from '@gitroom/frontend/ours/many-posts/many.posts.look';
import { lastOf, mayEndOver, withoutLast } from '@gitroom/frontend/ours/many-posts/many.posts.read';
import { changeRow, freeAgain, goesAt, isOut, newPicture, Picture, Row, savedOn, setManyPosts } from '@gitroom/frontend/ours/many-posts/many.posts.store';
import { SandboxChannelName } from '@gitroom/frontend/ours/sandbox/sandbox.markers';
import { MAX_POST_CHARACTERS, MAX_POST_PICTURES } from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.config';
import { platformForProvider } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';

const textLink = clsx('rounded-[4px] underline underline-offset-4 disabled:opacity-60', focusRing);
const field = clsx('rounded-[10px] border border-newBorder bg-newBgColorInner px-[12px] text-[16px] text-textColor', focusRing);

export const ChannelIcon: FC<{ identifier: string; name: string }> = ({ identifier, name }) => (
  <img src={`/icons/platforms/${identifier}.png`} alt={name} title={name} className="h-[24px] w-[24px] shrink-0 rounded-[6px]" />
);

// A channel whose posts need something picked first: its board, its channel
export const BoardChoice: FC<{ channel: ManyPostsChannel; chosen?: string }> = ({ channel, chosen }) => {
  const choose = channel.choose!;
  const { data, error, isLoading, mutate } = useChannelChoices(channel.id, choose.list, platformForProvider(channel.identifier)!.key);
  return (
    <label className="flex flex-wrap items-center gap-[10px] rounded-[20px] border border-newBorder bg-newBgColorInner p-[16px] text-[15px]">
      <ChannelIcon {...channel} />
      <span className="min-w-0 flex-1">{`${channelName(channel)}: which ${choose.label}?`}</span>
      {error ? (
        <button type="button" className={textLink} onClick={() => void mutate()}>
          {`We couldn’t load the ${choose.label} list. Try again`}
        </button>
      ) : (
        <select
          className={clsx(field, 'min-h-[44px] max-w-full')}
          value={chosen || ''}
          disabled={isLoading}
          onChange={(e) => {
            const value = e.target.value;
            setManyPosts((s) => ({ choices: { ...s.choices, [channel.id]: value } }));
          }}
          data-testid="many-posts-board"
        >
          <option value="">{isLoading ? 'Loading' : `Choose a ${choose.label}`}</option>
          {(data || []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      )}
    </label>
  );
};

const Cross: FC = () => (
  <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-black/70 text-white">
    <svg width="9" height="9" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M1 1L11 11M11 1L1 11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  </span>
);

const isVideo = (path: string) => /\.mp4(\?|$)/i.test(path);
const Thumb: FC<{ picture: Picture; className: string }> = ({ picture, className }) =>
  picture.media ? (
    isVideo(picture.media.path) ? (
      <video src={picture.media.path} muted preload="metadata" className={clsx('bg-newBgLineColor object-cover', className)} />
    ) : (
      <img src={picture.media.path} alt="" loading="lazy" className={clsx('bg-newBgLineColor object-cover', className)} />
    )
  ) : (
    <span className={clsx('block bg-newBgLineColor', picture.state === 'sending' && 'animate-pulse', className)} />
  );

const Pictures: FC<{ row: Row }> = ({ row }) => {
  const input = useRef<HTMLInputElement>(null);
  const { send, collect, put } = usePictures();
  const change = (to: Partial<Row> | ((r: Row) => Partial<Row>)) => changeRow(row.key, to);
  const addFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    for (const file of files) {
      const picture = newPicture(file.name, 'sending');
      change((r) => ({ pictures: [...r.pictures, picture] }));
      void put(picture.key, send(file));
    }
  };
  return (
    <div className="flex flex-col gap-[10px]">
      {row.pictures.length > 0 && (
        <ul className="flex flex-wrap gap-[10px]">
          {row.pictures.map((p) => (
            <li key={p.key} className="flex max-w-full flex-col gap-[4px]" data-testid="many-posts-picture" data-state={p.state}>
              <span className="relative block h-[88px] w-[88px]">
                <Thumb picture={p} className="h-full w-full rounded-[12px]" />
                <button
                  type="button"
                  aria-label={`Take out ${p.name || 'this photo'}`}
                  className={clsx('absolute end-0 top-0 flex h-[36px] w-[36px] items-start justify-end p-[5px]', focusRing)}
                  onClick={() => change((r) => ({ pictures: r.pictures.filter((x) => x.key !== p.key) }))}
                >
                  <Cross />
                </button>
              </span>
              {p.state === 'lost' && /^https?:/i.test(p.name) && (
                <button type="button" className={clsx(textLink, 'text-[13px]')} onClick={() => void put(p.key, collect(p.name))}>
                  Try again
                </button>
              )}
              {p.state === 'wanted' && <span className="w-[88px] truncate text-[13px] text-textItemBlur">{p.name}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-x-[18px] gap-y-[8px] text-[15px]">
        <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp" className="hidden" aria-hidden="true" tabIndex={-1} onChange={addFiles} data-testid="many-posts-photo-input" />
        <button type="button" className={textLink} onClick={() => input.current?.click()}>
          Add a photo
        </button>
        <button
          type="button"
          className={textLink}
          onClick={() =>
            showMediaBox((media) => {
              if (!media?.path) return;
              change((r) => ({ pictures: [...r.pictures, { ...newPicture('', 'ready'), media: { id: media.id, path: media.path } }] }));
            })
          }
        >
          Use one from your media
        </button>
      </div>
    </div>
  );
};

const Edit: FC<{ looked: Looked; channels: ManyPostsChannel[] }> = ({ looked, channels }) => {
  const { row, date } = looked;
  const local = date ? newDayjs(`${date}Z`) : null;
  const change = (to: Partial<Row>) => changeRow(row.key, { problem: '', ...to });
  // choosing when it goes answers what was asked about that
  const answered: Partial<Row> = { unread: '', ask: row.ask === 'when' ? '' : row.ask, kept: null };
  const shown = { date: row.date || local?.format('YYYY-MM-DD') || '', time: row.time || local?.format('HH:mm') || '' };
  return (
    <div className="flex flex-col gap-[16px] border-t border-newBorder pt-[14px]" data-testid="many-posts-edit">
      <textarea
        aria-label="Words"
        rows={Math.min(12, Math.max(4, row.text.split('\n').length + 1))}
        className={clsx(field, 'w-full resize-y py-[10px] leading-[1.5]')}
        maxLength={MAX_POST_CHARACTERS}
        value={row.text}
        onChange={(e) => change({ text: e.target.value, ask: row.ask === 'when' ? row.ask : '' })}
        data-testid="many-posts-words"
      />
      <Pictures row={row} />
      <fieldset className="flex flex-wrap items-center gap-[10px] text-[15px]">
        <legend className="sr-only">When</legend>
        <input
          type="date"
          aria-label="Day"
          className={clsx(field, 'min-h-[44px]')}
          min={newDayjs().format('YYYY-MM-DD')}
          value={shown.date}
          onChange={(e) => change({ date: e.target.value, time: shown.time, ...answered })}
          data-testid="many-posts-date"
        />
        <input
          type="time"
          aria-label="Time"
          className={clsx(field, 'min-h-[44px]')}
          value={shown.time}
          onChange={(e) => change({ date: shown.date, time: e.target.value, ...answered })}
          data-testid="many-posts-time"
        />
        {(row.date || row.time || row.unread) && (
          <button type="button" className={textLink} onClick={() => change({ ...answered, ...freeAgain() })}>
            Use the next free time
          </button>
        )}
      </fieldset>
      <fieldset className="flex flex-wrap gap-x-[18px] gap-y-[10px] text-[15px]">
        <legend className="sr-only">Where</legend>
        {channels.filter((c) => !c.why).map((c) => (
          <label key={c.id} className="flex min-w-0 items-center gap-[8px]">
            <input
              type="checkbox"
              className="h-[18px] w-[18px] shrink-0 accent-btnPrimary"
              disabled={savedOn(row).includes(c.id)}
              checked={looked.channels.includes(c.id) || savedOn(row).includes(c.id)}
              onChange={(e) =>
                change({
                  channels: e.target.checked ? [...looked.channels, c.id] : looked.channels.filter((id) => id !== c.id),
                  unknown: '',
                })
              }
            />
            <ChannelIcon {...c} />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <SandboxChannelName name={channelName(c)} identifier={c.identifier} />
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
};

export const PostCard: FC<{ looked: Looked; number: number; channels: ManyPostsChannel[]; above?: Row }> = ({
  looked,
  number,
  channels,
  above,
}) => {
  const { row, date, problems, note, repeat, waiting } = looked;
  const [open, setOpen] = useState(false);
  // one the calendar has stays known, for "Undo all"
  const remove = () =>
    isOut(row) ? changeRow(row.key, { dropped: true }) : setManyPosts((s) => ({ rows: s.rows.filter((r) => r.key !== row.key) }));
  // a list that was split in the wrong place
  const join = () =>
    setManyPosts((s) => ({
      rows: s.rows
        .filter((r) => r.key !== row.key)
        .map((r) =>
          r.key === above!.key
            ? {
                ...r,
                text: [r.text, row.text].filter(Boolean).join('\n\n'),
                pictures: [...r.pictures, ...row.pictures],
                // a day in its words that nobody has answered for
                check: r.check || row.check || row.ask === 'when',
                ask: r.ask === 'when' ? r.ask : row.ask === 'ending' ? row.ask : '',
              }
            : r
        ),
    }));
  const leaveOut = () => {
    const text = withoutLast(row.text);
    changeRow(row.key, { text, aside: [row.aside, lastOf(row.text)].filter(Boolean).join('. '), ask: mayEndOver(text) ? 'ending' : '' });
  };
  const joins =
    !!above && !isOut(above) && !isOut(row) &&
    above.text.length + row.text.length + 2 <= MAX_POST_CHARACTERS &&
    above.pictures.length + row.pictures.length <= MAX_POST_PICTURES;
  return (
    <li
      id={`many-posts-${row.key}`}
      data-testid="many-posts-post"
      data-state={waiting ? 'waiting' : problems.length ? 'needs-you' : repeat ? 'repeat' : 'ready'}
      className={clsx(
        'scroll-mt-[16px] flex flex-col gap-[14px] rounded-[20px] border bg-newBgColorInner p-[16px]',
        problems.length && !waiting ? 'border-amber-500/60' : 'border-newBorder'
      )}
    >
      <div className="flex items-start gap-[14px]">
        {row.pictures.length > 0 && !open && (
          <span className="relative block h-[72px] w-[72px] shrink-0">
            <Thumb picture={row.pictures[0]} className="h-full w-full rounded-[12px]" />
            {row.pictures.length > 1 && (
              <span className="absolute bottom-[4px] end-[4px] rounded-full bg-black/70 px-[7px] py-[1px] text-[12px] text-white">
                {`${row.pictures.length} photos`}
              </span>
            )}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[4px]">
            <p className="text-[15px] font-[600]" data-testid="many-posts-when">
              <span className="sr-only">{`Post ${number}: `}</span>
              {repeat ? 'Left out' : date ? when(date) : date === undefined ? 'Finding a time' : 'No time yet'}
            </p>
            <span className="flex gap-[6px]">
              {channels.filter((c) => looked.channels.includes(c.id)).map((c) => (
                <ChannelIcon key={c.id} {...c} />
              ))}
            </span>
          </div>
          {!open && <p className="mt-[4px] whitespace-pre-line text-[15px] leading-[1.45] [overflow-wrap:anywhere]">{row.text}</p>}
        </div>
      </div>
      {!waiting && (repeat ? [repeat] : [...problems, note].filter(Boolean)).map((text) => (
        <p key={text} className={clsx('text-[15px] leading-[1.45] [overflow-wrap:anywhere]', text === note && 'text-textItemBlur')} data-testid="many-posts-why">
          {text}
        </p>
      ))}
      {row.aside && (
        <p className="text-[15px] leading-[1.45] text-textItemBlur [overflow-wrap:anywhere]" data-testid="many-posts-aside">
          {`Left out of this post: ${row.aside}`}
        </p>
      )}
      {open && <Edit looked={looked} channels={channels} />}
      <div className="flex flex-wrap items-center gap-x-[20px] gap-y-[8px] text-[15px]">
        <button type="button" aria-expanded={open} className={clsx(textLink, 'font-[600]')} onClick={() => setOpen(!open)} data-testid="many-posts-edit-button">
          {open ? 'Done' : 'Edit'}
          <span className="sr-only">{` post ${number}`}</span>
        </button>
        {row.ask === 'when' && !open && !waiting && (
          <>
            <button type="button" className={clsx(textLink, 'font-[600]')} onClick={() => goesAt(row.key, true)} data-testid="many-posts-is-when">
              Yes, send it then
            </button>
            <button type="button" className={textLink} onClick={() => goesAt(row.key, false)} data-testid="many-posts-not-when">
              No, use the next free time
            </button>
          </>
        )}
        {(row.ask === 'ending' || row.ask === 'post') && !open && !waiting && (
          <>
            <button type="button" className={clsx(textLink, 'font-[600]')} onClick={() => changeRow(row.key, { ask: '' })} data-testid="many-posts-keep">
              Yes, keep it
            </button>
            <button type="button" className={textLink} onClick={row.ask === 'post' ? remove : leaveOut} data-testid="many-posts-leave-out">
              No, leave it out
            </button>
          </>
        )}
        {row.unread && !row.ask && !open && !waiting &&
          // the day its own words name comes first
          (saysDay(row) ? [row.onDay, row.meant] : [row.meant, row.onDay]).filter(Boolean).map((date, i) => (
            <button key={date} type="button" className={clsx(textLink, !i && 'font-[600]')} onClick={() => changeRow(row.key, { date, unread: '' })} data-testid={date === row.meant ? 'many-posts-meant' : 'many-posts-on-day'}>
              {`Use ${dayjs(date).format(dayjs(date).diff(dayjs(), 'day') > 300 ? 'dddd D MMMM YYYY' : 'dddd D MMMM')}`}
            </button>
          ))}
        {row.unread && !row.ask && !open && !waiting && (
          <button type="button" className={textLink} onClick={() => changeRow(row.key, { unread: '' })} data-testid="many-posts-free">
            {row.date ? 'Use a free time that day' : 'Use the next free time'}
          </button>
        )}
        {repeat && (
          <button type="button" className={textLink} onClick={() => changeRow(row.key, { again: true })} data-testid="many-posts-again">
            Post it anyway
          </button>
        )}
        {open && joins && (
          <button type="button" className={textLink} onClick={join} data-testid="many-posts-join">
            Join with the post above
          </button>
        )}
        <button type="button" className={textLink} onClick={remove} data-testid="many-posts-remove">
          Remove
          <span className="sr-only">{` post ${number}`}</span>
        </button>
      </div>
    </li>
  );
};
