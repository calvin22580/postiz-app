'use client';
// OURS (2026-12-27): "Link page": the owner fills in one public page for their
// social media bio and sees it as visitors will. Nothing is online until they
// press "Put my page online".
import { FC, ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { SecondaryButton } from '@gitroom/frontend/ours/captions/caption.card';
import { isBusinessSwitchedRefusal } from '@gitroom/frontend/ours/captions/captions.hooks';
import { CopyButton } from '@gitroom/frontend/ours/blog/blog.card';
import { BrandKitPanel } from '@gitroom/frontend/ours/graphics/brand.kit.panel';
import { useBrandKit, useBrandLogo } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import { legalFacts } from '@gitroom/frontend/ours/legal/legal';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { Button, Card, Notice } from '@gitroom/frontend/ours/plans/plan.ui';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { LinkPageDraft, LinkPageOverview, useLinkPage, useLinkPagePosts, useLinkPageStatus } from '@gitroom/frontend/ours/link-page/link.page.hooks';
import { LinkPageView } from '@gitroom/frontend/ours/link-page/link.page.view';
import { INTRO_MAX, LABEL_MAX, LINKS_MAX, NAME_MAX, nameFrom, TITLE_MAX, URL_MAX } from '@gitroom/nestjs-libraries/ours/link-page/link.page.config';
import { DEFAULT_BRAND_COLOUR } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';

const FIELD =
  'h-[44px] w-full min-w-0 rounded-[10px] border border-newBorder bg-newBgColorInner px-[12px] text-[16px] outline-none focus:border-btnPrimary disabled:opacity-60';

const Page: FC<{ children: ReactNode }> = ({ children }) => (
  <div className="flex-1 overflow-auto bg-newBgColorInner p-[40px] mobile:p-[16px]">
    <div className="mx-auto flex max-w-[1080px] flex-col gap-[28px]">{children}</div>
  </div>
);

const Field: FC<{
  label: string;
  value: string;
  max: number;
  onChange: (value: string) => void;
  type?: 'text' | 'tel' | 'email';
  hint?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
  testId: string;
}> = ({ label, value, max, onChange, type = 'text', hint, placeholder, disabled, testId }) => {
  const id = useId();
  return (
    <div className="flex flex-col gap-[6px]">
      <label htmlFor={id} className="text-[15px] font-[600]">{label}</label>
      <input
        id={id} type={type} value={value} maxLength={max} placeholder={placeholder} disabled={disabled} className={FIELD}
        aria-describedby={hint ? `${id}-hint` : undefined} data-testid={testId} onChange={(e) => onChange(e.target.value)}
      />
      {hint && <span id={`${id}-hint`} className="text-[13px] leading-[1.5] text-textItemBlur [overflow-wrap:anywhere]">{hint}</span>}
    </div>
  );
};

type Links = LinkPageDraft['links'];

const LinksField: FC<{ links: Links; onChange: (links: Links) => void; disabled: boolean }> = ({ links, onChange, disabled }) => {
  const swap = (at: number, to: number) => {
    const next = [...links];
    [next[at], next[to]] = [next[to], next[at]];
    onChange(next);
  };
  const set = (at: number, part: Partial<Links[number]>) => onChange(links.map((link, i) => (i === at ? { ...link, ...part } : link)));
  return (
    <div role="group" aria-label="Buttons" className="flex flex-col gap-[12px]">
      <div className="flex flex-col gap-[2px]">
        <span className="text-[15px] font-[600]">Buttons</span>
        <span className="text-[13px] leading-[1.5] text-textItemBlur">Your website, booking page, menu, price list or this month’s offer.</span>
      </div>
      {links.map((link, i) => (
        <div key={i} role="group" aria-label={`Button ${i + 1}`} className="flex flex-col gap-[8px] rounded-[12px] border border-newBorder p-[12px]" data-testid="link-page-link">
          <input
            type="text" aria-label="What it says" placeholder="Book online" value={link.label} maxLength={LABEL_MAX} disabled={disabled}
            className={FIELD} data-testid="link-page-link-label" onChange={(e) => set(i, { label: e.target.value })}
          />
          <input
            type="text" inputMode="url" autoCapitalize="none" aria-label="The web page it opens" placeholder="www.yourbusiness.co.uk" value={link.url}
            maxLength={URL_MAX} disabled={disabled} className={FIELD} data-testid="link-page-link-url" onChange={(e) => set(i, { url: e.target.value })}
          />
          {!disabled && (
            <span className="flex flex-wrap gap-[16px] text-[14px]">
              {i > 0 && <button type="button" className="min-h-[24px] underline" onClick={() => swap(i, i - 1)}>Move up</button>}
              {i < links.length - 1 && <button type="button" className="min-h-[24px] underline" onClick={() => swap(i, i + 1)}>Move down</button>}
              <button type="button" className="min-h-[24px] underline" onClick={() => onChange(links.filter((_, at) => at !== i))}>Remove</button>
            </span>
          )}
        </div>
      ))}
      {!disabled && links.length < LINKS_MAX && (
        <span className="self-start">
          <Button testId="link-page-add" onClick={() => onChange([...links, { label: '', url: '' }])}>Add a button</Button>
        </span>
      )}
    </div>
  );
};

const Preview: FC<{ draft: LinkPageDraft }> = ({ draft }) => {
  const { data: kit } = useBrandKit();
  const { data: logo } = useBrandLogo(kit?.hasLogo ? kit.updatedAt || 'logo' : null);
  const { data: posts } = useLinkPagePosts(draft.postsFrom);
  return (
    <div className="flex flex-col gap-[10px]">
      <h2 className="text-[17px] font-[600]">What people will see</h2>
      {/* a picture of the page: its links aren't for the owner to follow here */}
      <div inert className="max-h-[720px] overflow-hidden rounded-[28px] border border-newBorder bg-[#F6F4EF]" data-testid="link-page-preview">
        <LinkPageView
          heading="p"
          logo={(kit?.hasLogo && logo) || null}
          page={{
            ...draft,
            title: draft.title || 'Your business',
            links: draft.links.filter(({ label }) => label.trim()),
            posts: (draft.postsFrom && posts) || [],
            colour: kit?.colour || DEFAULT_BRAND_COLOUR,
          }}
        />
      </div>
    </div>
  );
};

const Editor: FC<{ data: LinkPageOverview; onSaved: (next: LinkPageOverview) => unknown }> = ({ data, onSaved }) => {
  const fetch = useFetch();
  const postsId = useId();
  // the saved page the owner is changing, and what they have made of it
  const [seen, setSeen] = useState({ page: data.page, version: data.version });
  const [draft, setDraft] = useState(data.page);
  // the address follows the business's name until the owner types their own
  const [ownName, setOwnName] = useState(data.saved);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const sending = useRef(false);
  const { canChange, online, nameFixed, blocked, base, channels, organizationId } = data;
  const contact = legalFacts().contactEmail;
  const locked = !canChange || !!busy;
  const same = (a: LinkPageDraft, b: LinkPageDraft) => JSON.stringify(a) === JSON.stringify(b);
  const changed = !same(draft, seen.page);
  const change = (part: Partial<LinkPageDraft>) => {
    setDraft((now) => ({ ...now, ...part }));
    setError(null);
    setDone(null);
  };
  const take = (next: LinkPageOverview) => {
    setSeen({ page: next.page, version: next.version });
    setDraft(next.page);
    setOwnName(next.saved);
  };
  // A newer answer fills the form unless the owner is part way through. Then it
  // keeps the version they saw, and saving says the page has changed since.
  useEffect(() => {
    if (data.version === seen.version && same(data.page, seen.page)) return;
    if (!changed) take(data);
    else if (same(data.page, seen.page)) setSeen({ page: data.page, version: data.version });
  }, [data, seen, changed]);
  // leaving with changes that aren't saved asks first
  useEffect(() => {
    if (!changed) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [changed]);

  const send = async (path: string, body: object, message: string, saved: boolean) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(message);
    setError(null);
    setDone(null);
    try {
      const res = await fetch(path, { method: 'PUT', body: JSON.stringify({ ...body, organizationId }) });
      if (res.ok) {
        const next: LinkPageOverview = await res.json();
        await onSaved(next);
        // taking the page down leaves unsaved changes as they are
        if (saved) take(next);
        setDone(message);
      } else if (await isBusinessSwitchedRefusal(res)) {
        setError('You’ve switched to another business since this page opened. Reload the page to see it.');
      } else {
        setError((await readError(res)) || 'We couldn’t save your page. Please try again.');
      }
    } catch {
      setError('We couldn’t save your page. Please try again.');
    }
    sending.current = false;
    setBusy(null);
  };

  const save = (goOnline: boolean, message: string) =>
    send('/ours/link-page', { ...draft, name: draft.name.replace(/^-+|-+$/g, ''), version: seen.version, online: goOnline }, message, true);

  const address = `${base}/${data.page.name}`;
  const short = (url: string) => url.replace(/^https?:\/\//, '');
  return (
    <>
      {blocked && (
        <Notice tone="attention" testId="link-page-blocked">
          We’ve taken this page down. If you think that’s a mistake, write to{' '}
          <a className="underline" href={`mailto:${contact}`}>{contact}</a>. You can still change it here and save it.
        </Notice>
      )}
      {online && !blocked && (
        <Card testId="link-page-online">
          <div className="flex flex-col gap-[4px]">
            <h2 className="text-[17px] font-[600]">Your page is online</h2>
            <a className="text-[15px] underline [overflow-wrap:anywhere]" href={address} target="_blank" rel="noopener noreferrer">{short(address)}</a>
            <p className="text-[14px] leading-[1.6] text-textItemBlur">
              Copy the address, then paste it in your Instagram, TikTok or Facebook bio, where it asks for your website.
            </p>
          </div>
          <span className="flex flex-wrap gap-[10px]">
            <CopyButton testId="link-page-copy" label="Copy the address" text={address} />
            {canChange && (
              <SecondaryButton testId="link-page-down" disabled={!!busy} onClick={() => send('/ours/link-page/down', {}, 'Your page is no longer online.', false)}>
                Take it down
              </SecondaryButton>
            )}
          </span>
        </Card>
      )}
      {!canChange && <Notice>Only the owner or an admin can change this page.</Notice>}
      <div className="grid grid-cols-[minmax(0,1fr)_360px] items-start gap-[28px] tablet:grid-cols-1 mobile:grid-cols-1">
        <Card>
          <form
            className="flex flex-col gap-[22px]"
            onSubmit={(e) => {
              e.preventDefault();
              if (canChange) void save(!blocked, online && !blocked ? 'Saved. Your page shows the changes now.' : blocked ? 'Saved. Nobody can see it yet.' : 'Your page is online.');
            }}
          >
            <Field
              label="Name of your business" value={draft.title} max={TITLE_MAX} disabled={locked} testId="link-page-title"
              onChange={(title) => change({ title, ...(!ownName && { name: nameFrom(title) }) })}
            />
            <Field
              label="One line about you" value={draft.intro} max={INTRO_MAX} disabled={locked} testId="link-page-intro"
              placeholder="Family plumbers in Leeds since 1998" onChange={(intro) => change({ intro })}
            />
            <div className="grid grid-cols-2 gap-[16px] mobile:grid-cols-1">
              <Field label="Phone" type="tel" value={draft.phone} max={40} disabled={locked} testId="link-page-phone" onChange={(phone) => change({ phone })} />
              <Field
                label="WhatsApp" type="tel" value={draft.whatsapp} max={40} disabled={locked} testId="link-page-whatsapp"
                hint="With the country code, like +44 7700 900123." onChange={(whatsapp) => change({ whatsapp })}
              />
            </div>
            <Field
              label="Email" type="email" value={draft.email} max={254} disabled={locked} testId="link-page-email"
              hint="Everyone who opens the page can see your phone number and email. Leave out any you’d rather keep private."
              onChange={(email) => change({ email })}
            />
            <LinksField links={draft.links} disabled={locked} onChange={(links) => change({ links })} />
            <div className="flex flex-col gap-[6px]">
              <label htmlFor={postsId} className="text-[15px] font-[600]">Show your latest posts from</label>
              <select
                id={postsId} className={FIELD} disabled={locked} value={draft.postsFrom || ''} data-testid="link-page-posts"
                onChange={(e) => change({ postsFrom: e.target.value || null })}
              >
                <option value="">No posts</option>
                {draft.postsFrom && !channels.some(({ id }) => id === draft.postsFrom) && (
                  <option value={draft.postsFrom}>A channel you’ve disconnected</option>
                )}
                {channels.map(({ id, label }) => (
                  <option key={id} value={id}>{label}</option>
                ))}
              </select>
              <span className="text-[13px] leading-[1.5] text-textItemBlur">
                New posts you send from here with a picture appear on the page by themselves. TikTok and YouTube aren’t offered, because posts there can be private, and LinkedIn doesn’t allow it.
              </span>
            </div>
            <Field
              label="Your page’s address" value={draft.name} max={NAME_MAX} disabled={locked || nameFixed} testId="link-page-name"
              hint={nameFixed ? 'This stays the same, because it may be in your bio already.' : <>{short(base)}/{draft.name || '…'} It can’t change once your page has been online.</>}
              onChange={(name) => {
                setOwnName(true);
                change({ name: name.toLowerCase().replace(/[\s-]+/g, '-') });
              }}
            />
            <div aria-live="polite" className="empty:hidden">
              {done && <p className="text-[14px] leading-[1.6]" data-testid="link-page-done">{done}</p>}
            </div>
            {error && (
              <div role="alert" className="text-[14px] leading-[1.6] text-red-500" data-testid="link-page-error">
                <PlanMessage text={error} />
              </div>
            )}
            {canChange && (
              <span className="flex flex-wrap items-center gap-[10px]">
                {!blocked && (
                  <button
                    type="submit" disabled={!!busy} data-testid="link-page-save"
                    className="min-h-[44px] rounded-[10px] bg-btnPrimary px-[20px] text-[15px] font-[500] text-white disabled:opacity-60"
                  >
                    {busy ? 'Saving…' : online ? 'Save changes' : 'Put my page online'}
                  </button>
                )}
                {(!online || blocked) && (
                  <Button testId="link-page-later" disabled={!!busy} onClick={() => save(false, 'Saved. Nobody can see it yet.')}>
                    Save for later
                  </Button>
                )}
              </span>
            )}
          </form>
        </Card>
        <div className="sticky top-0 flex flex-col gap-[20px] tablet:static mobile:static">
          <Preview draft={draft} />
          {canChange && <BrandKitPanel title="Your colour and logo" about="Your page uses these straight away, and so do your post graphics." />}
        </div>
      </div>
    </>
  );
};

export const LinkPageScreen: FC = () => {
  const { data: status, error: statusError } = useLinkPageStatus();
  const { data, error, mutate } = useLinkPage();
  return (
    <Page>
      <div className="flex flex-col gap-[6px]">
        <h1 className="text-[28px] font-[700] leading-[1.2]" data-testid="link-page-heading">One page for your bio</h1>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">
          Instagram and TikTok give you room for one link. Point it here, and people can call you, message you, book or see your latest work.
        </p>
      </div>
      {status?.on === false ? (
        <Notice testId="link-page-off">Link pages aren’t switched on yet.</Notice>
      ) : error || (statusError && !data) ? (
        <Notice tone="attention">
          {error instanceof BusinessSwitchedError ? (
            'You’ve switched to another business since this page opened. Reload the page to see it.'
          ) : (
            <>
              We couldn’t load your link page.{' '}
              <button type="button" className="underline" onClick={() => mutate()}>Try again</button>
            </>
          )}
        </Notice>
      ) : !data ? (
        <div role="status" aria-label="Loading your link page" className="h-[420px] animate-pulse rounded-[18px] bg-newBgLineColor" />
      ) : (
        <Editor key={data.organizationId} data={data} onSaved={(next) => mutate(next, { revalidate: false })} />
      )}
    </Page>
  );
};
