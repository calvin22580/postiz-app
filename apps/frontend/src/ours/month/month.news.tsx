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
import { PrimarySmallButton, SecondaryButton } from '@gitroom/frontend/ours/captions/caption.card';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { type Month, type MonthIdea, type MonthNews, type MonthResponse, type NewsChange } from '@gitroom/frontend/ours/month/month.hooks';
import { ideaAnchor, waitingPosts } from '@gitroom/frontend/ours/month/month.idea';

// One idea on the panel's lists. One in the other month opens that month.
const IdeaRow: FC<{ idea: Pick<MonthIdea, 'id' | 'title' | 'date'>; onOpen?: () => void; children?: ReactNode }> = ({ idea, onOpen, children }) => {
  const row = (
    <>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {idea.title}
        {children && <span className="block text-[13px] text-textItemBlur">{children}</span>}
      </span>
      <span className="shrink-0 tabular-nums text-textItemBlur">{newDayjs(idea.date).format('ddd DD/MM')}</span>
    </>
  );
  const look = 'flex w-full gap-[12px] py-[8px] text-start text-[14px] leading-[1.5] hover:underline';
  return (
    <li className="border-t border-newBorder first:border-t-0">
      {onOpen ? <button type="button" onClick={onOpen} className={look}>{row}</button> : <a href={`#${ideaAnchor(idea)}`} className={look}>{row}</a>}
    </li>
  );
};

const stateOf = ({ off, goingOut, gone, kept }: NewsChange) =>
  [
    gone && 'It had already gone out.',
    goingOut && 'It’s still going out, because we couldn’t take it off your calendar.',
    kept && 'You changed it while we were checking, so it’s still on your calendar.',
    off && 'Off your calendar until you’ve looked.',
  ]
    .filter(Boolean)
    .join(' ');

// What came of something they told us.
const Reply: FC<{ month: Month; news: MonthNews }> = ({ month, news }) => {
  const idea = month.ideas.find((i) => i.id === news.id);
  return idea && idea.posts.some((p) => p.status !== 'REJECTED') ? (
    <div className="flex flex-col gap-[2px]">
      <span className="text-[14px] font-[600]">
        {waitingPosts(idea).some((p) => new Date(p.scheduledFor).getTime() > Date.now() + month.minLeadMs) ? 'We’ve written a post about it, waiting for your yes' : 'Your post about it'}
      </span>
      <ul><IdeaRow idea={idea} /></ul>
    </div>
  ) : (
    <p className="text-[14px] leading-[1.6]">
      {idea
        ? 'You turned down the post about it.'
        : news.forUs
          ? `${news.needs ? `${news.needs} ` : ''}This one stays between us, so there’s no post about it.${news.needs ? '' : ' We’ve checked it against the posts we’ve written that are still to come.'}`
          : news.needs
            ? <>Before we can post about it, tell us one more thing: <strong>{news.needs}</strong></>
            : 'We didn’t write a post about this one, but we’ve checked it against the posts we’ve written that are still to come.'}
    </p>
  );
};

const Told: FC<{ news: MonthNews }> = ({ news }) => (
  <p className="border-s-[3px] border-newBorder ps-[12px] text-[14px] leading-[1.6] [overflow-wrap:anywhere]">
    {news.text}
    <span className="block text-[13px] text-textItemBlur">You told us on {newDayjs(news.at).format('ddd DD/MM')}</span>
  </p>
);

// The posts it makes wrong.
const Changed: FC<{ month: Month; onShowMonth: (monthId: string) => void }> = ({ month, onShowMonth }) => {
  const changed = month.newsChanged;
  return changed.length > 0 ? (
    <div className="flex flex-col gap-[2px]" data-testid="month-news-changed">
      <span className="text-[14px] font-[600]">{changed.length === 1 ? 'One post needs' : `${changed.length} posts need`} another look because of it</span>
      <ul>
        {changed.map((change) => (
          <IdeaRow
            key={`${change.monthId}:${change.id}`}
            idea={change}
            onOpen={change.monthId === month.id ? undefined : () => onShowMonth(change.monthId)}
          >
            {[...change.why, stateOf(change)].filter(Boolean).join(' ')}
          </IdeaRow>
        ))}
      </ul>
    </div>
  ) : (
    <p className="text-[14px] leading-[1.6] text-textItemBlur">None of the other posts we’ve written needs to change.</p>
  );
};

