'use client';
// OURS: "Replies". The owner pastes in a comment or a review from anywhere
// and gets a reply in their own voice, to change, copy and post themselves.
// Nothing is read from their accounts or sent, and nothing typed here is
// kept: it is only on this screen until they leave it.
import { FC, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Notice, Shell } from '@gitroom/frontend/ours/captions/captions.page';
import { SecondaryButton } from '@gitroom/frontend/ours/captions/caption.card';
import { isBusinessSwitchedRefusal } from '@gitroom/frontend/ours/captions/captions.hooks';
import { CopyButton } from '@gitroom/frontend/ours/blog/blog.card';
import { Field, FIELD } from '@gitroom/frontend/ours/campaigns/campaign.form';
import { CampaignsState, DEMO_NOTE } from '@gitroom/frontend/ours/campaigns/campaigns.page';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { useReplies, useRepliesStatus } from '@gitroom/frontend/ours/replies/replies.hooks';
import {
  askProblem,
  COMMENT_MAX,
  DraftedReply,
  NOTE_MAX,
  REPLY_PLACES,
  ReplyAsk,
  ReplyCare,
  ReplyPlace,
} from '@gitroom/nestjs-libraries/ours/replies/reply.plan';

const PLACES: Record<ReplyPlace, { label: string; stars: boolean; paste: string }> = {
  google: {
    label: 'Google review',
    stars: true,
    paste: 'Open your Business Profile on Google, choose Read reviews, then Reply under this one. Google checks each reply first, so it can take a while to show.',
  },
  facebook: {
    label: 'Facebook',
    stars: false,
    paste: 'Open the comment or review on Facebook and reply there. Check you’re replying as your Page, not as yourself.',
  },
  instagram: {
    label: 'Instagram',
    stars: false,
    paste: 'Open the comment on Instagram and tap Reply. Check you’re in your business’s account.',
  },
  other: {
    label: 'Somewhere else',
    stars: true,
    paste: 'Paste it in where they left theirs.',
  },
};

const CARES: Record<ReplyCare, string> = {
  harm: 'It sounds as though someone may have been hurt or made ill. Find out what happened before you post anything. If it could be serious, talk to your insurer first.',
  legal: 'They mention the law, the police or an official complaint. Get advice before you reply in public.',
  staff: 'They complain about someone who works for you. Talk to them first, and leave names out of the reply.',
  private: 'Check it doesn’t say or hint that they’re a patient or client of yours. Anyone can read it.',
  spam: 'This looks like spam, or like it’s about another business. It’s usually best not to answer. You can report it where it was posted.',
};

const STARS = [5, 4, 3, 2, 1];

// Replies already written for what is in the boxes, the owner's own changes
// in them included, and which one is on the screen.
type Written = { ask: ReplyAsk; versions: DraftedReply[]; shown: number };

// stars alone are all there is to go by when nothing was pasted in
const sameComment = (a: ReplyAsk, b: ReplyAsk) =>
  a.comment.trim() === b.comment.trim() && (!!a.comment.trim() || a.stars === b.stars);

