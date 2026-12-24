'use client';
// OURS (2026-12-16): Keep profile setup optional and link back to Calendar.
// OURS: "Your business profile". Enter a website, watch it being read, then
// check and edit what we found. Every detail shows where it came from. No
// website, or it couldn't be read: start from the owner's own details. Every
// form saves only onto the business and profile version it was opened on.
import { FC, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import {
  BusinessProfile,
  BusinessSwitchedError,
  isBuilding,
  profileNavigation,
  ProfileWrites,
  SaveProblem,
  SavedProfile,
  sendProfileWrite,
  UNCONFIRMED,
  useBusinessProfile,
} from '@gitroom/frontend/ours/profile/business.profile.hooks';
import {
  ProfileFieldCard,
  SaveProblemNotice,
} from '@gitroom/frontend/ours/profile/profile.field';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { usePlanFeatures, usePlanOverview } from '@gitroom/frontend/ours/plans/plans.hooks';
import type { ProfileFieldKey } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';

const GROUPS: {
  title: string;
  fields: { key: ProfileFieldKey; label: string; multiple?: boolean; long?: boolean }[];
}[] = [
  {
    title: 'The basics',
    fields: [
      { key: 'businessName', label: 'Business name' },
      { key: 'whatTheyDo', label: 'What you do', long: true },
      { key: 'location', label: 'Where you’re based' },
      { key: 'serviceArea', label: 'Areas you serve' },
    ],
  },
  {
    title: 'What you offer',
    fields: [
      { key: 'services', label: 'Services and products', multiple: true },
      { key: 'highlights', label: 'What sets you apart', multiple: true },
    ],
  },
  {
    title: 'Your customers and your voice',
    fields: [
      { key: 'audience', label: 'Who your customers are', long: true },
      { key: 'toneOfVoice', label: 'Tone of voice' },
    ],
  },
  {
    title: 'Contact details',
    fields: [
      { key: 'phone', label: 'Phone' },
      { key: 'email', label: 'Email' },
      { key: 'address', label: 'Address', long: true },
      { key: 'openingHours', label: 'Opening hours', long: true },
      { key: 'socialLinks', label: 'Social media', multiple: true },
    ],
  },
];

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

// Any earlier saved details on a profile: even partial details or crawled
// pages are recovered unchanged via KeepSaved, never replaced manually.
const hasSavedDetails = (p: BusinessProfile) =>
  p.pages.length > 0 ||
  Object.values(p.fields).some(
    (field) => field.claims.length > 0 || !!field.ownerEdited
  );

// OURS (2026-12-24): what the owner typed into the two boxes, kept in this
// tab until it is saved (QA R27-001). Without a plan Save is refused, and the
// refusal links to Plan and usage; coming back used to find both boxes empty.
// Only for the business it was typed for.
const DRAFT_KEY = 'kanosena.profileDraft';
type OwnerDraft = { businessName: string; service: string };
export const readOwnerDraft = (orgId: string | undefined): OwnerDraft | null => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
    return orgId && saved?.orgId === orgId &&
      typeof saved.businessName === 'string' && typeof saved.service === 'string'
      ? { businessName: saved.businessName, service: saved.service }
      : null;
  } catch {
    return null;
  }
};
export const keepOwnerDraft = (orgId: string | undefined, draft: OwnerDraft | null) => {
  try {
    if (!orgId || !draft || (!draft.businessName && !draft.service)) sessionStorage.removeItem(DRAFT_KEY);
    else sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ orgId, ...draft }));
  } catch {
    // storage may be blocked; the boxes still work
  }
};

// OURS (2026-12-24): without a plan the server refuses to save a profile, so
// say so before the owner types (QA R27-001). The plan's rules stay on the
// server; this only reads the plan's status.
const NeedsPlanNotice: FC = () => (
  <div
    className="rounded-[10px] border border-newBorder bg-newBgColor px-[16px] py-[12px] text-[15px] leading-[1.6]"
    data-testid="profile-needs-plan"
  >
    Saving your details needs a plan. If you haven’t started your free trial
    yet, start it on{' '}
    <Link href="/plan" className="underline">Plan and usage</Link> first.
    Anything you type here is kept while you do.
  </div>
);

