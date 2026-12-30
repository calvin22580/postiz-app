'use client';
// OURS (2026-12-27): upstream's chat assistant (CopilotKit) is about 700 KB of
// code, and without OPENAI_API_KEY nothing in the app can use it (ai.helper.tsx).
// So it is fetched only when the server has a key. These have the same names and
// props as upstream's, and upstream's files import them from here.
//
// With a key, the provider draws the screen once the real code has arrived, so
// every hook below it calls the real one from its first draw. Without a key, or
// outside the provider, the hooks do nothing.
import { ComponentProps, FC, ReactNode } from 'react';
import clsx from 'clsx';
import dynamic from 'next/dynamic';
import { useAiHelper } from '@gitroom/frontend/ours/ai/ai.helper';
import { part } from '@gitroom/frontend/ours/speed/load.later';
import { tryAgain } from '@gitroom/frontend/ours/speed/try.again';
import type * as Core from '@copilotkit/react-core';
import type { CopilotTextarea as Textarea } from '@copilotkit/react-textarea';
import type { CopilotPopup as Popup } from '@copilotkit/react-ui';

type Hooks = Pick<typeof Core, 'useCopilotAction' | 'useCopilotReadable'>;

const nothing = (): void => undefined;
let hooks: Hooks = { useCopilotAction: nothing, useCopilotReadable: nothing } as unknown as Hooks;

// For the public preview of a post, which has nothing the assistant could help with.
export const NoCopilotKit: FC<ComponentProps<typeof Core.CopilotKit>> = ({ children }) => <>{children}</>;

const RealKit = dynamic<ComponentProps<typeof Core.CopilotKit>>(
  () =>
    tryAgain(() => import('@copilotkit/react-core')).then(
      (core) => {
        hooks = core;
        return core.CopilotKit;
      },
      () => NoCopilotKit // the app without the assistant
    ),
  { ssr: false }
);

export const CopilotKit: FC<ComponentProps<typeof Core.CopilotKit> & { children: ReactNode }> = (props) =>
  useAiHelper() ? <RealKit {...props} /> : <>{props.children}</>;

export const CopilotPopup = dynamic<ComponentProps<typeof Popup>>(
  () => part(() => import('@copilotkit/react-ui'), 'CopilotPopup', () => null),
  { ssr: false }
);

const RealTextarea = dynamic<ComponentProps<typeof Textarea>>(
  () => part(() => import('@copilotkit/react-textarea'), 'CopilotTextarea'),
  { ssr: false }
);

// Upstream's box only adds suggestions while typing, so without a key it is an
// ordinary one. It grows with its text, as upstream's does.
export const CopilotTextarea: FC<ComponentProps<typeof Textarea>> = (props) => {
  const helper = useAiHelper();
  if (helper) return <RealTextarea {...props} />;
  const { value, onChange, placeholder, className, 'aria-label': label } = props;
  return (
    <textarea
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      aria-label={label}
      className={clsx('block w-full text-[16px] [field-sizing:content]', className)}
    />
  );
};

export const useCopilotAction = ((...args: Parameters<Hooks['useCopilotAction']>) =>
  hooks.useCopilotAction(...args)) as Hooks['useCopilotAction'];

export const useCopilotReadable = ((...args: Parameters<Hooks['useCopilotReadable']>) =>
  hooks.useCopilotReadable(...args)) as Hooks['useCopilotReadable'];
