'use client';
// OURS (2026-12-27): "Three posts for your business": a website's address in,
// three Facebook posts out, then an invitation to start the free trial with
// them. Nothing here can post anything (ours/docs/three-posts.md).
import { FC, FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { THREE_POSTS_DAYS, ThreePost, ThreePosts, ThreePostsProblem } from '@gitroom/helpers/ours/three.posts';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalPaths } from '@gitroom/frontend/ours/legal/legal';
import { RobotCheck } from './robot.check';
import { useLinkToken, useThreePosts } from './three.posts.hooks';

const ring =
  'focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0E0E0E]';
const button = clsx(
  'inline-flex min-h-[52px] items-center justify-center rounded-full px-[26px] py-[12px] text-[16px] font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60', ring
);
const quiet = clsx('rounded-[4px] underline underline-offset-4 hover:text-[#FFE15A]', ring);
const panel = 'rounded-[18px] border border-white/10 bg-[#1A1919] p-[24px]';

// What to say when it can't be done, and whether trying again could help.
const PROBLEMS: Record<ThreePostsProblem | 'person' | 'busy' | 'often' | 'gone' | 'mine', string> = {
  address: 'We couldn’t open that address. Check it’s spelt right and that the website is working, then try again.',
  robots: 'That website asks automated readers to stay away, so we haven’t read it. If it’s yours, whoever looks after it can allow us in its robots.txt file.',
  thin: 'We couldn’t find enough on that website to write posts we’d stand behind. A site with a page about what you do and where you are works best.',
  full: 'We’ve given away all the free posts we can for now. Please try again another day.',
  failed: 'Something went wrong while we were writing. Please try again in a few minutes.',
  person: 'We couldn’t confirm that you’re a person. Please try again.',
  busy: 'We’re writing for a few other businesses. Please try again in a minute.',
  often: 'There have been a lot of tries in a short time. Please try again later.',
  gone: `These posts aren’t here any more. We delete them after ${THREE_POSTS_DAYS} days, or they’re already in the account that was started from them.`,
  mine: 'Tick the box to say it’s your website, or that you have permission to use it.',
};

const Heading: FC<{ children: ReactNode; focus?: boolean }> = ({ children, focus }) => {
  const heading = useRef<HTMLHeadingElement>(null);
  // read out by a screen reader when the page changes under them
  useEffect(() => {
    if (focus) heading.current?.focus();
  }, [focus]);
  return (
    <h1
      ref={heading} tabIndex={-1} data-testid="three-posts-heading"
      className="k-display text-[30px] leading-[1.2] outline-none [overflow-wrap:anywhere] sm:text-[42px]"
    >
      {children}
    </h1>
  );
};

const Highlight: FC<{ children: ReactNode }> = ({ children }) => (
  <span className="rounded-[8px] bg-[#FFE15A] box-decoration-clone px-[10px] text-[#121212]">{children}</span>
);

// One post and what it rests on, so it is clear what they get. A made-up
// business, and it says so.
const Example: FC = () => (
  <section aria-labelledby="three-posts-example" className="flex flex-col gap-[18px] border-t border-white/10 pt-[40px]">
    <h2 id="three-posts-example" className="text-[20px] font-semibold leading-[1.3]">What you get: an example for a made-up bakery</h2>
    <div className="grid items-start gap-[24px] lg:grid-cols-[1.1fr_1fr] lg:gap-[40px]">
      <PostCard
        businessName="Harbour Lane Bakery"
        when="For Monday"
        text={'Two sisters and a lot of sourdough.\n\nWe’ve been baking for our neighbours since 2009. Need a celebration cake? We make those to order too. Pop in or give us a ring.'}
      />
      <div className="flex flex-col gap-[12px] text-[15px] leading-[1.55]">
        <h3 className="font-semibold">Where this came from</h3>
        <ul className="flex flex-col gap-[10px] text-white/85">
          <li>“Started by two sisters, we bake for neighbours across Exampletown” on the About page</li>
          <li>“baking sourdough and pastries every morning since 2009” on the homepage</li>
          <li>“Celebration cakes to order” on the services page</li>
        </ul>
      </div>
    </div>
  </section>
);

