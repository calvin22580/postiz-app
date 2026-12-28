'use client';
// OURS: one field of the business profile: its value(s), where each one came
// from on the owner's website, and an inline editor.
import { FC, useRef, useState } from 'react';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import type {
  ProfileField,
  ProfileFieldKey,
} from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import {
  BusinessProfile,
  ProfileWrites,
  SaveProblem,
  sendProfileWrite,
  UNCONFIRMED,
} from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';

// Why something wasn't saved. When the profile or the business changed, the
// owner chooses when to see the latest version: nothing is reloaded or sent
// again for them, and what they typed stays on screen until then.
export const SaveProblemNotice: FC<{
  problem: SaveProblem;
  onShowLatest: () => Promise<string | null> | void;
  testId?: string;
}> = ({ problem, onShowLatest, testId }) => {
  const busy = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const showLatest = async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    setRefreshError(null);
    try {
      const failed = await onShowLatest();
      if (failed) {
        setRefreshError(failed);
      }
    } catch {
      setRefreshError(
        'We couldn’t load the latest version just now. Check your connection and try again.'
      );
    } finally {
      busy.current = false;
      setRefreshing(false);
    }
  };

  return (
    <div
      role="alert"
      className="flex flex-col gap-[10px] rounded-[10px] border border-newBorder bg-newBgColor px-[16px] py-[12px] text-[15px]"
      data-testid={testId}
    >
      <div>
        <PlanMessage text={problem.text} />
      </div>
      {problem.changed && (
        <>
          <div className="text-[14px] leading-[1.5] text-textItemBlur">
            Showing the latest version clears all unsaved changes on this page.
            Copy anything you want to keep first.
          </div>
          {refreshError && (
            <div
              className="text-[14px] leading-[1.5] text-red-500"
              data-testid="profile-refresh-error"
            >
              {refreshError}
            </div>
          )}
          <button
            type="button"
            onClick={showLatest}
            disabled={refreshing}
            aria-busy={refreshing}
            className={clsx(
              'self-start h-[38px] px-[16px] rounded-[8px] border border-newBorder text-[14px] hover:border-btnPrimary',
              refreshing && 'opacity-60'
            )}
            data-testid="profile-show-latest"
          >
            {refreshing ? 'Loading…' : 'Show the latest version'}
          </button>
        </>
      )}
    </div>
  );
};

export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

export const pageLabel = (
  url: string,
  pages: { url: string; title: string }[]
) => {
  try {
    const u = new URL(url);
    if (u.pathname === '/' || u.pathname === '') return 'Homepage';
    const title = pages.find((p) => p.url === url)?.title?.split(/\s[|–—-]\s/)[0];
    return title || u.pathname.replace(/^\/|\/$/g, '');
  } catch {
    return url;
  }
};

// no need to repeat the quote when it says exactly what the value says
export const sameText = (a: string, b: string) =>
  a.replace(/\s+/g, ' ').trim().toLowerCase() ===
  b.replace(/\s+/g, ' ').trim().toLowerCase();

