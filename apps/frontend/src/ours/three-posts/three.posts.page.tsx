'use client';
// OURS (2026-12-27): free posts before signing up: one to three photos of their
// work in, or a website's address, and the Facebook posts Kanosena would write
// out, then an invitation to start the free trial with them. Nothing here can
// post anything (ours/docs/three-posts.md).
import { FC, FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  NotUsed, THREE_POSTS_ABOUT_MAX, THREE_POSTS_DAYS, THREE_POSTS_PHOTOS, ThreePost, ThreePosts, ThreePostsProblem,
} from '@gitroom/helpers/ours/three.posts';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalPaths } from '@gitroom/frontend/ours/legal/legal';
import { smallerCopy } from '@gitroom/frontend/ours/photo-posts/photo.posts.hooks';
import { ChoosePhotos, DropPhotos } from '@gitroom/frontend/ours/photo-posts/photo.posts.picker';
import { RobotCheck } from './robot.check';
import { useLinkToken, useThreePosts } from './three.posts.hooks';
import { forgetPhotos, keepPhotos, KeptPhoto, useKeptPhotos } from './three.posts.photos';

const ring =
  'focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0E0E0E]';
const button = clsx(
  'inline-flex min-h-[52px] items-center justify-center rounded-full px-[26px] py-[12px] text-[16px] font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60', ring
);
const quiet = clsx('rounded-[4px] underline underline-offset-4 hover:text-[#FFE15A]', ring);
const panel = 'rounded-[18px] border border-white/10 bg-[#1A1919] p-[24px]';
// on a phone the form comes straight after the words, with the ticks under it
const sides = 'grid items-start gap-x-[40px] gap-y-[28px] lg:grid-cols-[1.1fr_1fr] lg:grid-rows-[auto_1fr] lg:gap-y-[20px]';
const formSide = 'flex min-w-0 flex-col gap-[16px] lg:col-start-2 lg:row-span-2 lg:row-start-1';
const field =
  'mt-[8px] block min-h-[52px] w-full rounded-[10px] border border-white/20 bg-[#0E0E0E] px-[14px] text-[16px] text-white placeholder:text-[#9C9C9C] focus-visible:border-[#FFE15A] focus-visible:ring-2 focus-visible:ring-[#FFE15A]';

// What to say when it can't be done, and whether trying again could help.
type Problem = ThreePostsProblem | 'person' | 'busy' | 'often' | 'gone' | 'mine' | 'none' | 'file' | 'about' | 'rights';
const PROBLEMS: Record<Problem, string> = {
  address: 'We couldn’t open that address. Check it’s spelt right and that the website is working. Some websites also turn away automated readers like ours.',
  robots: 'That website asks automated readers to stay away, so we haven’t read it. If it’s yours, whoever looks after it can allow us in its robots.txt file.',
  thin: 'We couldn’t find enough on that website to write posts we’d stand behind. A site with a page about what you do and where you are works best.',
  full: 'We’ve given away all the free posts we can for now. Please try again another day.',
  failed: 'Something went wrong while we were writing. Please try again in a few minutes.',
  person: 'We couldn’t confirm that you’re a person. Please try again.',
  busy: 'We can’t start just now. Please try again in a minute.',
  often: 'There have been a lot of tries in a short time. Please try again later.',
  gone: `These posts aren’t here any more. We delete them after ${THREE_POSTS_DAYS} days, or they’re already in the account that was started from them.`,
  mine: 'Tick the box to say it’s your website, or that you have permission to use it.',
  photos: 'We couldn’t make a post we’d stand behind from these photos.',
  none: 'Add at least one photo of your work.',
  file: 'We couldn’t open one of those photos. Try another one, saved as a JPG or PNG.',
  about: 'Tell us what your business does, in a few words.',
  rights: 'Tick the box to say the photos are yours, or that you have permission to use them.',
};
// Nothing they can put right on the form, so it also shows the way on: before
// the form when there's no point trying again today, after its button otherwise.
const DONE: Problem[] = ['full', 'often'];
const AGAIN: Problem[] = ['failed', 'person', 'busy'];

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

