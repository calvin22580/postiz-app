'use client';

// OURS (2026-12-15): keep split-save recovery inside the open editor. No
// content or version checks are persisted or shared with another edit.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useDecisionModal } from '@gitroom/frontend/components/layout/new-modal';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { setSent } from '@gitroom/frontend/ours/editor/kept.post';
import { nameApart, NamedChannel, useChannelLabel } from '@gitroom/frontend/ours/channels/channel.label';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import { holdUntilReloaded } from './calendar.hold';
import { watchAnswer } from './calendar.answer';
import { Action, Loaded, Save, channelSaves, sameEdits, sameVersion, saveBatches, sendChannels, version } from './calendar.save';

const actions = { update: 'update', schedule: 'schedule', now: 'Post Now', draft: 'draft' };
const review = 'Copy your changes and reopen these posts in Calendar to edit them.';
const uncertain = 'Some changes may already be saved. Check before retrying to avoid duplicates.';
const signedOut = 'You’ve been signed out, so these changes weren’t saved. Copy your text, then sign in again.';
// How long a save waits for the server's answer before the editor unlocks.
// Long enough for a slow connection; Delete waits 15 seconds
// (calendar.delete.ts). A question the dashboard asks about the answer, such
// as signing in again or paying, isn't waited for.
const unanswered = 20_000;
type Sent = Awaited<ReturnType<typeof sendChannels>>;
type Batch = Parameters<typeof sendChannels>[2];
// Only the controls the owner changes here count as edits. A setting that
// finishes loading after a quick Update, like the shortlink preference after
// a reload, is not one (QA R16-003). Text, media and settings come from
// readValues, compared by sameEdits, which leaves out settings that appear
// only after Update, such as late-loading internal plugs.
export const launchControls = (state: ReturnType<typeof useLaunchStore.getState>) =>
  JSON.stringify([state.date, state.channelDates, state.tags, state.repeater]);