const Shell: FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex-1 bg-newBgColorInner overflow-auto p-[40px] mobile:p-[16px]">
    <div className="max-w-[720px] mx-auto flex flex-col gap-[28px]">{children}</div>
  </div>
);

const StartForm: FC<{
  initialUrl?: string;
  error?: string | null;
  opened?: string;
  writes: ProfileWrites;
}> = ({ initialUrl, error, opened, writes }) => {
  const fetch = useFetch();
  const [url, setUrl] = useState(initialUrl || '');
  // the business and profile version this form was opened on
  const [pinned] = useState(opened ?? writes.context);
  const busy = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const stale = !!problem?.changed;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy.current || problem?.changed || !url.trim()) return;
    busy.current = true;
    setSubmitting(true);
    setProblem(null);
    const sent = writes.latest(pinned);
    const result = await sendProfileWrite(
      fetch,
      '/ours/business-profile/build',
      { method: 'POST', body: JSON.stringify({ url, context: sent }) },
      {
        failed: 'We could not start reading that website. Please try again.',
        unconfirmed:
          'We couldn’t confirm that reading your website started. Check your connection and try again.',
      }
    );
    if ('problem' in result) {
      busy.current = false;
      setSubmitting(false);
      setProblem(result.problem);
      return;
    }
    writes.onSaved(sent, result.saved);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-[14px]" data-testid="profile-start">
      <label htmlFor="ours-website" className="text-[14px] font-[500]">
        Your website address
      </label>
      <div className="flex gap-[10px] mobile:flex-col">
        <input
          id="ours-website"
          disabled={submitting}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (stale || submitting || busy.current)) {
              e.preventDefault();
            }
          }}
          placeholder="yourbusiness.co.uk"
          inputMode="url"
          autoComplete="url"
          className="flex-1 mobile:flex-none h-[48px] rounded-[10px] border border-newBorder bg-newBgColor px-[16px] text-[16px] outline-none focus:border-btnPrimary"
        />
        <button
          type="submit"
          disabled={submitting || !url.trim() || stale}
          aria-busy={submitting}
          className={clsx(
            'h-[48px] px-[22px] rounded-full bg-btnPrimary text-white text-[15px] font-[500] whitespace-nowrap',
            (submitting || !url.trim() || stale) && 'opacity-60'
          )}
        >
          {submitting ? 'Starting…' : 'Read my website'}
        </button>
      </div>
      {problem ? (
        <SaveProblemNotice
          problem={problem}
          onShowLatest={writes.onShowLatest}
          testId="profile-error"
        />
      ) : (
        error && (
          <div
            role="alert"
            className="rounded-[10px] border border-newBorder bg-newBgColor px-[16px] py-[12px] text-[15px]"
            data-testid="profile-error"
          >
            <PlanMessage text={error} />
          </div>
        )
      )}
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        We read your homepage and up to 10 other pages on the same site, and
        we skip anything your site asks robots not to read. We only use what
        your website says, and we show you where each detail came from.
        Nothing is posted anywhere.
      </p>
    </form>
  );
};