const Lines: FC<{ lines: string[] }> = ({ lines }) => (
  <ul className="flex flex-col gap-[10px] text-[16px] leading-[1.5]">
    {lines.map((line) => (
      <li key={line} className="flex gap-[12px]">
        <svg className="mt-[3px] shrink-0 text-[#FFE15A]" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {line}
      </li>
    ))}
  </ul>
);

const Why: FC<{ notUsed: NotUsed[]; photos: KeptPhoto[] }> = ({ notUsed, photos }) => (
  <>
    <ul className="flex flex-col gap-[10px]" data-testid="three-posts-not-used">
      {notUsed.map(({ photo, reason }) => (
        <li key={photo} className="flex items-center gap-[12px]">
          {photos[photo - 1] && (
            <img src={photos[photo - 1].url} alt={`Photo ${photo}`} className="h-[56px] w-[56px] shrink-0 rounded-[8px] object-cover" />
          )}
          <span>
            {!photos[photo - 1] && <span className="font-semibold">Photo {photo}: </span>}
            {/^[^.]+\?$/.test(reason) ? `We weren’t sure, so we didn’t guess. In the app we’d ask you: “${reason}”` : reason}
          </span>
        </li>
      ))}
    </ul>
    {notUsed.some(({ reason }) => reason.endsWith('?')) && <p>You answer in the app, and we write the post from what you say.</p>}
  </>
);

// What the trial does with their next photos.
const OnePress: FC = () => (
  <p className="text-[16px] leading-[1.6]">
    Choose up to 20 photos from your phone. With one press, {brand.name} writes the posts and schedules them for Facebook and
    Instagram, a post a day from the next day. You see the whole list, can change or undo any of
    it, and can ask to approve every post first.
  </p>
);

// The way into the free trial, always with what it costs.
const Trial: FC<{ href: string }> = ({ href }) => (
  <>
    <p className="text-[16px] font-semibold leading-[1.5]">
      £0 today. We email you a reminder before the first payment, and refund it in full if you cancel within 14 days of it.
    </p>
    <a href={href} className={button} style={{ backgroundColor: brand.colour }} data-testid="three-posts-trial">
      Start my free trial
    </a>
    <p className="text-[15px] leading-[1.55]">
      7-day free trial, then from £29 a month, charged automatically unless you cancel on the Plan and usage page. You need to add a
      card.
    </p>
    <p className="text-[13px] leading-[1.55] text-white/70">
      Cancel within 14 days of your first payment and we refund it in full. We email you a reminder before that payment, and an earlier
      one too if you pay by the year. Each yearly renewal gets the same 14 days. It’s all in our{' '}
      <a href={`${legalPaths.terms}#fees`} className={quiet}>terms</a>.
    </p>
  </>
);