const Start: FC<{ siteKey?: string; problem?: ThreePostsProblem | 'gone'; website?: string; onStarted: (token: string) => void }> = ({
  siteKey, problem, website: tried, onStarted,
}) => {
  const fetch = useFetch();
  const [error, setError] = useState<keyof typeof PROBLEMS | undefined>(problem);
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<string>();
  // a new check for every try: each answer works once
  const [tries, setTries] = useState(0);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const website = String(form.get('website') || '').trim();
    if (!website) return setError('address');
    if (!form.get('mine')) return setError('mine');
    setBusy(true);
    setError(undefined);
    try {
      const res = await fetch('/ours/three-posts', {
        method: 'POST', body: JSON.stringify({ website, mine: true, check }),
      });
      if (res.ok) return onStarted((await res.json()).token);
      setError(({ 400: 'address', 403: 'person', 409: 'full', 429: 'often', 503: 'busy' } as const)[res.status] || 'failed');
    } catch {
      setError('failed');
    }
    setBusy(false);
    setCheck(undefined);
    setTries((n) => n + 1);
  };

  return (
    <div className="flex flex-col gap-[56px]">
      <div className="grid items-start gap-[40px] lg:grid-cols-[1.1fr_1fr]">
        <div className="flex flex-col gap-[20px]">
          <Heading>
            <Highlight>Three posts</Highlight> for your business, free
          </Heading>
          <p className="max-w-[520px] text-[18px] leading-[1.55] text-white/85">
            Give us your website’s address. We’ll read a few of its pages and write three Facebook posts from what it says.
          </p>
          <ul className="flex flex-col gap-[10px] text-[16px] leading-[1.5]">
            {[
              'No account or card needed',
              'Every post shows which page it came from',
              'Nothing is posted anywhere. You decide what to do with them',
            ].map((line) => (
              <li key={line} className="flex gap-[12px]">
                <svg className="mt-[3px] shrink-0 text-[#FFE15A]" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {line}
              </li>
            ))}
          </ul>
        </div>
        <form noValidate onSubmit={submit} className={clsx(panel, 'flex min-w-0 flex-col gap-[18px]')}>
          {error && (
            <p
              role="alert" data-testid="three-posts-problem"
              className="rounded-[10px] border border-amber-400/40 bg-amber-500/10 px-[16px] py-[12px] text-[15px] leading-[1.5] text-amber-100"
            >
              {PROBLEMS[error]}
            </p>
          )}
          <label className="text-[15px] font-medium">
            Your website
            <input
              name="website" type="text" inputMode="url" autoComplete="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              maxLength={300} required disabled={busy} defaultValue={tried} placeholder="yourbusiness.co.uk"
              className="mt-[8px] block min-h-[52px] w-full rounded-[10px] border border-white/20 bg-[#0E0E0E] px-[14px] text-[16px] text-white placeholder:text-[#9C9C9C] focus-visible:border-[#FFE15A] focus-visible:ring-2 focus-visible:ring-[#FFE15A]"
            />
          </label>
          <label className="flex cursor-pointer gap-[12px] text-[15px] leading-[1.5]">
            <input name="mine" type="checkbox" required disabled={busy} className={clsx('mt-[2px] h-[20px] w-[20px] shrink-0 accent-[#FFE15A]', ring)} />
            This is my business’s website, or I have permission to use it.
          </label>
          {siteKey && <RobotCheck key={tries} siteKey={siteKey} onAnswer={setCheck} />}
          <button type="submit" disabled={busy || (!!siteKey && !check)} className={button} style={{ backgroundColor: brand.colour }}>
            {busy ? 'Starting…' : 'Write my three posts'}
          </button>
          <p className="text-[13px] leading-[1.55] text-white/70">
            We read up to four pages, and AI from Anthropic writes from them. We delete the posts after {THREE_POSTS_DAYS} days unless you
            start a trial with them. <a href={legalPaths.privacy} className={quiet}>Privacy policy</a>
          </p>
        </form>
      </div>
      <Example />
    </div>
  );
};