const Result: FC<{
  written: Written;
  busy: boolean;
  error: string | null;
  onChange: (reply: string) => void;
  onShow: (index: number) => void;
  onAnother: () => void;
  onNotSpam: () => void;
  onClear: () => void;
}> = ({ written, busy, error, onChange, onShow, onAnother, onNotSpam, onClear }) => {
  const { versions, shown, ask } = written;
  const { reply, missing, cares } = versions[shown];
  const spam = cares.includes('spam');
  const wrote = ask.comment.trim();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  // as tall as the reply, so all of it is in sight on a phone too
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!box.current) return;
    box.current.style.height = 'auto';
    box.current.style.height = `${box.current.scrollHeight + 2}px`;
  }, [reply]);
  // a new reply is where the owner looks next, however long the form is
  useEffect(() => {
    heading.current?.focus();
    heading.current?.scrollIntoView({ block: 'start' });
  }, [ask]);
  return (
    <section className="flex flex-col gap-[14px] rounded-[18px] border border-newBorder bg-newBgColor p-[24px] mobile:p-[16px]" data-testid="reply-result">
      <h2 ref={heading} tabIndex={-1} id={id} className="scroll-mt-[16px] text-[18px] font-[600] outline-none">
        {spam ? 'You may not need to answer this one' : 'Your reply'}
      </h2>
      {/* so a reply is never copied to somebody else's comment */}
      <p className="text-[14px] leading-[1.6] text-textItemBlur [overflow-wrap:anywhere]" data-testid="reply-to">
        {wrote ? `To: “${wrote.length > 90 ? `${wrote.slice(0, 90).trimEnd()}…` : wrote}”` : `To a review with ${ask.stars} out of 5 stars`}
      </p>
      {cares.map((care) => (
        <Notice key={care} testId={`reply-care-${care}`}>{CARES[care]}</Notice>
      ))}
      {!spam && (
        <>
          <textarea
            aria-labelledby={id}
            value={reply}
            maxLength={COMMENT_MAX}
            ref={box}
            rows={4}
            onChange={(e) => onChange(e.target.value)}
            className={clsx(FIELD, 'py-[10px] leading-[1.6]')}
            data-testid="reply-text"
          />
          {missing.length > 0 && (
            <div className="flex flex-col gap-[6px] text-[14px] leading-[1.6]" data-testid="reply-missing">
              <p>We didn’t know the answer to this, so we left it out:</p>
              <ul className="list-disc ps-[20px]">
                {missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
              <p className="text-textItemBlur">Tell us under “Anything we should know?” and write it again, or add it to the reply yourself.</p>
            </div>
          )}
        </>
      )}
      {error && (
        <div role="alert" className="text-[14px] leading-[1.6] text-red-500" data-testid="reply-result-error">
          <PlanMessage text={error} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-[8px]">
        {spam ? (
          <SecondaryButton onClick={onNotSpam} disabled={busy} testId="reply-not-spam">{busy ? 'Writing…' : 'It’s real, write a reply'}</SecondaryButton>
        ) : (
          <>
            <CopyButton label="Copy reply" text={reply} testId="reply-copy" />
            <SecondaryButton onClick={onAnother} disabled={busy} testId="reply-another">{busy ? 'Writing…' : 'Try another'}</SecondaryButton>
          </>
        )}
        {versions.length > 1 && (
          <span className="flex items-center gap-[8px] text-[13px] tabular-nums text-textItemBlur">
            <SecondaryButton onClick={() => onShow(shown - 1)} disabled={shown === 0} testId="reply-previous">Previous</SecondaryButton>
            {shown + 1} of {versions.length}
            <SecondaryButton onClick={() => onShow(shown + 1)} disabled={shown === versions.length - 1} testId="reply-next">Next</SecondaryButton>
          </span>
        )}
      </div>
      {!spam && (
        <p className="text-[14px] leading-[1.6] text-textItemBlur" data-testid="reply-where">
          Read it through, change anything that isn’t right, then copy it. {PLACES[ask.place].paste}
        </p>
      )}
      <div>
        <SecondaryButton onClick={onClear} disabled={busy} testId="reply-clear">Answer a different one</SecondaryButton>
      </div>
    </section>
  );
};

const EMPTY: ReplyAsk = { place: 'google', comment: '' };

const ReplyDesk: FC<{ organizationId: string; onSwitched: () => void }> = ({ organizationId, onSwitched }) => {
  const fetch = useFetch();
  const group = useId();
  const [ask, setAsk] = useState<ReplyAsk>(EMPTY);
  const [written, setWritten] = useState<Written | null>(null);
  const [error, setError] = useState<string | null>(null);
  // whether the last press was under the reply, so a problem shows there
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  // one at a time, even from a quick double click
  const sending = useRef(false);
  const place = PLACES[ask.place];
  const set = (change: Partial<ReplyAsk>) => {
    setAsk((all) => ({ ...all, ...change }));
    setError(null);
  };

  const write = async (asked: ReplyAsk, underReply = false) => {
    if (sending.current) return;
    setAgain(underReply);
    const problem = askProblem({ ...asked, comment: asked.comment.trim() });
    if (problem) return setError(problem);
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/ours/replies', { method: 'POST', body: JSON.stringify({ organizationId, ...asked }) });
      if (!res.ok) {
        if (await isBusinessSwitchedRefusal(res)) return onSwitched();
        return setError((await readError(res)) || 'We couldn’t write a reply just now. Please try again.');
      }
      const drafted: DraftedReply = await res.json();
      // replies to one comment never sit beside those to another
      setWritten((last) => {
        const versions = [...(last && sameComment(last.ask, asked) ? last.versions : []), drafted];
        return { ask: asked, versions, shown: versions.length - 1 };
      });
    } catch {
      setError('We couldn’t write a reply just now. Please try again.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  // another reply to the same one, with a note added since
  const latest = written && sameComment(written.ask, ask) ? ask : written?.ask;

  return (
    <>
      <form
        className="flex flex-col gap-[20px] rounded-[18px] border border-newBorder bg-newBgColor p-[24px] mobile:p-[16px]"
        onSubmit={(e) => {
          e.preventDefault();
          void write({ ...ask, notSpam: written && sameComment(written.ask, ask) ? written.ask.notSpam : undefined });
        }}
        noValidate
        data-testid="reply-form"
      >
        <fieldset className="min-w-0">
          <legend className="mb-[10px] text-[15px] font-[600]">Where is it?</legend>
          <div className="grid grid-cols-4 gap-[8px] mobile:grid-cols-2">
            {REPLY_PLACES.map((key) => (
              <label key={key} className="cursor-pointer">
                <input
                  className="peer sr-only"
                  type="radio"
                  name={group}
                  checked={ask.place === key}
                  onChange={() => set({ place: key, ...(PLACES[key].stars ? {} : { stars: undefined }) })}
                  data-testid={`reply-place-${key}`}
                />
                <span className="flex h-full min-h-[48px] items-center justify-center rounded-[12px] border border-newBorder px-[8px] py-[8px] text-center text-[14px] leading-tight peer-checked:border-btnPrimary peer-checked:bg-btnPrimary peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-current peer-focus-visible:ring-offset-2">
                  {PLACES[key].label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="What did they write?" hint="Copy it and paste it in here. You can leave their surname out.">
          {(props) => (
            <textarea
              {...props}
              value={ask.comment}
              maxLength={COMMENT_MAX}
              rows={5}
              onChange={(e) => set({ comment: e.target.value })}
              className={clsx(FIELD, 'py-[10px] leading-[1.6]')}
              data-testid="reply-comment"
            />
          )}
        </Field>
        {place.stars && (
          <Field label="Stars they gave" optional>
            {(props) => (
              <select
                {...props}
                value={ask.stars || ''}
                onChange={(e) => set({ stars: Number(e.target.value) || undefined })}
                className={clsx(FIELD, 'h-[44px] max-w-[200px]')}
                data-testid="reply-stars"
              >
                <option value="">Not sure</option>
                {STARS.map((n) => (
                  <option key={n} value={n}>{`${n} out of 5`}</option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label="Anything we should know?" optional hint="What really happened, what you’ve done about it, or what you’d like to offer. We won’t promise anything you don’t tell us.">
          {(props) => (
            <textarea
              {...props}
              value={ask.note || ''}
              maxLength={NOTE_MAX}
              rows={3}
              onChange={(e) => set({ note: e.target.value })}
              className={clsx(FIELD, 'py-[10px] leading-[1.6]')}
              data-testid="reply-note"
            />
          )}
        </Field>
        {error && !again && (
          <div role="alert" className="text-[14px] leading-[1.6] text-red-500" data-testid="reply-error">
            <PlanMessage text={error} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[8px]">
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] rounded-full bg-btnPrimary px-[20px] text-[15px] font-[500] text-white disabled:opacity-60"
            data-testid="reply-write"
          >
            {busy ? 'Writing…' : written && sameComment(written.ask, ask) ? 'Write it again' : 'Write a reply'}
          </button>
          <span className="text-[13px] text-textItemBlur">Nothing is posted, and we don’t save what you type here.</span>
        </div>
      </form>
      {written && (
        <Result
          written={written}
          busy={busy}
          error={again ? error : null}
          onChange={(reply) =>
            setWritten({ ...written, versions: written.versions.map((v, i) => (i === written.shown ? { ...v, reply } : v)) })
          }
          onShow={(shown) => setWritten({ ...written, shown })}
          onAnother={() => void write({ ...latest!, before: written.versions[written.shown].reply, notSpam: written.ask.notSpam }, true)}
          onNotSpam={() => void write({ ...latest!, notSpam: true }, true)}
          onClear={() => {
            setWritten(null);
            // somebody else's comment may be in the box already
            if (sameComment(written.ask, ask)) setAsk({ ...EMPTY, place: ask.place });
            setError(null);
            setAgain(false);
          }}
        />
      )}
    </>
  );
};

export const RepliesPage: FC = () => {
  const status = useRepliesStatus();
  const { data, error, isLoading, mutate, markSwitched } = useReplies();
  // a failed read keeps the page, so nothing typed is lost
  if (status.data?.on === false || !data || error instanceof BusinessSwitchedError) {
    return (
      <CampaignsState
        off={status.data?.on === false}
        error={error}
        loading={isLoading || (!data && !error)}
        retry={() => void mutate()}
      />
    );
  }
  return (
    <Shell>
      <div className="flex flex-col gap-[8px]">
        <h1 className="k-display text-[28px] mobile:text-[21px] leading-[1.15]">Replies</h1>
        <p className="text-[16px] leading-[1.6] text-textItemBlur">
          Paste in a comment or a review, good or bad. We’ll write a reply that sounds like you, for you to check, copy
          and post.
        </p>
      </div>
      {data.demo && <Notice tone="demo" testId="replies-demo">{DEMO_NOTE}</Notice>}
      {data.profileReady ? (
        <ReplyDesk key={data.organizationId} organizationId={data.organizationId} onSwitched={() => markSwitched(data.organizationId)} />
      ) : (
        <div className="flex flex-col items-start gap-[12px] rounded-[18px] border border-newBorder p-[24px]" data-testid="replies-profile-first">
          <p className="text-[15px] leading-[1.6]">
            We write as your business, so tell us about it first. Your website’s address is enough to start.
          </p>
          <Link href="/business-profile" className="flex h-[44px] items-center rounded-full bg-btnPrimary px-[20px] text-[15px] font-[500] text-white">
            Tell us about your business
          </Link>
        </div>
      )}
    </Shell>
  );
};
