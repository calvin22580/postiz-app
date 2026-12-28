'use client';
// OURS (2026-12-28): the last step of connecting Telegram. Upstream's screen
// waits for the code; this one shows the chat it was found in, and the owner
// connects it. The list keeps itself up to date, so another chat where the
// code is posted appears here too.
import { FC, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { Web3ProviderInterface } from '@gitroom/frontend/components/launches/web3/web3.provider.interface';
import { TelegramProvider as TelegramSteps } from '@gitroom/frontend/components/launches/web3/providers/telegram.provider';

type TelegramChat = {
  id: number;
  name: string;
  channel: boolean;
  username?: string;
  picture: string;
};

// the most that the server lists (ours/telegram/telegram.provider.ts)
const MOST_CHATS = 5;

const useTelegramChats = (word: string, on: boolean) => {
  const fetch = useFetch();
  return useSWR<{ chats?: TelegramChat[] }>(
    on ? `/integrations/telegram/updates?word=${word}` : null,
    async (path: string) => (await fetch(path)).json(),
    { refreshInterval: 3000 }
  );
};

const about = ({ channel, username }: TelegramChat) =>
  username ? `${channel ? 'Channel' : 'Group'} @${username}` : channel ? 'Private channel' : 'Private group';

export const TelegramProvider: FC<Web3ProviderInterface> = ({ onComplete, nonce }) => {
  const [word, state] = nonce.split('||');
  const [found, setFound] = useState(false);
  const [chosen, setChosen] = useState<number>();
  const { data } = useTelegramChats(word, found && !chosen);
  // Telegram can fail to answer for a moment
  const [shown, setShown] = useState<TelegramChat[]>([]);
  if (data?.chats?.length && data.chats !== shown) setShown(data.chats);

  if (!found) return <TelegramSteps nonce={nonce} onComplete={() => setFound(true)} />;

  return (
    <div className="flex flex-col gap-[16px] pt-[16px] text-[14px] leading-[1.6]" data-testid="telegram-chats">
      <h2 className="text-[18px] font-[600]" role="status">
        {!shown.length ? 'Looking up your chat…' : shown.length === 1 ? 'Connect this one?' : 'Which one is yours?'}
      </h2>
      {shown.map((chat) => (
        <div key={chat.id} className="flex flex-wrap items-center gap-[12px] rounded-[8px] border border-newTableBorder p-[12px]">
          {chat.picture ? (
            <img src={chat.picture} alt="" className="h-[48px] w-[48px] shrink-0 rounded-full object-cover" />
          ) : (
            <div aria-hidden className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full bg-btnSimple text-[18px] font-[600]">
              {[...chat.name][0]?.toUpperCase()}
            </div>
          )}
          <div className="min-w-[150px] flex-1">
            <div className="break-words font-[600]">{chat.name}</div>
            <div className="break-words opacity-70">{about(chat)}</div>
          </div>
          <Button
            className="ml-auto shrink-0 rounded-[4px]"
            aria-label={`Connect ${chat.name}`}
            loading={chosen === chat.id}
            disabled={!!chosen}
            onClick={() => {
              setChosen(chat.id);
              onComplete(String(chat.id), state);
            }}
          >
            Connect
          </Button>
        </div>
      ))}
      <p className="opacity-70">
        Your posts will go to the one you connect. Not yours?{' '}
        {shown.length < MOST_CHATS ? (
          <>Post <strong>/connect {word}</strong> in your own channel or group, and it appears here.</>
        ) : (
          'Close this and start again for a new code.'
        )}
      </p>
    </div>
  );
};