const Working: FC<{ state: 'reading' | 'writing' }> = ({ state }) => (
  <div className="mx-auto flex max-w-[560px] flex-col gap-[24px]">
    <Heading focus>Writing your three posts</Heading>
    <ol className={clsx(panel, 'flex flex-col gap-[18px] text-[17px]')}>
      {[
        { key: 'reading', label: 'Reading your website' },
        { key: 'writing', label: 'Writing your posts and checking them against it' },
      ].map(({ key, label }) => {
        const now = key === state;
        const done = key === 'reading' && state === 'writing';
        return (
          <li key={key} aria-current={now ? 'step' : undefined} className={clsx('flex items-center gap-[14px]', !now && !done && 'text-white/60')}>
            <span
              aria-hidden="true"
              className={clsx(
                'h-[14px] w-[14px] shrink-0 rounded-full',
                now ? 'bg-[#FFE15A] motion-safe:animate-pulse' : done ? 'bg-[#FFE15A]' : 'border-[2px] border-white/40'
              )}
            />
            <span>{label}{done && <span className="sr-only"> (done)</span>}</span>
          </li>
        );
      })}
    </ol>
    <p role="status" className="text-[15px] leading-[1.55] text-white/80">
      This can take a minute or two. You can leave this page open and come back to it.
    </p>
  </div>
);