// For a business without a website, or whose first website read failed with
// nothing saved yet: the two details a first week of posts needs, in the
// owner's own words. Nothing is read from the web and nothing is posted.
const OwnerForm: FC<{
  opened?: string;
  writes: ProfileWrites;
  autoFocus?: boolean;
}> = ({ opened, writes, autoFocus = true }) => {
  const fetch = useFetch();
  const user = useUser();
  const orgId = typeof user?.orgId === 'string' ? user.orgId : undefined;
  const [businessName, setBusinessName] = useState(() => readOwnerDraft(orgId)?.businessName ?? '');
  const [service, setService] = useState(() => readOwnerDraft(orgId)?.service ?? '');
  useEffect(() => keepOwnerDraft(orgId, { businessName, service }), [orgId, businessName, service]);
  const [pinned] = useState(opened ?? writes.context);
  const busy = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const complete = !!businessName.trim() && !!service.trim();
  const stale = !!problem?.changed;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // one save at a time, and never retry a stale form until refreshed
    if (busy.current || problem?.changed || !complete) return;
    busy.current = true;
    setSubmitting(true);
    setProblem(null);
    const sent = writes.latest(pinned);
    const result = await sendProfileWrite(
      fetch,
      '/ours/business-profile/manual',
      {
        method: 'POST',
        body: JSON.stringify({ businessName, service, context: sent }),
      },
      { failed: 'We could not save your details. Please try again.', unconfirmed: UNCONFIRMED }
    );
    if ('problem' in result) {
      busy.current = false;
      setSubmitting(false);
      setProblem(result.problem);
      return;
    }
    // the saved profile takes over the screen; nothing more is sent for them
    if (writes.onSaved(sent, result.saved)) keepOwnerDraft(orgId, null);
  };

  return (
    <form
      id="ours-owner-details"
      onSubmit={submit}
      className="flex flex-col gap-[14px]"
      data-testid="profile-owner-form"
    >
      <div className="flex flex-col gap-[6px]">
        <label htmlFor="ours-owner-name" className="text-[14px] font-[500]">
          Business name
        </label>
        <input
          id="ours-owner-name"
          autoFocus={autoFocus}
          required
          maxLength={200}
          disabled={submitting}
          value={businessName}
          onChange={(e) => setBusinessName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (stale || submitting || busy.current)) {
              e.preventDefault();
            }
          }}
          autoComplete="organization"
          className="h-[48px] rounded-[10px] border border-newBorder bg-newBgColor px-[16px] text-[16px] outline-none focus:border-btnPrimary"
        />
      </div>
      <div className="flex flex-col gap-[6px]">
        <label htmlFor="ours-owner-service" className="text-[14px] font-[500]">
          One thing you do or sell
        </label>
        <input
          id="ours-owner-service"
          required
          maxLength={600}
          disabled={submitting}
          value={service}
          onChange={(e) => setService(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (stale || submitting || busy.current)) {
              e.preventDefault();
            }
          }}
          aria-describedby="ours-owner-service-hint"
          className="h-[48px] rounded-[10px] border border-newBorder bg-newBgColor px-[16px] text-[16px] outline-none focus:border-btnPrimary"
        />
        <span id="ours-owner-service-hint" className="text-[13px] text-textItemBlur">
          For example: boiler servicing, or kitchen fitting. You can add more afterwards.
        </span>
      </div>
      <p className="text-[14px] leading-[1.6] text-textItemBlur" data-testid="profile-owner-privacy">
        Only add details you’re happy to see in your public posts. Please
        don’t include anything private, such as your home address or a
        personal phone number.
      </p>
      {problem && (
        <SaveProblemNotice
          problem={problem}
          onShowLatest={writes.onShowLatest}
          testId="profile-owner-error"
        />
      )}
      <button
        type="submit"
        disabled={submitting || !complete || stale}
        aria-busy={submitting}
        className={clsx(
          'self-start h-[48px] px-[22px] rounded-full bg-btnPrimary text-white text-[15px] font-[500]',
          (submitting || !complete || stale) && 'opacity-60'
        )}
      >
        {submitting ? 'Saving…' : 'Save my details'}
      </button>
    </form>
  );
};

