'use client';
// OURS: data for the "Use Kanosena in Claude and ChatGPT" screen (the assistant
// connector, libraries/nestjs-libraries/src/ours/connector).
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

export interface WaitingPost {
  id: string;
  group: string;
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
}

export type ConnectorOverview =
  | { on: false }
  | {
      on: true;
      url: string;
      installLink: string;
      profileShared: boolean;
      connections: AssistantConnection[];
      waiting: WaitingPost[];
      waitingTotal: number;
    };

export interface ConnectorStatus {
  on: boolean;
  profileShared: boolean;
  // Enabled destination reads are part of optional draft access only.
  lookups?: { discord: boolean; pinterest: boolean };
  // our OAuth issuer, added to every answer the consent screen sends back
  issuer?: string;
  workspace?: { id: string; name: string };
}

// Settings and the signed-in workspace for consent, with no additional database reads.
export const useConnectorStatus = () => {
  const fetch = useFetch();
  return useSWR<ConnectorStatus>(
    'ours-connector-status',
    async () => {
      const res = await fetch('/ours/connector/status');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    // Keep the displayed organisation steady until a deliberate reload.
    // The authorisation route rejects a different active organisation.
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
};

export const useConnector = () => {
  const fetch = useFetch();
  return useSWR<ConnectorOverview>(
    'ours-connector',
    async () => {
      const res = await fetch('/ours/connector');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    { revalidateOnFocus: true }
  );
};
