'use client';
// OURS (2026-12-28): a phone that lost its signal while a channel was being
// connected. Upstream's page waited for ever when the sign-in's answer never
// came. When the Page's save lost its answer the button came back without a
// word, and pressing it again said "Invalid request", though the first press
// had connected the Page. Now it says what happened, and a second press that
// is refused looks whether the first one worked.
import { useRef } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

export const useConnectionLost = (logged: boolean) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const unanswered = useRef(false);

  return {
    lostMessage: t(
      'ours_connect_lost',
      'The connection dropped before the sign-in finished. Check your signal, then try again.'
    ),
    saveLost: () => {
      unanswered.current = true;
      toaster.show(
        t(
          'ours_connect_save_lost',
          'We lost the connection, so we’re not sure that was saved. Check your signal, then press Save again.'
        ),
        'warning'
      );
    },
    // only after an answer was lost, and only when the channel is there and
    // has its Page: any other refusal is shown as it is
    savedBefore: async (id: string) => {
      if (!unanswered.current || !logged) return false;
      const list = await fetch('/integrations/list')
        .then((response) => response.json())
        .catch((): undefined => undefined);
      const channel = list?.integrations?.find((p: { id: string }) => p.id === id);
      return !!channel && !channel.inBetweenSteps;
    },
  };
};
