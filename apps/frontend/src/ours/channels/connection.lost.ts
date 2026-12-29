'use client';
// OURS (2026-12-28): a phone that lost its signal while a channel was being
// connected. Upstream's page waited for ever when the sign-in's answer never
// came. When the Page's save lost its answer the button came back without a
// word, and pressing it again said "Invalid request", though the first press
// had connected the Page. Now it says what happened, and a second press that
// is refused looks whether the first one worked.
import { useRef, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

type Channel = { identifier: string; internalId: string; inBetweenSteps?: boolean; refreshNeeded?: boolean };

export const useConnectionLost = (logged: boolean, provider: string) => {
  const t = useT();
  const fetch = useFetch();
  const unanswered = useRef(false);
  const looked = useRef(false);
  // shown on the page itself, which has no place for the app's messages
  const [note, setNote] = useState('');

  return {
    note,
    signInLost: t(
      'ours_connect_lost',
      'The connection dropped, so we’re not sure the sign-in finished. If the channel isn’t in your calendar, try again.'
    ),
    saveLost: () => {
      unanswered.current = true;
      setNote(
        t(
          'ours_connect_save_lost',
          'The connection dropped, so we’re not sure that was saved. Check your signal, then press Save again.'
        )
      );
    },
    // Only after an answer was lost: the Pages just chosen are channels of this
    // business already. Matched by the account on its platform, as a Page that
    // was a channel before keeps that channel.
    savedBefore: async (data: any) => {
      looked.current = false;
      if (!unanswered.current || !logged) return false;
      const list = await fetch('/integrations/list')
        .then((response) => response.json())
        .catch((): undefined => undefined);
      looked.current = Array.isArray(list?.integrations);
      if (!looked.current) return false;
      const connected = list.integrations
        .filter((channel: Channel) => channel.identifier === provider && !channel.inBetweenSteps && !channel.refreshNeeded)
        .map((channel: Channel) => channel.internalId);
      return (data?.pages || [data]).every((page: object) =>
        Object.values(page || {}).some((id) => connected.includes(String(id)))
      );
    },
    // a refusal that may only mean the save before it got through, when there
    // was no way to look: signed out, or the list didn't load either
    refused: (message: string) =>
      unanswered.current && !looked.current
        ? t('ours_connect_maybe_saved', 'This may already be connected, as the connection dropped the first time. Look in the calendar before you try again.')
        : message,
  };
};