// The way in without a website, under the website form.
const OwnerStart: FC<{
  opened?: string;
  writes: ProfileWrites;
  // OURS (2026-12-23): the plan doesn't cover reading a website, so this form
  // is the only way to start
  only?: boolean;
}> = ({ opened, writes, only }) => {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [direct, setDirect] = useState(false);
  const toggle = () => {
    setMounted(true);
    setOpen((was) => !was);
  };
  // a form already shown keeps its place, and the words in it, if the plan
  // changes meanwhile
  if (only && !mounted && !direct) setDirect(true);
  if (direct) return <OwnerForm opened={opened} writes={writes} autoFocus={false} />;
  return (
    <section className="flex flex-col gap-[12px] border-t border-newBorder pt-[24px]">
      <h2 className="text-[18px] font-[600]">No website, or we couldn’t read it?</h2>
      <p className="text-[15px] leading-[1.6] text-textItemBlur">
        Tell us your business name and one thing you do, and we’ll start your
        profile from that. We only use what you type.
      </p>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={open ? 'ours-owner-details' : undefined}
        className="self-start h-[38px] px-[16px] rounded-[8px] border border-newBorder text-[14px] hover:border-btnPrimary"
      >
        Enter my details instead
      </button>
      {mounted && (
        <div hidden={!open} className={open ? undefined : 'hidden'}>
          <OwnerForm opened={opened} writes={writes} />
        </div>
      )}
    </section>
  );
};

// After reading the website again failed when any earlier details exist: back
// to everything saved before, unchanged, editable on the profile afterwards.
const KeepSaved: FC<{ opened?: string; writes: ProfileWrites }> = ({ opened, writes }) => {
  const fetch = useFetch();
  const [pinned] = useState(opened ?? writes.context);
  const busy = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const stale = !!problem?.changed;

  const keep = async () => {
    if (busy.current || problem?.changed) return;
    busy.current = true;
    setSubmitting(true);
    setProblem(null);
    const sent = writes.latest(pinned);
    const result = await sendProfileWrite(
      fetch,
      '/ours/business-profile/keep',
      { method: 'POST', body: JSON.stringify({ context: sent }) },
      {
        failed: 'We could not go back to your saved details. Please try again.',
        unconfirmed:
          'We couldn’t confirm that worked. Check your connection and try again.',
      }
    );
    if ('problem' in result) {
      busy.current = false;
      setSubmitting(false);
      setProblem(result.problem);
      return;
    }
    writes.onSaved(sent, result.saved);
  };

  return (
    <section
      className="flex flex-col gap-[12px] rounded-[18px] border border-newBorder p-[24px] mobile:p-[16px]"
      data-testid="profile-keep"
    >
      <h2 className="text-[18px] font-[600]">Your saved details are still here</h2>
      <p className="text-[15px] leading-[1.6] text-textItemBlur">
        Nothing you saved before has changed. Go back to your profile as it
        was, where you can check and edit every detail, and read your website
        again another time.
      </p>
      <button
        type="button"
        onClick={keep}
        disabled={submitting || stale}
        aria-busy={submitting}
        className={clsx(
          'self-start h-[44px] px-[20px] rounded-full bg-btnPrimary text-white text-[15px] font-[500]',
          (submitting || stale) && 'opacity-60'
        )}
      >
        {submitting ? 'Going back…' : 'Keep my saved details'}
      </button>
      {problem && (
        <SaveProblemNotice
          problem={problem}
          onShowLatest={writes.onShowLatest}
          testId="profile-keep-error"
        />
      )}
    </section>
  );
};

const STEPS = [
  { key: 'checking', label: 'Checking your website' },
  { key: 'reading', label: 'Reading your pages' },
  { key: 'writing', label: 'Writing your profile' },
] as const;