// What both ways in share: sending it, what went wrong, the robot check and
// the button. ask: answers a problem to show, or what to send.
const Form: FC<{
  siteKey?: string;
  problem?: Problem;
  // under the problem, when there is more to say
  why?: ReactNode;
  // the way on, when the form can't help them
  onward: ReactNode;
  // something it needs isn't ready yet
  waiting?: boolean;
  path: string;
  // what a 400 means here
  refused: Problem;
  button: string;
  small: ReactNode;
  children: (busy: boolean) => ReactNode;
  ask: (form: FormData, check?: string) => Problem | BodyInit;
  onStarted: (started: { id: string; token: string }) => void | Promise<void>;
}> = ({ siteKey, problem, why, onward, waiting, path, refused, button: label, small, children, ask, onStarted }) => {
  const fetch = useFetch();
  // a new object every time, so the same problem twice is shown twice
  const [error, setError] = useState(problem && { problem });
  const wrong = useRef<HTMLDivElement>(null);
  // on a phone it can be out of sight, and look as if nothing happened
  useEffect(() => {
    if (!error) return;
    wrong.current?.scrollIntoView({ block: 'center' });
    wrong.current?.focus({ preventScroll: true });
  }, [error]);
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<string>();
  // a new check for every try: each answer works once
  const [tries, setTries] = useState(0);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || waiting) return;
    const body = ask(new FormData(event.currentTarget), check);
    if (typeof body === 'string' && body in PROBLEMS) return setError({ problem: body as Problem });
    setBusy(true);
    setError(undefined);
    try {
      const res = await fetch(path, { method: 'POST', body: body as BodyInit });
      if (res.ok) return await onStarted(await res.json());
      const problems = { 400: refused, 403: 'person', 409: 'full', 413: 'file', 429: 'often', 503: 'busy' } as const;
      setError({ problem: problems[res.status as keyof typeof problems] || 'failed' });
    } catch {
      setError({ problem: 'failed' });
    }
    setBusy(false);
    setCheck(undefined);
    setTries((n) => n + 1);
  };

  const done = !!error && DONE.includes(error.problem);
  const again = !!error && AGAIN.includes(error.problem);
  return (
    <form noValidate onSubmit={submit} className={clsx(panel, 'flex min-w-0 flex-col gap-[18px]')}>
      {error && (
        <div
          ref={wrong} tabIndex={-1} role="alert" data-testid="three-posts-problem"
          className="flex flex-col gap-[10px] rounded-[10px] border border-amber-400/40 bg-amber-500/10 px-[16px] py-[12px] text-[15px] leading-[1.5] text-amber-100 outline-none"
        >
          <p>{PROBLEMS[error.problem]}</p>
          {['photos', 'address', 'robots', 'thin'].includes(error.problem) && why}
        </div>
      )}
      {done && onward}
      {children(busy)}
      {siteKey && <RobotCheck key={tries} siteKey={siteKey} onAnswer={setCheck} onward={!done && !again && onward} />}
      <button type="submit" disabled={busy || waiting || (!!siteKey && !check)} className={button} style={{ backgroundColor: brand.colour }}>
        {busy ? 'Starting…' : label}
      </button>
      {again && onward}
      <div className="flex flex-col gap-[8px] text-[13px] leading-[1.55] text-white/70">
        {small}
        <p>
          We delete the posts after {THREE_POSTS_DAYS} days unless you start a trial with them.{' '}
          <a href={legalPaths.privacy} className={quiet}>Privacy policy</a>
        </p>
      </div>
    </form>
  );
};

const Tick: FC<{ name: string; busy: boolean; children: ReactNode }> = ({ name, busy, children }) => (
  <label className="flex cursor-pointer gap-[12px] text-[15px] leading-[1.5]">
    <input name={name} type="checkbox" required disabled={busy} className={clsx('mt-[2px] h-[20px] w-[20px] shrink-0 accent-[#FFE15A]', ring)} />
    <span>{children}</span>
  </label>
);

type Failed = Extract<ThreePosts, { state: 'failed' }>;
interface StartProps {
  siteKey?: string;
  onward: ReactNode;
  // the try that didn't work, if there was one
  before?: Failed;
  gone?: boolean;
  // the other way in, when there is one
  onOther?: () => void;
  onStarted: (token: string) => void;
}

