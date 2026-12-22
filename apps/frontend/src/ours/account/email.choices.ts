// OURS (2026-12-22): QA R12-002. Each email switch in upstream's Global
// Settings saves only its own field, then shows every choice as saved,
// including one made in another tab. A save that fails says so and puts the
// switch back as saved. While a newer switch is still saving, an earlier one
// leaves the shown choices alone, so the newer one isn't flipped back.
import { useCallback, useRef } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

export const useEmailChoiceSave = <T>(reload: () => Promise<T | undefined>, show: (choices: T) => void) => {
  const fetch = useFetch();
  const toaster = useToaster();
  const t = useT();
  const saving = useRef(0);

  return useCallback(async (key: string, value: boolean) => {
    saving.current++;
    let saved = false;
    try {
      const response = await fetch('/user/email-notifications', {
        method: 'POST',
        body: JSON.stringify({ [key]: value }),
      });
      saved = response.ok;
    } catch {
      saved = false;
    } finally {
      saving.current--;
    }
    if (saved) toaster.show(t('settings_updated', 'Settings updated'), 'success');
    else toaster.show(t('ours_email_choice_not_saved', 'That change wasn’t saved. Please try again.'), 'warning');
    if (saving.current) return;
    // set here as well: SWR keeps its old data when the reload is unchanged
    const choices = await reload();
    if (choices && !saving.current) show(choices);
  }, []);
};
