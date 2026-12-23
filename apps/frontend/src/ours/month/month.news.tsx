'use client';
// OURS: "Anything happened this week?" on the month screen. The owner types one
// line about something new; we write a post about it when it makes a good one,
// and show which posts it changes. An approved post it makes wrong is already
// off the calendar by then, so nothing wrong goes out while they are away.
import { FC, ReactNode, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { MONTH_NEWS_LENGTH } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { isBusinessSwitchedRefusal } from '@gitroom/frontend/ours/captions/captions.hooks';
import { Notice } from '@gitroom/frontend/ours/captions/captions.page';
import { PrimarySmallButton } from '@gitroom/frontend/ours/captions/caption.card';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { type Month, type MonthIdea } from '@gitroom/frontend/ours/month/month.hooks';
import { ideaAnchor, isOffCalendar, waitingPosts } from '@gitroom/frontend/ours/month/month.idea';

const IdeaLink: FC<{ idea: MonthIdea; children?: ReactNode }> = ({ idea, children }) => (
  <li className="border-t border-newBorder first:border-t-0">
    <a href={`#${ideaAnchor(idea)}`} className="flex gap-[12px] py-[8px] text-[14px] leading-[1.5] hover:underline">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {idea.title}
        {children && <span className="block text-[13px] text-textItemBlur">{children}</span>}
      </span>
      <span className="shrink-0 tabular-nums text-textItemBlur">{newDayjs(idea.date).format('ddd DD/MM')}</span>
    </a>
  </li>
);

// What came of the last thing they told us.
const Outcome: FC<{ month: Month }> = ({ month }) => {
  const [latest] = month.news;
  const idea = month.ideas.find((i) => i.id === latest.id && i.posts.some((p) => p.status !== 'REJECTED'));
  const changed = month.ideas.filter((i) => i.posts.some((p) => p.madeWrong.length));
  return (
    <>
      {idea ? (
        <div className="flex flex-col gap-[2px]">
          <span className="text-[14px] font-[600]">
            {waitingPosts(idea).length ? 'We’ve written a post about it, waiting for your yes' : 'Your post about it'}
          </span>
          <ul><IdeaLink idea={idea} /></ul>
        </div>
      ) : (
        <p className="text-[14px] leading-[1.6]">
          {latest.needs
            ? <>Before we can post about it, tell us one more thing: <strong>{latest.needs}</strong></>
            : 'We didn’t write a post about this one, but we’ve checked it against the rest of your month.'}
        </p>
      )}
      {changed.length > 0 ? (
        <div className="flex flex-col gap-[2px]" data-testid="month-news-changed">
          <span className="text-[14px] font-[600]">{changed.length === 1 ? 'One post needs' : `${changed.length} posts need`} another look because of it</span>
          <ul>
            {changed.map((i) => (
              <IdeaLink key={i.id} idea={i}>
                {i.posts.some((p) => p.madeWrong.length && isOffCalendar(p)) && 'Off your calendar until you’ve looked. '}
                {[...new Set(i.posts.flatMap((p) => p.madeWrong))].join(' ')}
              </IdeaLink>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-[14px] leading-[1.6] text-textItemBlur">Nothing else in your month needs to change.</p>
      )}
    </>
  );
};

export const NewsPanel: FC<{
  month: Month;
  org: string;
  // nothing new is started while the month is being approved
  frozen: boolean;
  onChanged: () => Promise<unknown>;
  onSwitched: () => void;
}> = ({ month, org, frozen, onChanged, onSwitched }) => {
  const fetch = useFetch();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = month.news[0];
  const working = latest?.status === 'WRITING';
  if (!latest && !month.canAddNews) return null;

  const tell = async (news: string) => {
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/ours/month/news', { method: 'POST', body: JSON.stringify({ organizationId: org, monthId: month.id, text: news }) });
      if (!res.ok) {
        if (await isBusinessSwitchedRefusal(res)) return onSwitched();
        return setError((await readError(res)) || 'We couldn’t send that. Please try again.');
      }
      setText('');
      await onChanged();
    } catch {
      // it may have arrived: what is saved says so. Never sent twice
      setError('We couldn’t confirm that we got this. Reload this page to check before you send it again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="flex flex-col gap-[12px] rounded-[18px] border border-newBorder p-[20px] mobile:p-[16px]" data-testid="month-news">
      <h2 className="text-[18px] font-[600]">Anything happened this week?</h2>
      {month.canAddNews && !working && (
        <div className="flex flex-col items-start gap-[12px]">
          <label htmlFor="month-news-text" className="text-[14px] leading-[1.6] text-textItemBlur">
            One line is enough: something funny, someone new, something back in stock, or a day you’re closed. We’ll write a post about it for you to say yes to, and check it against everything still to come.
          </label>
          <textarea
            id="month-news-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={MONTH_NEWS_LENGTH}
            rows={2}
            readOnly={sending}
            className="w-full rounded-[10px] border border-newBorder bg-newBgColorInner p-[12px] text-[15px] leading-[1.6] outline-none focus:border-btnPrimary"
          />
          <PrimarySmallButton testId="month-news-send" onClick={() => void tell(text)} disabled={sending || frozen || !text.trim()}>
            {sending ? 'Sending…' : 'Tell us'}
          </PrimarySmallButton>
        </div>
      )}
      {error && <div role="alert"><Notice><PlanMessage text={error} /></Notice></div>}
      {latest && (
        <div className="flex flex-col gap-[12px]" aria-live="polite" data-testid="month-news-latest">
          <p className="border-s-[3px] border-newBorder ps-[12px] text-[14px] leading-[1.6] [overflow-wrap:anywhere]">
            {latest.text}
            <span className="block text-[13px] text-textItemBlur">You told us on {newDayjs(latest.at).format('ddd DD/MM')}</span>
          </p>
          {working && (
            <p className="flex items-center gap-[12px] text-[14px] leading-[1.6]">
              <span className="h-[10px] w-[10px] shrink-0 animate-pulse rounded-full bg-btnPrimary" />
              Writing about it and checking your other posts. It takes a minute or two, and you can leave this page.
            </p>
          )}
          {latest.status === 'FAILED' && (
            <Notice testId="month-news-failed">
              {latest.errorMessage}{' '}
              {month.canAddNews && (
                <button type="button" className="underline" disabled={sending || frozen} onClick={() => void tell(latest.text)}>
                  Send it again
                </button>
              )}
            </Notice>
          )}
          {latest.status === 'READY' && <Outcome month={month} />}
        </div>
      )}
    </section>
  );
};