export function useCalendarSave(
  opened: Loaded & { siblings?: Loaded[] },
  integrations: NamedChannel[],
  setLoading: (value: boolean) => void,
  mutate: () => void,
  readValues: () => Promise<unknown>,
  prefilled = false
) {
  const fetch = useFetch();
  const toast = useToaster();
  const decision = useDecisionModal();
  const user = useUser();
  const label = useChannelLabel(integrations);
  const t = useT();
  // OURS (2026-12-22): the server refused this editor's older copy (QA R12-001).
  const stale = t('ours_calendar_stale', 'Someone changed or withdrew this post after you opened it, so your changes haven’t been saved. Your text is still here: copy anything you want to keep, then close this editor and open the post again from Calendar to see the latest version.');
  // A later channel's refusal, after an earlier one saved: only it is stale.
  const staleSome = t('ours_calendar_stale_some', 'Someone changed or withdrew these channels after you opened them, so they weren’t saved.');
  // The refusal may follow an earlier channel's commit in the same request.
  const staleUnsure = t('ours_calendar_stale_unsure', 'At least one channel changed after you opened it. Check before retrying to see which channels were saved.');
  // Chat prefills ExistingData with temporary IDs. Its mutate callback
  // advances the chat on success, so never use it to refresh after a failure.
  const temporary = prefilled && !!opened.integration && !opened.siblings?.length &&
    !opened.calendarCheck && opened.posts.every(p => !p.updatedAt && !p.creationMethod);
  const loaded = opened.integration && !temporary ? [opened, ...(opened.siblings || [])] : [];
  const identity = JSON.stringify([user?.id, user?.orgId, temporary, version(opened), opened.siblings?.map(version)]);
  const edit = useRef({
    identity, active: false, busy: false, finished: false, invalid: false, stale: false,
    // Writes sent from this editor, so a late answer knows if it is the latest,
    // and late answers concluded, so a check running meanwhile leaves them be.
    sent: 0, settled: 0,
    // Whether an answer is being waited for, and how many writes could still
    // go through: unanswered, given up on or not, or lost after that.
    waiting: false, open: 0,
    saveIds: new Map<string, string>(),
    // A duplicate confirms an earlier commit, but not its action or content.
    // Keep it out of pending writes and never match it to the current edits.
    saved: new Map<string, { type: Action; fingerprint: string } | null>(),
    uncertain: new Set<string>(), changed: new Set<string>(),
  }).current;
  const previous = useRef<{ type: Action; choices: Map<string, Action> } | null>(null);
  // OURS (2026-12-22): a save gives the post a new group, so until the
  // calendar reloads, its cards show a copy the server would refuse. They are
  // held until then, also once this editor closes (QA R14-003).
  const holdOpened = () => holdUntilReloaded(loaded.map(p => p.posts[0]?.id), 'moving');
  const refresh = () => {
    if (!edit.active || temporary) return;
    holdOpened();
    mutate();
  };
  const [notice, setNotice] = useState('');
  // Locks the editor from Update until the save ends, as the weekly editor
  // does, so no correction can be typed into a write in flight (QA R16-002).
  const [saving, setSaving] = useState(false);
  const snapshot = useRef('');
  // The controls as this render shows them: the editor at Update. Compared
  // with the store itself, not a copy updated after React commits, so a tag
  // that lands mid-save is never missed.
  const controls = useLaunchStore(launchControls);
  // What had focus when the save began, given back when the editor unlocks.
  const trigger = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (edit.identity !== identity) {
      edit.invalid = true;
      setLoading(false);
      // Abandoned: unlock now, not when the request settles, so the owner
      // can copy their text and read the notice.
      if (!edit.finished) setSaving(false);
    }
    edit.active = !edit.invalid;
    return () => { edit.active = false; };
  }, [identity, edit, setLoading]);
  // A question the save asked (channels, past date, Save remaining only)
  // closes while the editor is still inert, so focus can't go back to the
  // button that opened it. Give it back once the editor unlocks, unless the
  // owner has put focus somewhere else.
  useLayoutEffect(() => {
    const opener = trigger.current;
    if (saving || !opener) return;
    trigger.current = null;
    const doc = opener.ownerDocument;
    const active = doc.activeElement;
    if (opener.isConnected && (!active || active === doc.body || (active !== opener && active.contains(opener)))) {
      opener.focus({ preventScroll: true });
    }
  }, [saving]);
  // QA R17-001: Escape reaches the editor's modal from the whole page, so the
  // inert editor did not stop it closing over a write in flight. While saving,
  // Escape waits as Close and Back do. A question this save opened on top
  // still closes with Escape.
  useEffect(() => {
    if (!saving) return;
    const hold = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const from = event.target instanceof Element ? event.target : null;
      const dialog = from?.closest('[aria-modal="true"]');
      if (dialog && !from?.closest('[inert]') && !dialog.querySelector('[inert]')) return;
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', hold, true);
    return () => window.removeEventListener('keydown', hold, true);
  }, [saving]);

  // Channels named as the channel picker labels them, so two channels called
  // the same are told apart (QA R10-003), here also across platforms.
  const names = (ids: Iterable<string>) => Array.from(ids, id => {
    const channel = integrations.find(item => item.id === id);
    return channel ? nameApart(integrations.map(item => ({ ...item, name: label(item) })), { ...channel, name: label(channel) }) : 'Unknown channel';
  }).join(', ');
  const describe = (id: string, type: Action) => names([id]) + ' (' + actions[type] + ')';
  const warn = (message: string, described: readonly string[] = []) => {
    if (!edit.active) return;
    const saved = [...edit.saved].filter(([id]) => !described.includes(id))
      .map(([id, item]) => item ? describe(id, item.type) : names([id]) + ' (earlier save)');
    setNotice([
      saved.length ? 'Confirmed saves — ' + saved.join(', ') + '.' : '',
      edit.uncertain.size ? 'Unconfirmed — ' + names(edit.uncertain) + '. ' + uncertain : '',
      edit.changed.size ? 'Original version changed or unavailable — ' + names(edit.changed) + '. ' + review : '',
      message,
    ].filter(Boolean).join(' '));
    toast.show(message || uncertain, 'warning');
  };

  // Lock synchronously, including the channel checklist and validation.
  async function run(work: () => Promise<void>, checking = false) {
    if (!edit.active || edit.busy || edit.finished) return;
    if (edit.uncertain.size && !checking) {
      toast.show(uncertain, 'warning');
      return;
    }
    edit.busy = true;
    const active = typeof document === 'undefined' ? null : document.activeElement;
    trigger.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setSaving(true);
    try {
      await work();
    } catch {
      edit.finished = false;
      warn('Could not finish. Your edits are still here. Check Calendar before trying again.');
    } finally {
      edit.busy = false;
      // A finished save closes the editor. Otherwise unlock, even for a
      // changed account or post, so the owner can copy the text.
      if (!edit.finished) setSaving(false);
      if (edit.active && !edit.finished) setLoading(false);
    }
  }

  // The half-written copy goes while any of it may have been saved.
  const mark = () => {
    if (edit.active) setSent(!!(edit.saved.size || edit.uncertain.size || edit.changed.size || edit.open));
  };
  const pending = (id: string) => !edit.saved.has(id) && !edit.changed.has(id);
  // Once nothing is in doubt: what is saved, and what is left to save.
  const settle = (choices: Map<string, Action>) => {
    const remaining = [...choices.keys()].filter(pending);
    if (!remaining.length) warn('No channels left to save here.');
    else if (edit.changed.size || [...edit.saved.values()].includes(null)) {
      warn('Still to save — ' + names(remaining) + '. Choose an action again, then confirm “Save remaining only”.');
    } else warn('Review your edits, then choose how to save again.');
  };
  async function check() {
    const last = previous.current;
    if (!last || !edit.uncertain.size) return;
    setLoading(true);
    // A late answer can settle the doubt while this check waits. Its notice
    // stands, and this check stops.
    const settled = edit.settled;
    const current = () => edit.active && edit.settled === settled;
    if (!loaded.length) {
      // New posts have no server ID to read after a lost response.
      if (!await decision.open({
        title: 'Have you checked Calendar?',
        description: 'Check ' + names(edit.uncertain) + ' in a separate tab. Only retry if none of these posts appeared. Otherwise copy your edits and reopen the saved posts.',
        approveLabel: 'I checked and none were saved', cancelLabel: 'Keep editing',
      }) || !current()) return;
      edit.uncertain.clear();
      mark();
    } else {
      for (const id of edit.uncertain) {
        const original = loaded.find(p => p.integration === id);
        if (!original?.group) continue;
        const response = await fetch('/posts/group/' + encodeURIComponent(original.group), { cache: 'no-store' });
        if (!current()) return;
        if (!response.ok && response.status !== 404) continue;
        const group = response.ok ? await response.json() : null;
        if (!current()) return;
        if (!group || !sameVersion(original, group)) edit.changed.add(id);
        edit.uncertain.delete(id);
      }
    }
    if (edit.uncertain.size) warn('Could not verify every channel. Check again before retrying.');
    else settle(last.choices);
  }

  async function save(data: Save, action: (id: string) => Action) {
    const writes = { sent: false };
    try {
      return await write(data, action, writes);
    } finally {
      // Closed (or the account changed) with a write in flight: the editor
      // can't say what happened, so Calendar reloads once it settles and
      // shows what was saved before anything else is moved (QA R17-001).
      // Its cards stay held until that reload lands (QA R14-003).
      if (writes.sent && !edit.active && !temporary) {
        holdOpened();
        mutate();
      }
    }
  }

  // Upstream's fetch waits for the dashboard's afterRequest, which can hold
  // a question open, and never settles once that has sent the owner on: to
  // billing after a 402, or after the 406 question about ending the trial.
  // The editor then stayed locked (CodeRabbit, PR 224).
  // - The save takes the server's answer as it arrives (calendar.answer.ts),
  //   so no question about it, open, answered or closed, holds the editor.
  // - A request with no answer at all is given up on after a while, as Delete
  //   does. It counts as unconfirmed: nothing is sent again until the owner
  //   checks, and a retry carries the same save ID and opened version, so the
  //   server refuses a second copy or one over a newer save.
  function answered(send: (request: Parameters<typeof sendChannels>[0]) => Promise<Sent>, late: (result: Sent) => void) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let gaveUp = false;
    edit.waiting = true;
    edit.open++;
    mark();
    const answer = send((url, options) => new Promise<Response>((resolve, reject) => {
      watchAnswer(options, resolve);
      fetch(url, options).then(resolve, reject);
    }));
    answer.then(result => {
      // one whose answer was lost counts for good, also after "none were
      // saved": offered back, it would go out under a new save ID
      if (result.status !== 'uncertain') edit.open--;
      if (gaveUp) late(result);
    }, () => undefined);
    return Promise.race([answer, new Promise<Sent>(resolve => {
      timer = setTimeout(() => {
        gaveUp = true;
        resolve({ status: 'uncertain', message: '' });
      }, unanswered);
    })]).finally(() => { edit.waiting = false; clearTimeout(timer); });
  }

  // An answer that came after the editor stopped waiting for it. A refusal
  // came before any write, so its channels are no longer in doubt and nothing
  // reloads: signed out, a reload would only ask the owner again. Any other
  // answer may have saved something, so Calendar reloads to show it.
  function late(result: Sent, batch: Batch, remaining: Batch, sent: number) {
    if (result.status !== 'refused') {
      if (edit.active && result.status !== 'uncertain') {
        arrived(result.status === 'saved'
          ? batch.map(({ id, type, fingerprint }) => [id, { type, fingerprint }])
          : result.ids.map(id => [id, null]));
      }
      if (!temporary) {
        holdOpened();
        mutate();
      }
      return;
    }
    mark();
    if (!edit.active || edit.sent !== sent || !batch.every(({ id }) => edit.uncertain.has(id))) return;
    for (const { id } of batch) edit.uncertain.delete(id);
    edit.settled++;
    conclude(result, batch, remaining);
  }

  // A late answer that the save went through. It is kept whatever came since,
  // so no check or refusal takes these channels for unsaved again. A retry
  // still waiting for its own answer says the rest, and one that has already
  // said they were saved keeps its notice.
  function arrived(saved: [string, { type: Action; fingerprint: string } | null][]) {
    if (saved.every(([id]) => edit.saved.has(id))) return;
    for (const [id, item] of saved) {
      if (!edit.saved.has(id)) edit.saved.set(id, item);
      edit.changed.delete(id);
      edit.uncertain.delete(id);
    }
    edit.settled++;
    mark();
    if (edit.waiting || edit.finished || !previous.current) return;
    if (edit.uncertain.size) warn('');
    else settle(previous.current.choices);
  }

  // What an answer that saved nothing certain means for the editor.
  function conclude(result: Exclude<Sent, { status: 'saved' }>, batch: Batch, remaining: Batch) {
    const staleResult = 'stale' in result && result.stale;
    // Stale for the whole editor only when nothing has been saved from it.
    if (staleResult && result.status === 'refused') {
      if (edit.saved.size) for (const { id } of batch) edit.changed.add(id);
      else edit.stale = true;
    }
    const earlier = result.status === 'earlier' ? result.ids : [];
    for (const id of earlier) edit.saved.set(id, null);
    // The conflict may follow a partial write. Absence from its receipt
    // is not a refusal, and a competing write could still be in flight.
    if (result.status !== 'refused') {
      for (const { id } of batch) if (pending(id)) edit.uncertain.add(id);
    }
    mark();
    const left = remaining.filter(c => pending(c.id) && !edit.uncertain.has(c.id));
    // Signed out, a refresh would only fail again and ask the owner again.
    const away = result.status === 'refused' && result.signedOut;
    const message = result.status === 'earlier'
      ? 'An earlier save went through for ' + names(earlier) + '. Copy any edits and reopen in Calendar to check the wording and status.'
      : away ? signedOut : !staleResult ? result.message
        : edit.stale ? stale : result.status === 'refused' ? staleSome : staleUnsure;
    warn([message, left.length ? 'Still to save — ' + names(left.map(c => c.id)) + '.' : '']
      .filter(Boolean).join(' '), earlier);
    if ((edit.saved.size || edit.uncertain.size || edit.stale) && !away) refresh();
  }

  async function write(data: Save, action: (id: string) => Action, writes: { sent: boolean }) {
    if (!edit.active || edit.uncertain.size) return false;
    // Every later save from this copy would be refused the same way.
    if (edit.stale) {
      warn(stale);
      return false;
    }
    const channels = channelSaves(data, loaded, action);
    const ids = new Set(channels.map(c => c.id));
    if (!ids.size || ids.size !== channels.length ||
        (temporary && (ids.size !== 1 || !ids.has(opened.integration))) ||
        [...edit.saved.keys(), ...edit.changed].some(id => !ids.has(id)) ||
        (loaded.length && previous.current && [...previous.current.choices.keys()].some(id => !ids.has(id))) ||
        (loaded.length && channels.some(c =>
          !loaded.some(p => p.integration === c.id && p.group === c.post.group)
        ))) {
      warn('The channels have changed. ' + review);
      return false;
    }
    const held = channels.filter(c => !pending(c.id) &&
      edit.saved.get(c.id)?.fingerprint !== c.fingerprint).map(c => c.id);
    const remaining = channels.filter(c => pending(c.id));
    if (held.length) {
      const message = 'Changes to ' + names(held) + ' won’t be saved here. ' + review;
      warn(message);
      if (!remaining.length || !await decision.open({
        title: 'Save the remaining channels only?',
        description: message + ' Continue with ' + remaining.map(c => describe(c.id, c.type)).join(', ') + ' only?',
        approveLabel: 'Save remaining only', cancelLabel: 'Keep editing',
      })) return false;
    }

    // Typing and date/settings controls can still change while awaiting the
    // server. Do not send another stale batch or close over a newer edit.
    const unchanged = async () => {
      if (!edit.active) return false;
      const values = await readValues();
      return edit.active && launchControls(useLaunchStore.getState()) === controls &&
        sameEdits(snapshot.current, values);
    };
    previous.current = { type: data.type, choices: new Map(channels.map(c => [c.id, c.type])) };
    const interrupted = 'Your edits changed during the save. Review them before continuing.';
    for (const batch of saveBatches(remaining)) {
      if (!await unchanged()) {
        warn(interrupted);
        if (edit.saved.size) refresh();
        return false;
      }
      writes.sent = true;
      const sent = ++edit.sent;
      const result = await answered(request => sendChannels(request, data, batch, loaded, edit.saveIds),
        answer => late(answer, batch, remaining, sent));
      if (!edit.active) return false;
      if (result.status !== 'saved') {
        conclude(result, batch, remaining);
        return false;
      }
      for (const { id, type, fingerprint } of batch) edit.saved.set(id, { type, fingerprint });
    }
    if (held.length || !await unchanged()) {
      const changed = held.filter(id => edit.saved.has(id));
      warn(changed.length ? 'Unsaved changes remain for ' + names(changed) + '. ' + review :
        held.length ? 'Check Calendar for ' + names(held) + ' before making further changes.' : interrupted);
      refresh();
      return false;
    }
    edit.finished = true;
    // The editor reloads the calendar as it closes.
    holdOpened();
    return true;
  }

  return {
    run, pending, save, saving,
    retryNote: edit.saved.size || edit.changed.size
      ? 'Only outstanding channels will be saved. Check the choices below. Unticked channels keep their status.'
      : '',
    restoreChoices(type: Action, rows: { id: string; checked: boolean; locked: boolean }[]) {
      const last = previous.current;
      if (last?.type !== type) return;
      for (const row of rows) {
        // Never turn a new warning about immediate publication into an opt-in.
        if (!row.locked && last.choices.get(row.id) !== type) row.checked = false;
      }
    },
    capture: (values: unknown) => { snapshot.current = JSON.stringify(values); },
    notice: identity !== edit.identity || edit.invalid ? (
      <div role="alert" className="px-4 py-2">The account or post has changed. {review}</div>
    ) : notice && (
      <div role="alert" className="max-h-[25vh] overflow-y-auto px-4 py-2 text-sm bg-newBgColorInner text-textColor border-b border-newBorder break-words">
        <PlanMessage text={notice} newTab />{' '}
        {edit.stale && !edit.uncertain.size && <div className="mt-1">
          <a className="underline" href="/launches" target="_blank" rel="noopener noreferrer">{t('ours_calendar_stale_open', 'Open the latest Calendar in a new tab')}</a>
        </div>}
        {!!edit.uncertain.size && <div className="flex flex-wrap items-center gap-x-4 mt-1">
          <a className="underline" href="/launches" target="_blank" rel="noopener noreferrer">Open Calendar in a new tab</a>{' '}
          <button type="button" className="rounded-lg bg-btnPrimary px-3 py-2 text-white font-semibold" onClick={() => run(check, true)}>Check before retrying</button>
        </div>}
      </div>
    ),
  };
}
