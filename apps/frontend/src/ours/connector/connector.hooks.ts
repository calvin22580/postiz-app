'use client';
// OURS: data for the "Use Kanosena in Claude and ChatGPT" screen (the assistant
// connector, libraries/nestjs-libraries/src/ours/connector).
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

export interface WaitingPost {
  id: string;
  group: string;
  handle: string;
  // OURS (2026-12-15): opaque calendar marker for this version and signed-in session.
  calendarMark?: string;
  updatedAt: string;
  text: string;
  image: string | null;
  publishDate: string;
  createdAt: string;
  channel: {
    id: string;
    name: string;
    picture: string | null;
    identifier: string;
    disabled: boolean;
  };
}

export interface AssistantConnection {
  id: string;
  name: string;
  connectedAt: string;
  // OURS (2026-12-15): older responses and unverified apps have no receipt.
  choice?: 'read' | 'draft' | 'import' | 'remove' | 'both' | null;
  destinationLookups?: boolean;
  // OURS (2026-12-23): approved to schedule the drafts it saves.
  schedule?: boolean;
}

export type ConnectorOverview =
  | { on: false }
  | {
      on: true;
      userId: string;
      workspace: { id: string; name: string };
      url: string;
      installLink: string;
      profileShared: boolean;
      // OURS (2026-12-23): this business may let an assistant schedule.
      scheduling?: boolean;
      connections: AssistantConnection[];
      waiting: WaitingPost[];
      waitingTotal: number;
    };

export interface ConnectorStatus {
  on: boolean;
  profileShared: boolean;
  draftSave?: boolean;
  draftDelete?: boolean;
  mediaImport?: boolean;
  // OURS (2026-12-23): offered only to the businesses named for it.
  scheduling?: { leastNoticeMinutes: number; postsADay: number };
  // Enabled destination reads are part of optional draft access only.
  lookups?: { discord: boolean; pinterest: boolean };
  // our OAuth issuer, added to every answer the consent screen sends back
  issuer?: string;
  workspace?: { id: string; name: string };
  consent?: { account: string; check: string; revision: string };
}

// OURS (2026-12-15): never refresh the displayed login in place. A final
// uncached read can confirm it without replacing what the owner reviewed.
export const useConnectorStatus = (consent?: string) => {
  const fetch = useFetch();
  const load = useCallback(async (): Promise<ConnectorStatus> => {
    const res = await fetch('/ours/connector/status' + (consent ? '?' + consent : ''), { cache: 'no-store' });
    if (!res.ok) throw new Error('load failed');
    return res.json();
  }, [fetch, consent]);
  const { data, error } = useSWR(
    consent ? ['ours-connector-consent-login', consent] : 'ours-connector-status', load,
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
  return { data, error, recheck: load };
};

// OURS (2026-12-14): the layout can outlive a change of session in
// another tab. Never display a response under the wrong account or business.
type ReviewResult = { data: ConnectorOverview; error?: never } | { error: 'workspace' | 'load'; data?: never };

export const useConnector = (userId: string, orgId: string, beforeRefresh: () => void) => {
  const fetch = useFetch();
  // Keep failures in the same result as successful reads. SWR then drops
  // late failures too, and a failed refresh replaces the previous preview.
  const load = async (): Promise<ReviewResult> => {
    try {
      const res = await fetch('/ours/connector');
      if (!res.ok) return { error: 'load' };
      const data = await res.json();
      if (data?.on === false) return { data: { on: false } };
      if (data?.userId !== userId || data?.workspace?.id !== orgId ||
          typeof data.workspace.name !== 'string' || !data.workspace.name.trim()) {
        return { error: 'workspace' };
      }
      if (data.on !== true || !Array.isArray(data.waiting) || !Array.isArray(data.connections) ||
          !Number.isSafeInteger(data.waitingTotal) || data.waitingTotal < data.waiting.length ||
          data.waiting.some((p: WaitingPost) => !p?.id || !p.group || !p.updatedAt || !p.channel?.id ||
            !Number.isFinite(Date.parse(p.publishDate))) ||
          data.connections.some((app: AssistantConnection) =>
            typeof app?.id !== 'string' || !app.id || typeof app.name !== 'string' || !app.name)) {
        return { error: 'load' };
      }
      return { data };
    } catch {
      return { error: 'load' };
    }
  };
  const { data: result, mutate, isValidating } = useSWR(
    ['ours-connector', userId, orgId], load,
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );

  // Ignore pending confirmations and navigation after a new read or
  // unmount. A calendar click must finish its own fresh, successful read.
  const generation = useRef(0);
  // OURS (2026-12-15): a deletion can finish after its SWR provider is gone.
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
    };
  }, []);
  const begin = () => {
    const version = generation.current;
    return () => version === generation.current;
  };
  const refresh = useCallback(async () => {
    if (!mounted.current) return;
    beforeRefresh();
    const version = ++generation.current;
    const latest = await mutate();
    return version === generation.current ? latest?.data : undefined;
  }, [mutate, beforeRefresh]);
  useEffect(() => {
    const visible = () => {
      if (document.hidden) generation.current++;
      else void refresh();
    };
    const leaving = () => { generation.current++; };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) void refresh(); };
    window.addEventListener('focus', visible);
    window.addEventListener('online', visible);
    window.addEventListener('pagehide', leaving);
    window.addEventListener('pageshow', restored);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('focus', visible);
      window.removeEventListener('online', visible);
      window.removeEventListener('pagehide', leaving);
      window.removeEventListener('pageshow', restored);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refresh]);

  return { data: result?.data, error: result?.error, isValidating, refresh, begin };
};
