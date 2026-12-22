// OURS (2026-12-22): QA R12-002. Each email switch in upstream's Global
// Settings saves only its own field, then shows every choice as saved,
// including one made in another tab. A save that fails says so and puts the
// switch back as last saved. The saved choices are shown only from a reload
// asked for after the newest change and while nothing is saving, so an older
// or slower reload never flips a newer switch back. A reload that fails, or
// answers with an error instead of the choices, leaves the switches as they
// are. One switch's saves reach the server in the order they were made.
import { useCallback, useRef } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

type Show<T> = (choices: T | ((shown: T) => T)) => void;
// SWR's mutate: keeps the reloaded choices without loading them again
type Keep<T> = (choices: T, options: { revalidate: boolean }) => unknown;

// the choices as the server keeps them, not an error it answered with
const savedChoices = <T>(body: unknown, key: string) =>
  !!body && typeof body === 'object' && typeof (body as Record<string, unknown>)[key] === 'boolean' &&
  Object.values(body).every((value) => typeof value === 'boolean')
    ? (body as T)
    : undefined;

export const useEmailChoiceSave = <T extends object>(keep: Keep<T>, show: Show<T>) => {
  const fetch = useFetch();
  const toaster = useToaster();
  const t = useT();
  const saving = useRef(0);
  const turn = useRef(0); // one more for every change
  const latest = useRef<Record<string, number>>({}); // each switch's newest change
  const order = useRef<Record<string, Promise<unknown>>>({});
  const saved = useRef<Record<string, boolean>>({});

  return useCallback(async (key: string, value: boolean) => {
    const mine = ++turn.current;
    latest.current[key] = mine;
    // the switch showed the saved choice before its first change here
    if (!(key in saved.current)) saved.current[key] = !value;
    saving.current++;
    const save = (order.current[key] || Promise.resolve()).then(async () => {
      try {
        const response = await fetch('/user/email-notifications', {
          method: 'POST',
          body: JSON.stringify({ [key]: value }),
        });
        return response.ok;
      } catch {
        return false;
      }
    });
    order.current[key] = save;
    const ok = await save;
    saving.current--;
    if (ok) {
      saved.current[key] = value;
      toaster.show(t('settings_updated', 'Settings updated'), 'success');
    } else {
      toaster.show(t('ours_email_choice_not_saved', 'That change wasn’t saved. Please try again.'), 'warning');
      // unless a newer change to this switch is on its way
      if (latest.current[key] === mine) show((shown) => ({ ...shown, [key]: saved.current[key] }));
    }
    if (saving.current) return;

    const asked = turn.current;
    const choices = await fetch('/user/email-notifications')
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body) => savedChoices<T>(body, key))
      .catch(() => undefined);
    if (!choices || asked !== turn.current || saving.current) return;
    Object.assign(saved.current, choices);
    keep(choices, { revalidate: false });
    // set here as well: SWR keeps its old data when the reload is unchanged
    show(choices);
  }, []);
};