// Drawn like a post on Facebook. None of our own highlights go on it.
const PostCard: FC<{ businessName: string; when: string; text: string }> = ({ businessName, when, text }) => (
  <article className="flex flex-col gap-[14px] rounded-[14px] bg-white p-[18px] text-[#1c1e21]">
    <div className="flex items-center gap-[10px]">
      <span aria-hidden="true" className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full bg-[#E4E6EB] text-[17px] font-semibold">
        {businessName.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0">
        <p className="text-[15px] font-semibold leading-[1.3] [overflow-wrap:anywhere]">{businessName}</p>
        <p className="text-[13px] text-[#5b5f65]">{when}</p>
      </div>
    </div>
    <p className="whitespace-pre-line text-[15px] leading-[1.5] [overflow-wrap:anywhere]">{text}</p>
  </article>
);

const Post: FC<{ post: ThreePost; businessName: string }> = ({ post, businessName }) => {
  const [copied, setCopied] = useState<boolean>();
  return (
    <li className="flex min-w-0 flex-col gap-[12px]" data-testid="three-posts-post">
      <PostCard businessName={businessName} when={`For ${dayjs(post.date).format('dddd DD/MM/YYYY')}`} text={post.text} />
      <div className="flex flex-wrap items-start justify-between gap-[12px] text-[14px]">
        {!!post.from.length && (
          <details className="min-w-0 flex-1">
            <summary className={clsx(quiet, 'cursor-pointer')}>Where this came from</summary>
            <ul className="mt-[10px] flex flex-col gap-[10px] leading-[1.5] text-white/85">
              {post.from.map((source, index) => (
                <li key={index} className="[overflow-wrap:anywhere]">
                  “{source.quote}”{' '}
                  <a href={source.url} target="_blank" rel="noopener noreferrer nofollow" className={quiet}>
                    Open the page<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          </details>
        )}
        <button
          type="button" className={quiet}
          onClick={() =>
            navigator.clipboard.writeText(post.text).then(() => setCopied(true), () => setCopied(false))}
        >
          <span aria-live="polite">{copied ? 'Copied' : copied === false ? 'Couldn’t copy' : 'Copy'}</span>
        </button>
      </div>
    </li>
  );
};

const Ready: FC<{ result: Extract<ThreePosts, { state: 'ready' }>; trialHref: string; onAgain: () => void }> = ({
  result, trialHref, onAgain,
}) => {
  const { posts, businessName } = result;
  const count = ['', 'One post', 'Two posts', 'Three posts'][posts.length];
  return (
    <div className="flex flex-col gap-[32px]">
      <div className="flex flex-col gap-[14px]">
        <Heading focus><Highlight>{count}</Highlight> for {businessName}</Heading>
        <p className="max-w-[680px] text-[17px] leading-[1.55] text-white/85">
          {result.demo ? 'Put together' : 'Written by AI'} from your website. Read {posts.length === 1 ? 'it' : 'each one'} before you use it, in case a page is out of date.
          {posts.length < 3 && ' We left out anything your website didn’t back up, so there are fewer than three.'}
        </p>
        {result.demo && (
          <p className="self-start rounded-[10px] border border-amber-400/40 bg-amber-500/10 px-[16px] py-[10px] text-[14px] text-amber-100" data-testid="three-posts-demo">
            Test version: a stand-in made these posts. No AI was used.
          </p>
        )}
      </div>
      <ul className="grid items-start gap-[24px] md:grid-cols-2 lg:grid-cols-3">
        {posts.map((post, index) => <Post key={index} post={post} businessName={businessName} />)}
      </ul>
      <section aria-labelledby="three-posts-trial" className={clsx(panel, 'grid items-center gap-[24px] lg:grid-cols-[1.4fr_1fr]')}>
        <div className="flex flex-col gap-[10px]">
          <h2 id="three-posts-trial" className="k-display text-[24px] leading-[1.25]">Put them on your calendar</h2>
          <p className="text-[16px] leading-[1.6] text-white/85">
            Start a free trial and {posts.length === 1 ? 'this post is' : 'these posts are'} waiting in your account. Connect your Facebook
            Page, change any words you like and choose when each one goes out. Nothing is posted until you schedule it.
          </p>
          <p className="text-[14px] leading-[1.6] text-white/70">
            {posts.length === 1 ? 'This is a free sample' : 'These are a free sample'}. After {posts.length === 1 ? 'it' : 'them'}, you write
            your own posts and {brand.name} puts them out on time.
          </p>
        </div>
        <div className="flex flex-col gap-[12px]">
          <a href={trialHref} className={button} style={{ backgroundColor: brand.colour }} data-testid="three-posts-trial">
            Start my free trial
          </a>
          <p className="text-[14px] leading-[1.55]">
            7-day free trial, then from £29 a month, charged automatically unless you cancel. You need to add a card.
          </p>
          <p className="text-[13px] leading-[1.55] text-white/70">
            Cancel within 14 days of your first payment and we refund it in full. We email you a reminder before that payment, and an earlier
            one too if you pay by the year. Each yearly renewal gets the same 14 days. It’s all in our{' '}
            <a href={`${legalPaths.terms}#fees`} className={quiet}>terms</a>.
          </p>
        </div>
      </section>
      <p className="text-[14px] leading-[1.6] text-white/75">
        Keep this page’s address if you want to come back. We delete the posts after {THREE_POSTS_DAYS} days unless you start a trial with
        them. <button type="button" className={quiet} onClick={onAgain}>Try another website</button>
      </p>
    </div>
  );
};

export const ThreePostsPage: FC<{ source?: string; siteKey?: string }> = ({ source, siteKey }) => {
  const { token, go } = useLinkToken();
  const { data, error, mutate } = useThreePosts(token);

  // the address hasn't been read yet, or its posts are on their way
  if (token === undefined || (token && !data && !error)) {
    return <p role="status" className="text-[16px] text-white/80">Opening…</p>;
  }
  if (token && data?.state === 'ready') {
    return (
      <Ready
        result={data}
        // a full load, so the sign-up page finds the posts in its address
        trialHref={`/auth/trial${source ? `?from=${source}` : ''}#posts=${token}`}
        onAgain={() => go(null)}
      />
    );
  }
  if (token && (data?.state === 'reading' || data?.state === 'writing')) return <Working state={data.state} />;
  if (token && !data) {
    return (
      <div className="flex max-w-[560px] flex-col items-start gap-[20px]">
        <Heading focus>We couldn’t open your posts</Heading>
        <p className="text-[16px] leading-[1.55] text-white/85">Check your connection and try again. They’re still saved.</p>
        <button type="button" className={button} style={{ backgroundColor: brand.colour }} onClick={() => mutate()}>Try again</button>
      </div>
    );
  }
  return (
    <Start
      key={token || 'new'}
      siteKey={siteKey}
      website={data?.state === 'failed' ? data.website : undefined}
      problem={data?.state === 'failed' ? data.problem : data?.state === 'gone' ? 'gone' : undefined}
      onStarted={go}
    />
  );
};