const FromPhotos: FC<StartProps & { kept: KeptPhoto[] }> = ({ siteKey, onward, before, gone, onOther, onStarted, kept }) => {
  const [photos, setPhotos] = useState<KeptPhoto[]>(kept);
  const [opening, setOpening] = useState(false);
  const [note, setNote] = useState<string>();
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  // Made smaller here, which also takes out where each one was taken.
  const add = async (files: File[]) => {
    if (opening) return;
    const taken = files.slice(0, THREE_POSTS_PHOTOS - photos.length);
    setOpening(true);
    const copies = await Promise.all(taken.map((file) => smallerCopy(file).catch((): null => null)));
    setOpening(false);
    const fresh = copies.filter((copy): copy is Blob => !!copy).map((blob) => ({ blob, url: URL.createObjectURL(blob) }));
    urls.current.push(...fresh.map(({ url }) => url));
    setPhotos((now) => [...now, ...fresh].slice(0, THREE_POSTS_PHOTOS));
    setNote(
      fresh.length < taken.length
        ? PROBLEMS.file
        : files.length > taken.length
        ? `${THREE_POSTS_PHOTOS} photos at most here. In the app it’s 20 at a time.`
        : undefined
    );
  };

  return (
    <div className={sides}>
      <div className="flex flex-col gap-[20px]">
        <Heading>
          <Highlight>Your photos</Highlight> as posts, free
        </Heading>
        <p className="max-w-[520px] text-[18px] leading-[1.55] text-white/85">
          Add one to three photos of your work. We’ll write the Facebook posts for them, the way the app does for Facebook and
          Instagram, so you can judge them before you sign up.
        </p>
      </div>
      <div className={formSide}>
        <Form
          siteKey={siteKey} onward={onward} problem={gone ? 'gone' : before?.problem} waiting={opening}
          why={!!before?.notUsed?.length && <Why notUsed={before.notUsed} photos={kept} />}
          path="/ours/three-posts/photos" refused="file" button="Write my posts"
          small={
            <p>
              Claude, an AI service from Anthropic, looks at your photos and writes from them. A copy stays in your own browser, so you can
              see them with your posts.
            </p>
          }
          ask={(form, check) => {
            const about = String(form.get('about') || '').trim();
            if (!photos.length) return 'none';
            if (about.length < 3) return 'about';
            if (!form.get('rights')) return 'rights';
            const body = new FormData();
            body.append('about', about);
            body.append('mine', 'true');
            if (check) body.append('check', check);
            photos.forEach(({ blob }, i) => body.append('photos', blob, `${i + 1}.jpg`));
            return body;
          }}
          onStarted={async ({ id, token }) => {
            await keepPhotos(id, photos.map(({ blob }) => blob));
            if (before) void forgetPhotos(before.id);
            onStarted(token);
          }}
        >
          {(busy) => (
            <>
              <DropPhotos
                testId="three-posts-drop" onChosen={(files) => !busy && add(files)}
                className="flex flex-col gap-[12px] rounded-[14px] border border-dashed border-white/30 p-[16px]"
              >
                {!!photos.length && (
                  <ul className="grid grid-cols-3 gap-[10px]" aria-label="Your photos">
                    {photos.map(({ url }, i) => (
                      <li key={url} className="flex flex-col gap-[6px]" data-testid="three-posts-photo">
                        <img src={url} alt={`Photo ${i + 1}`} className="aspect-square w-full rounded-[10px] object-cover" />
                        <button
                          type="button" disabled={busy} className={clsx(quiet, 'min-h-[32px] text-[14px]')}
                          onClick={() => {
                            setPhotos(photos.filter((p) => p.url !== url));
                            setNote(undefined);
                          }}
                        >
                          Remove<span className="sr-only"> photo {i + 1}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {photos.length < THREE_POSTS_PHOTOS && !busy && (
                  <ChoosePhotos
                    testId="three-posts-choose" onChosen={add}
                    className={clsx('min-h-[52px] rounded-[10px] bg-[#FFE15A] px-[18px] text-[16px] font-semibold text-[#121212] hover:opacity-95', ring)}
                  >
                    {opening ? 'Opening…' : photos.length ? 'Add another photo' : 'Choose photos'}
                  </ChoosePhotos>
                )}
                <p role="status" className={clsx('text-[14px] leading-[1.5] text-amber-100', !note && 'sr-only')}>{note}</p>
              </DropPhotos>
              <label className="text-[15px] font-medium">
                What does your business do, and where?
                <input
                  name="about" type="text" maxLength={THREE_POSTS_ABOUT_MAX} required disabled={busy} defaultValue={before?.about}
                  placeholder="Plumber in Leeds" className={field}
                />
              </label>
              <Tick name="rights" busy={busy}>I took these photos, or I have permission to use them.</Tick>
            </>
          )}
        </Form>
        {onOther && (
          <button type="button" className={clsx(quiet, 'min-h-[44px] self-start text-[15px]')} onClick={onOther}>
            No photos to hand? Use your website instead
          </button>
        )}
      </div>
      <Lines
        lines={[
          'No account or card needed',
          'We never store your photos. The AI service that reads them deletes them within 30 days, or later if the law or its usage policy needs it',
          'We tell you if we spot a face, a child, a number plate or something unsafe',
          'Nothing is posted anywhere. You decide what to do with them',
        ]}
      />
    </div>
  );
};

const FromWebsite: FC<StartProps> = ({ siteKey, onward, before, gone, onOther, onStarted }) => (
  <div className="flex flex-col gap-[56px]">
    <div className={sides}>
      <div className="flex flex-col gap-[20px]">
        <Heading>
          <Highlight>Three posts</Highlight> for your business, free
        </Heading>
        <p className="max-w-[520px] text-[18px] leading-[1.55] text-white/85">
          Give us your website’s address. We’ll read a few of its pages and write three Facebook posts from what it says.
        </p>
      </div>
      <div className={formSide}>
        <Form
          siteKey={siteKey} onward={onward} problem={gone ? 'gone' : before?.problem}
          path="/ours/three-posts" refused="address" button="Write my three posts"
          why={onOther && <p>No website, or only a page on social media? You can use photos of your work instead, just below.</p>}
          small={<p>We read up to four pages, and AI from Anthropic writes from them.</p>}
          ask={(form, check) => {
            const website = String(form.get('website') || '').trim();
            if (!website) return 'address';
            if (!form.get('mine')) return 'mine';
            return JSON.stringify({ website, mine: true, check });
          }}
          onStarted={({ token }) => onStarted(token)}
        >
          {(busy) => (
            <>
              <label className="text-[15px] font-medium">
                Your website
                <input
                  name="website" type="text" inputMode="url" autoComplete="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  maxLength={300} required disabled={busy} defaultValue={before?.website} placeholder="yourbusiness.co.uk" className={field}
                />
              </label>
              <Tick name="mine" busy={busy}>This is my business’s website, or I have permission to use it.</Tick>
            </>
          )}
        </Form>
        {onOther && (
          <button type="button" className={clsx(quiet, 'min-h-[44px] self-start text-[15px]')} onClick={onOther}>
            Have photos of your work? Use those instead
          </button>
        )}
      </div>
      <Lines
        lines={[
          'No account or card needed',
          'Every post shows which page it came from',
          'Nothing is posted anywhere. You decide what to do with them',
        ]}
      />
    </div>
    <Example />
  </div>
);

const Working: FC<{ state: 'reading' | 'writing'; photos: boolean }> = ({ state, photos }) => (
  <div className="mx-auto flex max-w-[560px] flex-col gap-[24px]">
    <Heading focus>{photos ? 'Writing your posts' : 'Writing your three posts'}</Heading>
    <ol className={clsx(panel, 'flex flex-col gap-[18px] text-[17px]')}>
      {[
        { key: 'reading', label: photos ? 'Looking at your photos and writing' : 'Reading your website' },
        { key: 'writing', label: photos ? 'Checking every post against your photos' : 'Writing your posts and checking them against it' },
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

const Copy: FC<{ text: () => string; label: string }> = ({ text, label }) => {
  const [copied, setCopied] = useState<boolean>();
  return (
    <button
      type="button" className={quiet}
      onClick={() => navigator.clipboard.writeText(text()).then(() => setCopied(true), () => setCopied(false))}
    >
      <span aria-live="polite">{copied ? 'Copied' : copied === false ? 'Couldn’t copy' : label}</span>
    </button>
  );
};

// Drawn like a post on Facebook. None of our own highlights go on it.
const PostCard: FC<{ businessName: string; when: string; text: string; photos?: string[] }> = ({ businessName, when, text, photos }) => (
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
    {!!photos?.length && (
      <div className={clsx('grid gap-[4px]', photos.length > 1 && 'grid-cols-2')}>
        {photos.map((url, i) => (
          <img
            key={url} src={url} alt={photos.length > 1 ? `Your photo, ${i + 1} of ${photos.length} in this post` : 'Your photo'}
            className={clsx('max-h-[420px] w-full rounded-[8px] object-cover', photos.length === 3 && i === 0 && 'col-span-2')}
          />
        ))}
      </div>
    )}
  </article>
);

const Post: FC<{ post: ThreePost; businessName: string; photos: KeptPhoto[] }> = ({ post, businessName, photos }) => {
  return (
    <li className="flex min-w-0 flex-col gap-[12px]" data-testid="three-posts-post">
      {post.ask && (
        <div
          className="rounded-[10px] border border-amber-400/40 bg-amber-500/10 px-[16px] py-[12px] text-[15px] leading-[1.5] text-amber-100"
          data-testid="three-posts-ask"
        >
          <p className="font-semibold">In the app, this one would wait for your yes</p>
          <p>{post.ask}</p>
        </div>
      )}
      <PostCard
        businessName={businessName} when={`For ${dayjs(post.date).format('dddd DD/MM/YYYY')}`} text={post.text}
        photos={(post.photos || []).flatMap((n) => photos[n - 1]?.url || [])}
      />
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
        <Copy text={() => post.text} label="Copy" />
      </div>
    </li>
  );
};

const Ready: FC<{
  result: Extract<ThreePosts, { state: 'ready' }>;
  photos: KeptPhoto[];
  // the app writes posts from photos, so more of them come with the trial
  photosOn: boolean;
  trialHref: string;
  onAgain: () => void;
}> = ({ result, photos, photosOn, trialHref, onAgain }) => {
  const { posts, website, notUsed } = result;
  const one = posts.length === 1;
  const count = ['', 'One post', 'Two posts', 'Three posts'][posts.length];
  return (
    <div className="flex flex-col gap-[32px]">
      <div className="flex flex-col gap-[14px]">
        <Heading focus><Highlight>{count}</Highlight> {website ? `for ${result.businessName}` : 'from your photos'}</Heading>
        <p className="max-w-[680px] text-[17px] leading-[1.55] text-white/85">
          {result.demo ? 'Put together' : 'Written by AI'} from {website ? 'your website' : 'what can be seen in your photos'}. Read{' '}
          {one ? 'it' : 'each one'} before you use it{website && ', in case a page is out of date'}.
          {website && posts.length < 3 && ' We left out anything your website didn’t back up, so there are fewer than three.'}
        </p>
        {result.demo && (
          <p className="self-start rounded-[10px] border border-amber-400/40 bg-amber-500/10 px-[16px] py-[10px] text-[14px] text-amber-100" data-testid="three-posts-demo">
            Test version: a stand-in made these posts. No AI was used.
          </p>
        )}
        {!website && !photos.length && (
          <p className="text-[15px] leading-[1.55] text-white/85" data-testid="three-posts-no-photos">
            Your photos aren’t in this browser, only in the one you added them in. We never keep them.
          </p>
        )}
      </div>
      <ul className="grid items-start gap-[24px] md:grid-cols-2 lg:grid-cols-3">
        {posts.map((post, index) => (
          <Post key={index} post={post} businessName={result.businessName || 'Your business'} photos={photos} />
        ))}
      </ul>
      {!!notUsed?.length && (
        <section aria-labelledby="three-posts-left" className="flex flex-col gap-[10px] text-[15px] leading-[1.55] text-white/85">
          <h2 id="three-posts-left" className="text-[17px] font-semibold text-white">Photos we didn’t use</h2>
          <Why notUsed={notUsed} photos={photos} />
        </section>
      )}
      <section aria-labelledby="three-posts-trial" className={clsx(panel, 'grid items-center gap-[24px] lg:grid-cols-[1.4fr_1fr]')}>
        <div className="flex flex-col gap-[10px]">
          <h2 id="three-posts-trial" className="k-display text-[24px] leading-[1.25]">
            {photosOn ? 'Do the same with your next photos' : 'Put them on your calendar'}
          </h2>
          {photosOn && <OnePress />}
          <p className="text-[16px] leading-[1.6] text-white/85">
            Start a free trial and {one ? 'this post is' : 'these posts are'} waiting in your account. Change any words you like and choose
            when each one goes out.
            {!website && !!photos.length && ' Sign up from this page and your photos come too.'}
          </p>
          {!photosOn && (
            <p className="text-[14px] leading-[1.6] text-white/70">
              {one ? 'This is a free sample' : 'These are a free sample'}. After {one ? 'it' : 'them'}, you write your own posts and{' '}
              {brand.name} puts them out on time.
            </p>
          )}
        </div>
        <div className="flex flex-col gap-[12px]">
          <Trial href={trialHref} />
        </div>
      </section>
      <div className="flex flex-col gap-[8px] text-[14px] leading-[1.6] text-white/75">
        <p>
          Save this page’s link if you want to come back. We delete the posts after {THREE_POSTS_DAYS} days unless you start a trial
          with them.
        </p>
        <p className="flex flex-wrap gap-x-[20px] gap-y-[4px]">
          <Copy text={() => window.location.href} label="Copy the link" />
          <button type="button" className={quiet} onClick={onAgain}>{website ? 'Try another website' : 'Try other photos'}</button>
        </p>
      </div>
    </div>
  );
};

export const ThreePostsPage: FC<{ source?: string; siteKey?: string; photosOn?: boolean }> = ({ source, siteKey, photosOn = false }) => {
  const { token, go } = useLinkToken();
  const { data, error, mutate } = useThreePosts(token);
  const fromPhotos = data && 'about' in data && data.about ? data : undefined;
  const kept = useKeptPhotos(fromPhotos && 'id' in fromPhotos ? fromPhotos.id : undefined);
  const [website, setWebsite] = useState(false);

  const trialHref = `/auth/trial${source ? `?from=${source}` : ''}`;
  // the address hasn't been read yet, or its posts are on their way
  if (token === undefined || (token && !data && !error) || !kept) {
    return <p role="status" className="text-[16px] text-white/80">Opening…</p>;
  }
  if (token && data?.state === 'ready') {
    return (
      <Ready
        result={data}
        photos={kept}
        photosOn={photosOn}
        // a full load, so the sign-up page finds the posts in its address
        trialHref={`${trialHref}#posts=${token}`}
        onAgain={() => {
          if (fromPhotos) void forgetPhotos(data.id);
          setWebsite(!fromPhotos);
          go(null);
        }}
      />
    );
  }
  if (token && (data?.state === 'reading' || data?.state === 'writing')) return <Working state={data.state} photos={!!fromPhotos} />;
  if (token && !data) {
    return (
      <div className="flex max-w-[560px] flex-col items-start gap-[20px]">
        <Heading focus>We couldn’t open your posts</Heading>
        <p className="text-[16px] leading-[1.55] text-white/85">Check your connection and try again. They’re still saved.</p>
        <button type="button" className={button} style={{ backgroundColor: brand.colour }} onClick={() => mutate()}>Try again</button>
      </div>
    );
  }
  const before = data?.state === 'failed' ? data : undefined;
  const onward = (
    <div className="flex flex-col gap-[12px] border-b border-white/10 pb-[22px]" data-testid="three-posts-onward">
      <h2 className="text-[20px] font-semibold leading-[1.3]">Or start a free trial now</h2>
      {photosOn && <OnePress />}
      <Trial href={trialHref} />
    </div>
  );
  const common = { siteKey, onward, gone: data?.state === 'gone', onStarted: go };
  // the way they came in last time, until they choose the other
  return photosOn && !website && !before?.website ? (
    <FromPhotos key={token || 'new'} {...common} before={before} kept={kept} onOther={() => setWebsite(true)} />
  ) : (
    <FromWebsite
      key={token || 'new'} {...common} before={before?.website ? before : undefined}
      onOther={photosOn ? () => { setWebsite(false); if (before) go(null); } : undefined}
    />
  );
};