export const ProfileFieldCard: FC<{
  fieldKey: ProfileFieldKey;
  label: string;
  multiple: boolean;
  long?: boolean;
  field: ProfileField;
  pages: BusinessProfile['pages'];
  opened?: string;
  writes: ProfileWrites;
}> = ({ fieldKey, label, multiple, long, field, pages, opened, writes }) => {
  const fetch = useFetch();
  const toaster = useToaster();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  // the version of the profile this edit was started on
  const [editOpened, setEditOpened] = useState<string | undefined>();
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const empty = field.claims.length === 0;

  const startEdit = () => {
    setDraft(field.claims.map((c) => c.value).join('\n'));
    setProblem((current) => (current?.changed ? current : null));
    setEditOpened(opened ?? writes.context);
    setEditing(true);
  };

  const save = async () => {
    // one save at a time, and never retry a stale edit until refreshed
    if (busy.current || problem?.changed) return;
    busy.current = true;
    setSaving(true);
    setProblem(null);
    const values = multiple
      ? draft.split('\n').map((v) => v.trim()).filter(Boolean)
      : [draft.replace(/\s*\n\s*/g, ' ').trim()].filter(Boolean);
    const sent = writes.latest(editOpened);
    const result = await sendProfileWrite(
      fetch,
      `/ours/business-profile/fields/${fieldKey}`,
      { method: 'PUT', body: JSON.stringify({ values, context: sent }) },
      { failed: 'We could not save that. Please try again.', unconfirmed: UNCONFIRMED }
    );
    busy.current = false;
    setSaving(false);
    if ('problem' in result) {
      setProblem(result.problem);
      return;
    }
    if (!writes.onSaved(sent, result.saved)) return;
    setEditing(false);
    const { insteadOf = [] } = result.saved;
    toaster.show(
      `${label} saved${insteadOf.length ? `. Your posts no longer use “${insteadOf.join('” or “')}”` : ''}`,
      'success'
    );
  };

  return (
    <div
      className="flex flex-col gap-[10px] py-[20px] border-t border-newBorder first:border-t-0"
      data-testid={`profile-field-${fieldKey}`}
    >
      <div className="flex items-center justify-between gap-[12px]">
        <div className="text-[13px] font-[600] uppercase tracking-[0.04em] text-textItemBlur">
          {label}
        </div>
        {!editing && (
          <button
            type="button"
            onClick={startEdit}
            className="text-[14px] text-textItemBlur underline-offset-[3px] hover:text-newTextColor hover:underline"
          >
            {empty ? 'Add' : 'Edit'}
          </button>
        )}
      </div>

      {editing ? (
        <div className="flex flex-col gap-[10px]">
          {multiple || long ? (
            <textarea
              autoFocus
              disabled={saving}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={multiple ? Math.max(3, draft.split('\n').length + 1) : 3}
              aria-label={label}
              className="w-full rounded-[8px] border border-newBorder bg-newBgColor px-[14px] py-[10px] text-[15px] leading-[1.5] outline-none focus:border-btnPrimary"
            />
          ) : (
            <input
              autoFocus
              disabled={saving}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // Enter can confirm a character in an input method editor.
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (!problem?.changed) void save();
                }
              }}
              aria-label={label}
              className="w-full h-[44px] rounded-[8px] border border-newBorder bg-newBgColor px-[14px] text-[15px] outline-none focus:border-btnPrimary"
            />
          )}
          {multiple && (
            <div className="text-[13px] text-textItemBlur">One per line.</div>
          )}
          {problem &&
            (problem.changed ? (
              <SaveProblemNotice
                problem={problem}
                onShowLatest={writes.onShowLatest}
              />
            ) : (
              <div role="alert" className="text-[14px] text-red-500">
                {problem.text}
              </div>
            ))}
          <div className="flex gap-[10px]">
            <button
              type="button"
              onClick={save}
              disabled={saving || !!problem?.changed}
              className={clsx(
                'h-[38px] px-[18px] rounded-[10px] bg-btnPrimary text-white text-[14px] font-[500]',
                (saving || problem?.changed) && 'opacity-60'
              )}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setEditing(false)}
              className="h-[38px] px-[18px] rounded-[8px] text-[14px] text-textItemBlur hover:text-newTextColor"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : empty ? (
        <div className="text-[15px] text-textItemBlur" data-testid="not-found">
          {field.ownerEdited
            ? 'Left blank by you.'
            : pages.length
            ? 'Not found on your website.'
            : 'Not added yet.'}
        </div>
      ) : (
        <ul className="flex flex-col gap-[14px]">
          {field.claims.map((claim, i) => (
            <li key={i} className="flex flex-col gap-[6px]">
              <div className="text-[16px] leading-[1.5] whitespace-pre-wrap">
                {claim.value}
              </div>
              {claim.origin === 'owner' ? (
                <span
                  className="self-start rounded-full bg-newBgLineColor px-[10px] py-[2px] text-[12px] text-textItemBlur"
                  data-testid="owner-entered"
                >
                  Added by you
                </span>
              ) : (
                claim.sources.map((s, j) => (
                  <div
                    key={j}
                    className="flex flex-col gap-[2px] border-s-2 border-newBorder ps-[10px] text-[13px] text-textItemBlur"
                    data-testid="claim-source"
                  >
                    {!sameText(s.quote, claim.value) && (
                      <span className="italic">“{s.quote}”</span>
                    )}
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="self-start underline decoration-newBorder underline-offset-[3px] hover:text-newTextColor"
                    >
                      Source: {pageLabel(s.url, pages)}
                    </a>
                  </div>
                ))
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