const Progress: FC<{ profile: BusinessProfile }> = ({ profile }) => {
  const stage =
    profile.status === 'EXTRACTING' ? 'writing' : profile.progress?.stage || 'checking';
  const current = STEPS.findIndex((s) => s.key === stage);
  return (
    <div
      className="flex flex-col gap-[18px] rounded-[18px] border border-newBorder p-[28px]"
      data-testid="profile-progress"
      aria-live="polite"
    >
      <div className="text-[16px]">
        Reading <span className="font-[600]">{hostOf(profile.websiteUrl)}</span>
      </div>
      <ol className="flex flex-col gap-[14px]">
        {STEPS.map((step, i) => {
          const state = i < current ? 'done' : i === current ? 'active' : 'todo';
          return (
            <li key={step.key} className="flex items-center gap-[12px]">
              <span
                className={clsx(
                  'flex h-[22px] w-[22px] items-center justify-center rounded-full border text-[12px]',
                  state === 'done' && 'border-btnPrimary bg-btnPrimary text-white',
                  state === 'active' && 'border-btnPrimary',
                  state === 'todo' && 'border-newBorder'
                )}
              >
                {state === 'done' ? '✓' : state === 'active' ? (
                  <span className="h-[8px] w-[8px] rounded-full bg-btnPrimary animate-pulse" />
                ) : null}
              </span>
              <span className={clsx('text-[15px]', state === 'todo' && 'text-textItemBlur')}>
                {step.label}
                {step.key === 'reading' && state === 'active' && profile.progress?.total
                  ? ` (${profile.progress.done} of ${profile.progress.total} pages)`
                  : ''}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="text-[14px] text-textItemBlur">
        This usually takes under a minute. You can leave this page; we’ll keep going.
      </p>
    </div>
  );
};

const LoadingState = () => (
  <div className="flex flex-col gap-[16px]" aria-busy="true">
    <div className="h-[28px] w-[260px] rounded-[6px] bg-newBgLineColor animate-pulse" />
    <div className="h-[16px] w-[420px] max-w-full rounded-[6px] bg-newBgLineColor animate-pulse" />
    <div className="h-[220px] rounded-[18px] bg-newBgLineColor animate-pulse" />
  </div>
);

// OURS (2026-12-23): what the plan covers besides scheduling. Standard has
// neither, so this page doesn't offer them there.
type Covers = { weeklyPosts: boolean; websiteReads: boolean };

const SetupView: FC<{
  profile: BusinessProfile | null;
  writes: ProfileWrites;
  covers: Covers;
  needsPlan?: boolean;
}> = ({ profile, writes, covers, needsPlan = false }) => {
  // pinned once when this view opens: even forms expanded later never pick
  // up a background context that arrived afterwards
  const [opened] = useState(writes.context);
  const saved = !!profile && hasSavedDetails(profile);
  return (
    <Shell>
      <div className="flex flex-col gap-[10px]">
        <h1 className="k-display text-[28px] leading-[1.15]">
          {saved ? 'Your business profile' : 'Let’s get to know your business'}
        </h1>
        <p className="text-[16px] leading-[1.6] text-textItemBlur">
          {saved
            ? covers.websiteReads
              ? 'We couldn’t read your website this time. You can try again, or keep the details you saved before.'
              : 'We couldn’t read your website. The details you saved before are still here.'
            : covers.websiteReads && covers.weeklyPosts
            ? 'A business profile is optional. If you’d like help drafting weekly posts, add your website or enter your details below.'
            : 'A business profile is optional. If you’d like one, start with your business name and one thing you do. We only use what you type.'}
        </p>
        {!saved && (
          <Link href="/launches" className="w-fit text-[15px] underline">
            Write your own post in Calendar without a profile
          </Link>
        )}
      </div>
      {needsPlan && <NeedsPlanNotice />}
      {saved && <KeepSaved opened={opened} writes={writes} />}
      {covers.websiteReads && (
        <StartForm
          initialUrl={profile?.websiteUrl}
          error={profile?.errorMessage}
          opened={opened}
          writes={writes}
        />
      )}
      {!saved && <OwnerStart opened={opened} writes={writes} only={!covers.websiteReads} />}
    </Shell>
  );
};

const ReadyView: FC<{
  profile: BusinessProfile;
  writes: ProfileWrites;
  covers: Covers;
}> = ({ profile, writes, covers }) => {
  const fetch = useFetch();
  // pinned once when this view opens; writes.latest() moves it on only past
  // changes this screen saved itself
  const [opened] = useState(writes.context);
  const [rebuildProblem, setRebuildProblem] = useState<SaveProblem | null>(null);
  const [rebuilding, setRebuilding] = useState(false);
  const rebuildBusy = useRef(false);
  const [addingWebsite, setAddingWebsite] = useState(false);
  const [websiteOpened, setWebsiteOpened] = useState(false);
  const rebuildStale = !!rebuildProblem?.changed;
  const toggleWebsite = () => {
    setWebsiteOpened(true);
    setAddingWebsite((was) => !was);
  };

  const found = Object.values(profile.fields).filter((f) => f.claims.length).length;
  // no pages: started from the owner's own details, nothing has been read yet
  const read = profile.pages.length > 0;
  // always re-read the displayed source website, never a stale failed target
  const rebuildUrl = profile.pages[0]?.url || profile.websiteUrl;

  const rebuild = async () => {
    if (rebuildBusy.current || rebuildProblem?.changed) return;
    rebuildBusy.current = true;
    setRebuilding(true);
    setRebuildProblem(null);
    const sent = writes.latest(opened);
    const result = await sendProfileWrite(
      fetch,
      '/ours/business-profile/build',
      { method: 'POST', body: JSON.stringify({ url: rebuildUrl, context: sent }) },
      {
        failed: 'We could not start reading your website again.',
        unconfirmed:
          'We couldn’t confirm that reading your website started. Check your connection and try again.',
      }
    );
    rebuildBusy.current = false;
    setRebuilding(false);
    if ('problem' in result) {
      setRebuildProblem(result.problem);
      return;
    }
    writes.onSaved(sent, result.saved);
  };

  return (
    <Shell>
      <div className="flex items-start justify-between gap-[16px] mobile:flex-col">
        <div className="flex flex-col gap-[8px]">
          <h1 className="k-display text-[28px] leading-[1.15]">Your business profile</h1>
          {read ? (
            <p className="text-[15px] leading-[1.6] text-textItemBlur" data-testid="profile-summary">
              Built from {profile.pages.length} {profile.pages.length === 1 ? 'page' : 'pages'} on{' '}
              {hostOf(profile.pages[0].url)}. We found {found} of{' '}
              {Object.keys(profile.fields).length} details. Check each one and
              change anything that isn’t right.
            </p>
          ) : (
            <p className="text-[15px] leading-[1.6] text-textItemBlur" data-testid="profile-summary">
              Started from the details you gave us. Check them, and add
              anything else customers should know
              {covers.weeklyPosts ? ': the more your profile says, the more we can write about.' : '.'}
            </p>
          )}
        </div>
        {!covers.websiteReads ? null : read ? (
          <button
            type="button"
            onClick={rebuild}
            disabled={rebuilding || rebuildStale}
            aria-busy={rebuilding}
            title="Your own changes are kept"
            className={clsx(
              'shrink-0 h-[38px] px-[16px] rounded-[8px] border border-newBorder text-[14px] hover:border-btnPrimary',
              (rebuilding || rebuildStale) && 'opacity-60'
            )}
          >
            {rebuilding ? 'Starting…' : 'Read my website again'}
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleWebsite}
            aria-expanded={addingWebsite}
            aria-controls={addingWebsite ? 'ours-add-website' : undefined}
            title="Your own details are kept"
            className="shrink-0 h-[38px] px-[16px] rounded-[8px] border border-newBorder text-[14px] hover:border-btnPrimary"
          >
            Add my website
          </button>
        )}
      </div>
      {covers.websiteReads && !read && websiteOpened && (
        <div
          id="ours-add-website"
          hidden={!addingWebsite}
          className={addingWebsite ? undefined : 'hidden'}
        >
          <StartForm initialUrl={profile.websiteUrl} opened={opened} writes={writes} />
        </div>
      )}
      {rebuildProblem && (
        <SaveProblemNotice
          problem={rebuildProblem}
          onShowLatest={writes.onShowLatest}
          testId="profile-rebuild-error"
        />
      )}
      {profile.demo && (
        <div
          className="rounded-[10px] border border-amber-500/40 bg-amber-500/10 px-[16px] py-[12px] text-[14px] leading-[1.6]"
          data-testid="profile-demo-notice"
        >
          Demo mode: no AI service is connected, so this profile was put
          together with simple rules instead of AI. It is less complete, but
          every detail still links to where it came from.
        </div>
      )}
      {GROUPS.map((group) => (
        <section
          key={group.title}
          className="flex flex-col rounded-[18px] border border-newBorder px-[24px] py-[8px]"
        >
          <h2 className="pt-[16px] pb-[4px] text-[18px] font-[600]">{group.title}</h2>
          {group.fields.map((f) => (
            <ProfileFieldCard
              key={f.key}
              fieldKey={f.key}
              label={f.label}
              multiple={!!f.multiple}
              long={f.long}
              field={profile.fields[f.key]}
              pages={profile.pages}
              opened={opened}
              writes={writes}
            />
          ))}
        </section>
      ))}
      <section
        className="flex flex-col gap-[8px] rounded-[18px] border border-newBorder p-[24px]"
        data-testid="profile-next-step"
      >
        <h2 className="text-[18px] font-[600]">Plan your next post</h2>
        <Link href="/launches" className="text-[15px] font-[600] underline w-fit">
          Write your own post in Calendar
        </Link>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">
          {covers.weeklyPosts &&
            'If you’d like weekly drafts, check your profile details first. You can also use UK dates for ideas. '}
          Saving your profile doesn’t schedule anything.
        </p>
        {covers.weeklyPosts && (
          <Link href="/captions" className="text-[15px] underline w-fit">
            Go to your weekly posts
          </Link>
        )}
      </section>
    </Shell>
  );
};

export const BusinessProfilePage: FC = () => {
  const user = useUser();
  const orgId =
    typeof user?.orgId === 'string' && user.orgId ? user.orgId : undefined;
  // Bound SWR mutations and open forms must never follow a new business.
  return <ProfileForBusiness key={orgId} orgId={orgId} />;
};

const ProfileForBusiness: FC<{ orgId?: string }> = ({ orgId }) => {
  const [ready, setReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [switchedBusiness, setSwitchedBusiness] = useState(false);
  const { data, error, isLoading, mutate, loadLatest } = useBusinessProfile({
    revalidateOnMount: false,
    poll: ready && !loadFailed && !switchedBusiness,
  });
  // Waits for the answer first; a failed read hides nothing.
  const { data: features, error: featuresError } = usePlanFeatures(orgId);
  // OURS (2026-12-24): read only, to say before typing that saving needs a plan
  const { data: overview } = usePlanOverview(orgId);
  const needsPlan = overview?.plan.status === 'ended' || overview?.plan.status === 'trial-ended';
  const planPending = !!orgId && !features && !featuresError;
  const covers = {
    weeklyPosts: features?.weeklyPosts !== false,
    websiteReads: features?.websiteReads !== false,
  };
  // The versions saved here and the forms currently open on this page.
  const ownSaves = useRef(new Map<string, string>());
  const [round, setRound] = useState(0);
  const openRound = useRef(0);
  const active = useRef(false);
  const latestRead = useRef(0);

  const refresh = useCallback(async (reopen: boolean) => {
    if (!orgId || !active.current) return null;
    const seq = ++latestRead.current;
    // A save can supersede a pending read. Keep the newer data and explain
    // why the conflicted form is still open, even if the old read failed.
    const savedBefore = ownSaves.current.size;
    const superseded = () =>
      reopen && active.current && ownSaves.current.size > savedBefore
        ? 'Another change was saved while we were checking. Please try again to see the latest version.'
        : null;
    setLoadFailed(false);
    try {
      const result = await loadLatest();
      if (seq !== latestRead.current || !result) return superseded();
      if (reopen) {
        // Discard late saves from forms replaced by this explicit refresh.
        ownSaves.current.clear();
        setRound(++openRound.current);
      }
      setReady(true);
    } catch (err) {
      if (seq !== latestRead.current) return superseded();
      if (err instanceof BusinessSwitchedError) {
        setSwitchedBusiness(true);
        if (reopen) profileNavigation.reload();
      } else if (reopen) {
        return 'We couldn’t load the latest version just now. Check your connection and try again.';
      } else {
        setLoadFailed(true);
      }
    }
    return null;
  }, [loadLatest, orgId]);

  useEffect(() => {
    active.current = true;
    // Wait for a fresh load before pinning any forms, even if another
    // page (such as /captions) has just populated this business's cache.
    void refresh(false);
    return () => {
      active.current = false;
      latestRead.current += 1;
    };
  }, [refresh]);

  const wrongBusiness =
    switchedBusiness ||
    !orgId ||
    error instanceof BusinessSwitchedError ||
    (ready && !!data && data.organizationId !== orgId);

  const writes: ProfileWrites = {
    context: data?.context,
    latest: (opened) => {
      let context = opened;
      const seen = new Set<string>();
      while (context && ownSaves.current.has(context) && !seen.has(context)) {
        seen.add(context);
        context = ownSaves.current.get(context);
      }
      return context;
    },
    onSaved: (sent: string | undefined, saved: SavedProfile) => {
      if (!active.current || openRound.current !== round) return false;
      if (!orgId || saved.organizationId !== orgId) {
        setSwitchedBusiness(true);
        profileNavigation.reload();
        return false;
      }
      latestRead.current += 1;
      if (sent) ownSaves.current.set(sent, saved.context);
      void mutate(saved, { revalidate: false });
      return true;
    },
    onShowLatest: () => refresh(true),
  };

  if (wrongBusiness) {
    return (
      <Shell>
        <h1 className="k-display text-[28px] leading-[1.15]">Your business profile</h1>
        <div
          role="alert"
          className="flex flex-col gap-[12px] rounded-[18px] border border-newBorder p-[24px]"
          data-testid="profile-switched-business"
        >
          <div className="text-[16px] font-[600]">
            {orgId
              ? 'You switched to another business in another tab or window.'
              : 'We couldn’t check which business you’re signed in to.'}
          </div>
          <p className="text-[15px] leading-[1.6] text-textItemBlur">
            Reload this page before making any changes, so everything goes onto
            the right business.
          </p>
          <button
            type="button"
            onClick={() => profileNavigation.reload()}
            className="self-start h-[44px] px-[20px] rounded-full bg-btnPrimary text-white text-[15px] font-[500]"
          >
            Reload this page
          </button>
        </div>
      </Shell>
    );
  }

  if (loadFailed || (ready && error && !data)) {
    return (
      <Shell>
        <h1 className="k-display text-[28px] leading-[1.15]">Your business profile</h1>
        <div className="flex flex-col gap-[12px] rounded-[18px] border border-newBorder p-[24px]">
          <div className="text-[15px]">We couldn’t load your profile just now.</div>
          <button
            type="button"
            onClick={() => {
              void refresh(false);
            }}
            className="self-start h-[38px] px-[18px] rounded-full bg-btnPrimary text-white text-[14px]"
          >
            Try again
          </button>
        </div>
      </Shell>
    );
  }

  if (!ready || isLoading || !data || planPending) {
    return (
      <Shell>
        <LoadingState />
      </Shell>
    );
  }

  const profile = data.profile;

  if (!profile || profile.status === 'FAILED') {
    return <SetupView key={`setup-${round}`} profile={profile} writes={writes} covers={covers} needsPlan={needsPlan} />;
  }

  if (isBuilding(profile)) {
    return (
      <Shell>
        <h1 className="k-display text-[28px] leading-[1.15]">Your business profile</h1>
        <Progress profile={profile} />
      </Shell>
    );
  }

  return <ReadyView key={`ready-${round}`} profile={profile} writes={writes} covers={covers} />;
};