const UNCONFIRMED = 'We couldn’t confirm that we got this. Reload this page to check before you send it again.';

export const NewsPanel: FC<{
  month: Month;
  org: string;
  // the month going out now, when the one on screen is the next
  now?: MonthResponse['others'][number];
  onShowMonth: (monthId: string) => void;
  // nothing new is started while the month is being approved
  frozen: boolean;
  // nor while the next month is being written
  writingNext: boolean;
  onChanged: () => Promise<unknown>;
  onSwitched: () => void;
}> = ({ month, org, now, onShowMonth, frozen, writingNext, onChanged, onSwitched }) => {
  const fetch = useFetch();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = month.news[0];
  const working = latest?.status === 'WRITING';
  // a closure told on another screen since doesn't hide what came of their own
  const ownNews = latest?.closure ? month.news.find((n) => !n.closure) : undefined;
  const heading = <h2 className="text-[18px] font-[600]">Anything happened this week?</h2>;
  if (now) {
    return (
      <section className="flex flex-col items-start gap-[12px] rounded-[18px] border border-newBorder p-[20px] mobile:p-[16px]" data-testid="month-news-now">
        {heading}
        <p className="text-[14px] leading-[1.6] text-textItemBlur">
          Tell us on the month that’s going out now, and we’ll check this one against it too.
        </p>
        <SecondaryButton disabled={frozen} onClick={() => onShowMonth(now.id)}>Open the month going out now</SecondaryButton>
      </section>
    );
  }
  if (!latest && !month.canAddNews && !writingNext) return null;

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
      setError(UNCONFIRMED);
    } finally {
      setSending(false);
    }
  };

  const failed = (news: MonthNews) => (
    <Notice testId="month-news-failed">
      {news.errorMessage}{' '}
      {(month.canAddNews || news.closure) && (
        <button type="button" className="underline" disabled={sending || frozen || working} onClick={() => void tell(news.text)}>
          Send it again
        </button>
      )}
    </Notice>
  );

  return (
    <section className="flex flex-col gap-[12px] rounded-[18px] border border-newBorder p-[20px] mobile:p-[16px]" data-testid="month-news">
      {heading}
      {month.canAddNews && !working && (
        <div className="flex flex-col items-start gap-[12px]">
          <label htmlFor="month-news-text" className="text-[14px] leading-[1.6] text-textItemBlur">
            One line is enough: something funny, someone new, something back in stock, or a day you’re closed. We’ll write a post about it for you to say yes to, and check it against the posts we’ve written that are still to come.
          </label>
          <textarea
            id="month-news-text"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              // sent, as far as we know: that still has to be looked at first
              if (error !== UNCONFIRMED) setError(null);
            }}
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
      {month.newsFull && !working && (
        <p className="text-[14px] leading-[1.6] text-textItemBlur">
          That’s all the news one month can take. You can still write your own posts in the calendar.
        </p>
      )}
      {writingNext && (
        <p className="text-[14px] leading-[1.6] text-textItemBlur" data-testid="month-news-later">
          We’re writing your next month. Tell us once it’s ready, so we can check that one too.
        </p>
      )}
      {error && <div role="alert"><Notice><PlanMessage text={error} /></Notice></div>}
      {latest && (
        <div className="flex flex-col gap-[12px]" aria-live="polite" data-testid="month-news-latest">
          {ownNews && ownNews.status !== 'WRITING' && (
            <>
              <Told news={ownNews} />
              {ownNews.status === 'FAILED' ? failed(ownNews) : <Reply month={month} news={ownNews} />}
            </>
          )}
          <Told news={latest} />
          {working && (
            <p className="flex items-center gap-[12px] text-[14px] leading-[1.6]">
              <span className="h-[10px] w-[10px] shrink-0 animate-pulse rounded-full bg-btnPrimary" />
              Writing about it and checking your other posts. It takes a minute or two, and you can leave this page.
            </p>
          )}
          {latest.status === 'FAILED' && failed(latest)}
          {latest.status === 'READY' && <Reply month={month} news={latest} />}
          {(latest.status === 'READY' || month.newsChanged.length > 0) && <Changed month={month} onShowMonth={onShowMonth} />}
        </div>
      )}
    </section>
  );
};
