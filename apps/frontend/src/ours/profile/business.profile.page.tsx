'use client';
// OURS: "Your business profile". Enter a website, watch it being read, then
// check and edit what we found. Every detail shows where it came from. No
// website, or it couldn't be read: start from the owner's own details.
import { FC, FormEvent, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  BusinessProfile,
  isBuilding,
  readError,
  useBusinessProfile,
} from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { ProfileFieldCard } from '@gitroom/frontend/ours/profile/profile.field';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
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

const Shell: FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex-1 bg-newBgColorInner overflow-auto p-[40px] mobile:p-[16px]">
    <div className="max-w-[720px] mx-auto flex flex-col gap-[28px]">{children}</div>
  </div>
);

const StartForm: FC<{
  initialUrl?: string;
  error?: string | null;
  onStarted: (p: BusinessProfile) => void;
}> = ({ initialUrl, error, onStarted }) => {
  const fetch = useFetch();
  const [url, setUrl] = useState(initialUrl || '');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    const res = await fetch('/ours/business-profile/build', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
    setSubmitting(false);
    if (!res.ok) {
      setFormError(
        (await readError(res)) || 'We could not start reading that website. Please try again.'
      );
      return;
    }
    onStarted((await res.json()).profile);
  };

  const shown = formError || error;
  return (
    <form onSubmit={submit} className="flex flex-col gap-[14px]" data-testid="profile-start">
      <label htmlFor="ours-website" className="text-[14px] font-[500]">
        Your website address
      </label>
      <div className="flex gap-[10px] mobile:flex-col">
        <input
          id="ours-website"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="yourbusiness.co.uk"
          inputMode="url"
          autoComplete="url"
          className="flex-1 h-[48px] rounded-[10px] border border-newBorder bg-newBgColor px-[16px] text-[16px] outline-none focus:border-btnPrimary"
        />
        <button
          type="submit"
          disabled={submitting || !url.trim()}
          className={clsx(
            'h-[48px] px-[22px] rounded-full bg-btnPrimary text-white text-[15px] font-[500] whitespace-nowrap',
            (submitting || !url.trim()) && 'opacity-60'
          )}
        >
          {submitting ? 'Starting…' : 'Read my website'}
        </button>
      </div>
      {shown && (
        <div
          role="alert"
          className="rounded-[10px] border border-newBorder bg-newBgColor px-[16px] py-[12px] text-[15px]"
          data-testid="profile-error"
        >
          <PlanMessage text={shown} />
        </div>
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

// For a business without a website, or whose website we couldn't read: the
// two details a first week of posts needs, in the owner's own words. Nothing
// is read from the web and nothing is posted.
const OwnerForm: FC<{
  profile?: BusinessProfile | null;
  onSaved: (p: BusinessProfile) => void;
  onChanged: () => void;
}> = ({ profile, onSaved, onChanged }) => {
  const fetch = useFetch();
  // details kept from an earlier read start filled in
  const [businessName, setBusinessName] = useState(
    profile?.fields.businessName.claims[0]?.value || ''
  );
  const [service, setService] = useState(
    profile?.fields.services.claims[0]?.value || ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const complete = !!businessName.trim() && !!service.trim();
  const keepsEarlier = !!profile && Object.values(profile.fields).some((f) => f.claims.length);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    const res = await fetch('/ours/business-profile/manual', {
      method: 'POST',
      body: JSON.stringify({ businessName, service }),
    });
    setSubmitting(false);
    if (!res.ok) {
      setFormError((await readError(res)) || 'We could not save your details. Please try again.');
      // the profile changed elsewhere (another tab, a website read): show it as it is now
      if (res.status === 409) {
        onChanged();
      }
      return;
    }
    onSaved((await res.json()).profile);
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
          autoFocus
          required
          maxLength={200}
          value={businessName}
          onChange={(e) => setBusinessName(e.target.value)}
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
          value={service}
          onChange={(e) => setService(e.target.value)}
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
        {keepsEarlier && ' Anything else we found before is kept.'}
      </p>
      {formError && (
        <div
          role="alert"
          className="rounded-[10px] border border-newBorder bg-newBgColor px-[16px] py-[12px] text-[15px]"
          data-testid="profile-owner-error"
        >
          <PlanMessage text={formError} />
        </div>
      )}
      <button
        type="submit"
        disabled={submitting || !complete}
        className={clsx(
          'self-start h-[48px] px-[22px] rounded-full bg-btnPrimary text-white text-[15px] font-[500]',
          (submitting || !complete) && 'opacity-60'
        )}
      >
        {submitting ? 'Saving…' : 'Save my details'}
      </button>
    </form>
  );
};

// The way in without a website, under the website form.
const OwnerStart: FC<{
  profile?: BusinessProfile | null;
  onSaved: (p: BusinessProfile) => void;
  onChanged: () => void;
}> = ({ profile, onSaved, onChanged }) => {
  const [open, setOpen] = useState(false);
  return (
    <section className="flex flex-col gap-[12px] border-t border-newBorder pt-[24px]">
      <h2 className="text-[18px] font-[600]">No website, or we couldn’t read it?</h2>
      <p className="text-[15px] leading-[1.6] text-textItemBlur">
        Tell us your business name and one thing you do, and we’ll start your
        profile from that. We only use what you type.
      </p>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={open ? 'ours-owner-details' : undefined}
        className="self-start h-[38px] px-[16px] rounded-[8px] border border-newBorder text-[14px] hover:border-btnPrimary"
      >
        Enter my details instead
      </button>
      {open && <OwnerForm profile={profile} onSaved={onSaved} onChanged={onChanged} />}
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

export const BusinessProfilePage: FC = () => {
  const { data, error, isLoading, mutate } = useBusinessProfile();
  const fetch = useFetch();
  const [rebuildError, setRebuildError] = useState<string | null>(null);
  const [addingWebsite, setAddingWebsite] = useState(false);
  const profile = data?.profile;
  const setProfile = (p: BusinessProfile) => mutate({ profile: p }, { revalidate: false });

  const rebuild = async () => {
    setRebuildError(null);
    const res = await fetch('/ours/business-profile/build', {
      method: 'POST',
      body: JSON.stringify({ url: profile!.websiteUrl }),
    });
    if (!res.ok) {
      setRebuildError((await readError(res)) || 'We could not start reading your website again.');
      return;
    }
    setProfile((await res.json()).profile);
  };

  if (isLoading) {
    return (
      <Shell>
        <LoadingState />
      </Shell>
    );
  }

  if (error) {
    return (
      <Shell>
        <h1 className="k-display text-[28px] leading-[1.15]">Your business profile</h1>
        <div className="flex flex-col gap-[12px] rounded-[18px] border border-newBorder p-[24px]">
          <div className="text-[15px]">We couldn’t load your profile just now.</div>
          <button
            type="button"
            onClick={() => mutate()}
            className="self-start h-[38px] px-[18px] rounded-full bg-btnPrimary text-white text-[14px]"
          >
            Try again
          </button>
        </div>
      </Shell>
    );
  }

  if (!profile || profile.status === 'FAILED') {
    return (
      <Shell>
        <div className="flex flex-col gap-[10px]">
          <h1 className="k-display text-[28px] leading-[1.15]">Let’s get to know your business</h1>
          <p className="text-[16px] leading-[1.6] text-textItemBlur">
            Start with your website, if you have one. We’ll put together a short
            profile of your business for you to check, so everything we write
            later sounds like you and gets the facts right.
          </p>
        </div>
        <StartForm
          initialUrl={profile?.websiteUrl}
          error={profile?.errorMessage}
          onStarted={setProfile}
        />
        <OwnerStart profile={profile} onSaved={setProfile} onChanged={() => mutate()} />
      </Shell>
    );
  }

  if (isBuilding(profile)) {
    return (
      <Shell>
        <h1 className="k-display text-[28px] leading-[1.15]">Your business profile</h1>
        <Progress profile={profile} />
      </Shell>
    );
  }

  const found = Object.values(profile.fields).filter((f) => f.claims.length).length;
  // no pages: started from the owner's own details, nothing has been read yet
  const read = profile.pages.length > 0;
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
              anything else customers should know: the more your profile
              says, the more we can write about.
            </p>
          )}
        </div>
        {read ? (
          <button
            type="button"
            onClick={rebuild}
            title="Your own changes are kept"
            className="shrink-0 h-[38px] px-[16px] rounded-[8px] border border-newBorder text-[14px] hover:border-btnPrimary"
          >
            Read my website again
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setAddingWebsite(!addingWebsite)}
            aria-expanded={addingWebsite}
            title="Your own details are kept"
            className="shrink-0 h-[38px] px-[16px] rounded-[8px] border border-newBorder text-[14px] hover:border-btnPrimary"
          >
            Add my website
          </button>
        )}
      </div>
      {!read && addingWebsite && (
        <StartForm initialUrl={profile.websiteUrl} onStarted={setProfile} />
      )}
      {rebuildError && (
        <div role="alert" className="rounded-[10px] border border-newBorder px-[16px] py-[12px] text-[15px]">
          <PlanMessage text={rebuildError} />
        </div>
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
              onSaved={setProfile}
            />
          ))}
        </section>
      ))}
      <section
        className="flex flex-col gap-[8px] rounded-[18px] border border-newBorder p-[24px]"
        data-testid="profile-next-step"
      >
        <h2 className="text-[18px] font-[600]">Next: your weekly posts</h2>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">
          We write your posts only from the details above, so check them
          first. Nothing is posted until you approve it.
        </p>
        <Link href="/captions" className="text-[15px] underline w-fit">
          Go to your weekly posts
        </Link>
      </section>
    </Shell>
  );
};
