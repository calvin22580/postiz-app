'use client';
// OURS: "How your posts did": every post that went out and every channel, for
// every plan, the best first and compared with the period before. A number we
// don't have is "We don't know", never 0.
import { FC, ReactNode, useId, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import ImageWithFallback from '@gitroom/react/helpers/image.with.fallback';
import { PlatformIcon } from '@gitroom/frontend/components/ui/platform.icon.component';
import { Button, Card, Notice, Shell } from '@gitroom/frontend/ours/plans/plan.ui';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import {
  ChannelResults,
  Choice,
  PostResult,
  PostResults,
  Totals,
  useEveryPostResults,
  usePostResultsStatus,
} from '@gitroom/frontend/ours/post-results/post.results.hooks';
import { ResultsTabs } from '@gitroom/frontend/ours/post-results/results.tabs';
import {
  Metric,
  METRICS,
  Numbers,
  PERIODS,
  POSTS_MAX,
  POSTS_SHOWN,
  Sort,
  Total,
} from '@gitroom/nestjs-libraries/ours/post-results/post.results.config';

const UNKNOWN = 'We don’t know';
const count = (n: number) => new Intl.NumberFormat('en-GB').format(n);
const posts = (n: number) => `${count(n)} ${n === 1 ? 'post' : 'posts'}`;
// the day where the business is, whatever the reader's zone
const dayOf = (at: string | number, timezone: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: timezone, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(at));
// the days compared with; counted from noon, so a clock change can't move them
const daysBefore = ({ from, days, timezone }: PostResults) => {
  const noon = new Date(from).getTime() + 12 * 60 * 60 * 1000;
  const day = (daysAgo: number) => dayOf(noon - daysAgo * 24 * 60 * 60 * 1000, timezone);
  return `${day(days)} to ${day(1)}`;
};

const NAMES: Record<Metric, string> = { views: 'Views', likes: 'Likes', comments: 'Comments', shares: 'Shares', clicks: 'Clicks' };
const SORT_NAMES: Record<Sort, string> = {
  best: 'Best first',
  views: 'Most views',
  likes: 'Most likes',
  comments: 'Most comments',
  shares: 'Most shares',
  clicks: 'Most clicks',
  newest: 'Newest first',
};

const Change: FC<{ value: number; before: number }> = ({ value, before }) => (
  <span className="text-[13px] leading-[1.4] text-textItemBlur tabular-nums">
    {value === before ? 'Same as before' : `${value > before ? 'Up' : 'Down'} from ${count(before)}`}
  </span>
);

const Tile: FC<{ name: string; value: number | null; before: number | null; testId: string; children?: ReactNode }> = ({
  name,
  value,
  before,
  testId,
  children,
}) => (
  <div className="flex min-w-0 flex-col gap-[4px] rounded-[18px] border border-newBorder bg-newBgColor p-[16px]" data-testid={testId}>
    <dt className="text-[14px] text-textItemBlur">{name}</dt>
    <dd className="flex flex-col gap-[4px]">
      <span className={clsx('font-[600] tabular-nums leading-[1.2]', value === null ? 'flex min-h-[34px] items-center text-[16px]' : 'text-[28px]')}>
        {value === null ? UNKNOWN : count(value)}
      </span>
      {value !== null && before !== null && <Change value={value} before={before} />}
      {children}
    </dd>
  </div>
);

const MetricTile: FC<{ metric: Metric; total: Total; counted: number }> = ({ metric, total, counted }) => (
  <Tile name={NAMES[metric]} value={total.value} before={total.before} testId={`post-results-${metric}`}>
    {total.value !== null && total.from < counted && (
      <span className="text-[13px] leading-[1.4] text-textItemBlur tabular-nums">
        From {count(total.from)} of {posts(counted)}
      </span>
    )}
  </Tile>
);

const InShort: FC<{ data: PostResults }> = ({ data }) => {
  const { posts: p, totals, days } = data;
  return (
    <section aria-label="In short" className="flex flex-col gap-[12px]">
      <dl className="grid grid-cols-3 gap-[12px] mobile:grid-cols-2">
        <Tile name={p.value === 1 ? 'Post' : 'Posts'} value={p.value} before={p.repeated ? null : p.before || null} testId="post-results-posts" />
        {METRICS.map((metric) => {
          const total = totals[metric];
          return total ? (
            <MetricTile key={metric} metric={metric} total={total} counted={p.counted} />
          ) : (
            <div key={metric} className="flex min-w-0 flex-col gap-[4px] rounded-[18px] border border-newBorder bg-newBgColor p-[16px]" data-testid={`post-results-${metric}`}>
              <dt className="text-[14px] text-textItemBlur">{NAMES[metric]}</dt>
              <dd className="text-[14px] leading-[1.5]">Each platform counts these its own way, so see them for each channel.</dd>
            </div>
          );
        })}
      </dl>
      <p className="text-[13px] leading-[1.6] text-textItemBlur" data-testid="post-results-compared">
        {p.repeated
          ? `A repeating post counts once, with its latest numbers, so we can’t compare with the ${days} days before.`
          : p.before > 0
          ? `Compared with the ${days} days before, ${daysBefore(data)}. Newer posts have had less time to be seen, so their numbers can still go up.`
          : `No posts went out in the ${days} days before, so there’s nothing to compare with yet.`}
      </p>
    </section>
  );
};

const NumberList: FC<{ numbers: Numbers; label: string }> = ({ numbers, label }) =>
  METRICS.every((metric) => numbers[metric] === null) ? (
    <p className="text-[14px] text-textItemBlur" data-testid="numbers-none">We don’t know its numbers yet.</p>
  ) : (
    <dl aria-label={label} className="grid grid-cols-5 gap-x-[12px] gap-y-[8px] mobile:grid-cols-3">
      {METRICS.map((metric) => {
        const value = numbers[metric];
        return (
          <div key={metric} className="flex min-w-0 flex-col" data-testid={`number-${metric}`}>
            <dt className="text-[12px] text-textItemBlur">{NAMES[metric]}</dt>
            <dd className={clsx('tabular-nums', value === null ? 'text-[12px] leading-[22px] text-textItemBlur' : 'text-[16px] font-[600] leading-[22px]')}>
              {value === null ? UNKNOWN : count(value)}
            </dd>
          </div>
        );
      })}
    </dl>
  );

const ChannelPicture: FC<{ channel: ChannelResults; size: number }> = ({ channel, size }) => (
  <span className="relative shrink-0" style={{ width: size, height: size }}>
    <ImageWithFallback
      src={channel.picture || `/icons/platforms/${channel.identifier}.png`}
      fallbackSrc={`/icons/platforms/${channel.identifier}.png`}
      width={size}
      height={size}
      alt=""
      className="rounded-full"
    />
    {channel.picture && (
      <span aria-hidden className="absolute -bottom-[3px] -end-[3px]">
        <PlatformIcon identifier={channel.identifier} size={Math.round(size / 2)} iconClassName="rounded-[4px]" markClassName="bg-newBgColor" />
      </span>
    )}
  </span>
);

const numbersIn = (totals: Totals) =>
  Object.fromEntries(METRICS.map((metric) => [metric, totals[metric]?.value ?? null])) as unknown as Numbers;

const Channels: FC<{ data: PostResults; onPick: (id: string) => void }> = ({ data: { channels }, onPick }) => (
  <Card testId="post-results-channels">
    <h2 className="text-[17px] font-[600]">Your channels</h2>
    <ul className="flex flex-col divide-y divide-newBorder">
      {channels.map((channel) => (
        <li key={channel.id} className="flex flex-col gap-[10px] py-[14px] first:pt-0 last:pb-0" data-testid="post-results-channel">
          <div className="flex items-center gap-[12px]">
            <ChannelPicture channel={channel} size={32} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[15px] font-[500]">{channel.name}</span>
              <span className="text-[13px] text-textItemBlur tabular-nums">{channel.platform} · {posts(channel.posts)}</span>
            </span>
            {channel.posts > 0 && (
              <button
                type="button"
                className="min-h-[44px] shrink-0 text-[14px] underline"
                aria-label={`See posts on ${channel.name}, ${channel.platform}`}
                onClick={() => onPick(channel.id)}
              >
                See posts
              </button>
            )}
          </div>
          <ChannelNote channel={channel} />
          {channel.totals && channel.posts > 0 && (
            <NumberList numbers={numbersIn(channel.totals)} label={`${channel.name}, ${channel.platform}`} />
          )}
        </li>
      ))}
    </ul>
  </Card>
);

const ChannelNote: FC<{ channel: ChannelResults }> = ({ channel }) =>
  channel.noNumbers ? (
    <p className="text-[14px] leading-[1.6] text-textItemBlur">{channel.noNumbers}</p>
  ) : channel.reconnect ? (
    <p className="text-[14px] leading-[1.6]">
      This channel is signed out, so its numbers have stopped.{' '}
      <Link href="/launches" className="underline">Reconnect it in Calendar</Link>
    </p>
  ) : null;

const Post: FC<{ post: PostResult; channel?: ChannelResults; timezone: string }> = ({ post, channel, timezone }) => (
  <li className="flex flex-col gap-[12px] py-[16px] first:pt-0 last:pb-0" data-testid="post-results-post">
    <div className="flex gap-[14px]">
      {post.picture && (
        // the owner's own picture, described by the words beside it
        <img src={post.picture} alt="" loading="lazy" className="h-[64px] w-[64px] shrink-0 rounded-[10px] object-cover" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-[6px]">
        <p className="line-clamp-2 text-[15px] leading-[1.5] [overflow-wrap:anywhere]">{post.text || 'A post without words'}</p>
        <p className="flex flex-wrap items-center gap-x-[10px] gap-y-[2px] text-[13px] text-textItemBlur">
          {channel && (
            <span className="flex min-w-0 items-center gap-[6px]">
              <PlatformIcon identifier={channel.identifier} size={16} iconClassName="rounded-[4px]" />
              <span className="[overflow-wrap:anywhere]">{channel.name}</span>
            </span>
          )}
          <span className="tabular-nums">{dayOf(post.at, timezone)}</span>
          {post.repeats && <span>Repeats, latest time only</span>}
          {post.url && (
            <a href={post.url} target="_blank" rel="noopener noreferrer" className="underline" aria-label={`See the post of ${dayOf(post.at, timezone)} on ${channel?.platform || 'its channel'}`}>
              See it
            </a>
          )}
        </p>
      </div>
    </div>
    {!channel?.noNumbers && <NumberList numbers={post} label="How this post did" />}
  </li>
);

const Posts: FC<{ data: PostResults; choice: Choice; onChoice: (choice: Partial<Choice>) => void; loading: boolean }> = ({
  data,
  choice,
  onChoice,
  loading,
}) => {
  const id = useId();
  // a channel without numbers has nothing to sort by
  const sortable = data.posts.counted > 0;
  return (
    <Card testId="post-results-list">
      <div className="flex flex-wrap items-center justify-between gap-[12px]">
        <div className="flex flex-col gap-[2px]">
          <h2 className="text-[17px] font-[600]">Your posts</h2>
          {sortable && choice.sort === 'best' && (
            <p className="text-[13px] text-textItemBlur">Best is the most likes, comments and shares together.</p>
          )}
        </div>
        {sortable && (
          <span className="flex min-w-0 items-center gap-[8px] text-[14px]">
            <label htmlFor={id} className="shrink-0 text-textItemBlur">Sort by</label>
            <select
              id={id}
              value={choice.sort}
              onChange={(e) => onChoice({ sort: e.target.value as Sort })}
              data-testid="post-results-sort"
              className="min-h-[44px] min-w-0 rounded-[10px] border border-newBorder bg-newBgColorInner px-[12px] text-[16px] outline-none focus-visible:border-btnPrimary"
            >
              {Object.entries(SORT_NAMES).map(([key, name]) => (
                <option key={key} value={key}>{name}</option>
              ))}
            </select>
          </span>
        )}
      </div>
      <ul className="flex flex-col divide-y divide-newBorder">
        {data.list.map((post) => (
          <Post key={post.id} post={post} channel={data.channels.find((c) => c.id === post.channelId)} timezone={data.timezone} />
        ))}
      </ul>
      {data.more > 0 &&
        (choice.limit < POSTS_MAX ? (
          <span className="self-start">
            <Button testId="post-results-more" disabled={loading} onClick={() => onChoice({ limit: Math.min(POSTS_MAX, choice.limit + POSTS_SHOWN) })}>
              {loading ? 'Loading…' : 'Show more posts'}
            </Button>
          </span>
        ) : (
          <p className="text-[14px] text-textItemBlur">
            And {posts(data.more)} more, in <Link href="/launches" className="underline">your calendar</Link>.
          </p>
        ))}
    </Card>
  );
};

const GoodToKnow: FC = () => (
  <Card testId="post-results-good-to-know">
    <h2 className="text-[17px] font-[600]">Good to know</h2>
    <ul className="flex list-disc flex-col gap-[6px] ps-[20px] text-[14px] leading-[1.6] text-textItemBlur">
      <li>“We don’t know” means a platform hasn’t given us that number. It doesn’t mean nobody did it.</li>
      <li>Platforms count views in different ways, so compare a post’s views with others on the same channel.</li>
      <li>Clicks can be taps anywhere on a post, not only on a link.</li>
      <li>Posts you’ve deleted here, or on a channel you’ve disconnected, aren’t included.</li>
    </ul>
  </Card>
);

const Pill: FC<{ on: boolean; onClick: () => void; testId: string; children: ReactNode }> = ({ on, onClick, testId, children }) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    data-testid={testId}
    className={clsx(
      'flex min-h-[44px] shrink-0 items-center gap-[8px] rounded-[10px] border px-[14px] text-[14px] font-[500] focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2',
      on ? 'border-btnPrimary bg-btnPrimary text-white' : 'border-newBorder bg-newBgColor'
    )}
  >
    {children}
  </button>
);

const Choices: FC<{ choice: Choice; channels: ChannelResults[]; onChoice: (choice: Partial<Choice>) => void }> = ({ choice, channels, onChoice }) => (
  <div className="flex flex-col gap-[12px]">
    <div role="group" aria-label="Period" className="flex gap-[8px]">
      {PERIODS.map((days) => (
        <Pill key={days} on={choice.days === days} onClick={() => onChoice({ days })} testId={`post-results-days-${days}`}>
          {days} days
        </Pill>
      ))}
    </div>
    {channels.length > 1 && (
      <div role="group" aria-label="Channel" className="flex flex-wrap gap-[8px] mobile:-mx-[16px] mobile:flex-nowrap mobile:overflow-x-auto mobile:px-[16px] mobile:py-[4px]">
        <Pill on={!choice.channel} onClick={() => onChoice({ channel: null })} testId="post-results-all">All channels</Pill>
        {channels.map((channel) => (
          <Pill key={channel.id} on={choice.channel === channel.id} onClick={() => onChoice({ channel: channel.id })} testId="post-results-pick">
            <ChannelPicture channel={channel} size={20} />
            <span className="max-w-[180px] truncate">{channel.name}</span>
          </Pill>
        ))}
      </div>
    )}
  </div>
);

const Empty: FC<{ data: PostResults; onChoice: (choice: Partial<Choice>) => void }> = ({ data, onChoice }) => {
  const longer = PERIODS.find((days) => days > data.days);
  const channel = data.channels.find((c) => c.id === data.channel);
  return (
    <Card testId="post-results-empty">
      <h2 className="text-[17px] font-[600]">
        {data.channels.length ? `Nothing went out in the last ${data.days} days${channel ? ` on ${channel.name}` : ''}` : 'Connect a channel first'}
      </h2>
      <p className="text-[15px] leading-[1.6]">
        {data.channels.length
          ? 'Once a post has gone out, you’ll see here how many people saw it, liked it and commented.'
          : 'Once a channel is connected and a post has gone out, you’ll see here how it did.'}
      </p>
      <div className="flex flex-wrap items-center gap-[16px]">
        {data.channels.length > 0 && longer && <Button onClick={() => onChoice({ days: longer })}>Look at {longer} days</Button>}
        <Link href="/launches" className="flex min-h-[44px] items-center text-[15px] underline">Open Calendar</Link>
      </div>
    </Card>
  );
};

const Results: FC<{ data: PostResults; choice: Choice; onChoice: (choice: Partial<Choice>) => void; loading: boolean }> = (props) => {
  const { data, onChoice } = props;
  const channel = data.channels.find((c) => c.id === data.channel);
  if (!data.posts.value) {
    return <Empty data={data} onChoice={onChoice} />;
  }
  return (
    <>
      {data.posts.counted > 0 && <InShort data={data} />}
      {channel ? <ChannelNote channel={channel} /> : <Channels data={data} onPick={(id) => onChoice({ channel: id })} />}
      <Posts {...props} />
      <GoodToKnow />
    </>
  );
};

export const PostResultsPage: FC = () => {
  const [choice, setChoice] = useState<Choice>({ days: 30, sort: 'best', channel: null, limit: POSTS_SHOWN });
  const { data: status } = usePostResultsStatus();
  const { data, error, isLoading, mutate } = useEveryPostResults(choice);
  // the numbers on screen are for another view than the one chosen
  const other = !!data && (data.days !== choice.days || data.sort !== choice.sort || data.channel !== choice.channel);
  // another view starts at the top of its list again
  const onChoice = (next: Partial<Choice>) => setChoice((now) => ({ ...now, limit: POSTS_SHOWN, ...next }));
  return (
    <Shell>
      <ResultsTabs current="/post-results" />
      <div className="flex flex-col gap-[6px]">
        <h1 className="k-display text-[28px] mobile:text-[21px] leading-[1.15]" data-testid="post-results-heading">How your posts did</h1>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">Every post that went out, on every channel.</p>
        {/* without a count, so a screen reader hears it once */}
        <p role="status" className="text-[15px] leading-[1.6]" data-testid="post-results-checking">
          {!!data?.checking.left && 'We’re still getting some of your numbers. They’ll appear here by themselves.'}
        </p>
      </div>
      {status?.on === false ? (
        <Notice testId="post-results-off">
          This page isn’t available yet. <Link href="/launches" className="underline">Open Calendar</Link>
        </Notice>
      ) : error instanceof BusinessSwitchedError ? (
        <Notice tone="attention" testId="post-results-switched">Your business has changed. Reload the page.</Notice>
      ) : !data ? (
        error ? (
          <Notice tone="attention" testId="post-results-error">
            We couldn’t load your posts’ numbers.{' '}
            <button type="button" className="underline" onClick={() => void mutate()}>Try again</button>
          </Notice>
        ) : (
          <div className="flex flex-col gap-[16px]" aria-busy="true" aria-label="Loading">
            <div className="h-[120px] rounded-[18px] bg-newBgLineColor animate-pulse" />
            <div className="h-[220px] rounded-[18px] bg-newBgLineColor animate-pulse" />
          </div>
        )
      ) : (
        <>
          <Choices choice={choice} channels={data.channels} onChoice={onChoice} />
          {data.simulated && (
            <Notice tone="attention" testId="post-results-simulated">
              Test channel, not real posts. These numbers are made up, and nobody saw these posts.
            </Notice>
          )}
          {error && (
            <Notice tone={other ? 'attention' : undefined} testId="post-results-stale">
              {other ? 'We couldn’t load those posts.' : 'We couldn’t get the latest numbers.'}{' '}
              <button type="button" className="underline" onClick={() => void mutate()}>Try again</button>
            </Notice>
          )}
          {/* what was on screen stays while another view loads, but not when that failed */}
          {!(error && other) && (
            <div aria-busy={isLoading} className={clsx('flex flex-col gap-[28px] transition-opacity', isLoading && 'opacity-50')}>
              <Results data={data} choice={choice} onChoice={onChoice} loading={isLoading} />
            </div>
          )}
        </>
      )}
    </Shell>
  );
};
