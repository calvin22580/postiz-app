'use client';
// OURS (2026-12-27): Cloudflare Turnstile, so a script can't use up the free
// posts. It usually passes by itself. The server checks its answer; each one
// works once. https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
import { FC, ReactNode, useEffect, useRef, useState } from 'react';
import Script from 'next/script';

interface Turnstile {
  render: (element: HTMLElement, options: Record<string, unknown>) => string | undefined;
  remove: (id: string) => void;
}

export const RobotCheck: FC<{
  siteKey: string;
  onAnswer: (answer: string | undefined) => void;
  // under its problem: the form can't be sent without its answer
  onward?: ReactNode;
}> = ({ siteKey, onAnswer, onward }) => {
  const box = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const turnstile = (window as unknown as { turnstile?: Turnstile }).turnstile;
    if (!loaded || !turnstile || !box.current) return;
    const id = turnstile.render(box.current, {
      sitekey: siteKey,
      action: 'three-posts',
      theme: 'dark',
      size: 'flexible',
      callback: (answer: string) => {
        setFailed(false);
        onAnswer(answer);
      },
      'expired-callback': () => onAnswer(undefined),
      'unsupported-callback': () => setFailed(true),
      'error-callback': () => {
        onAnswer(undefined);
        setFailed(true);
        // handled here, so it doesn't log its own error
        return true;
      },
    });
    return () => {
      if (id) turnstile.remove(id);
    };
  }, [loaded, siteKey, onAnswer]);

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
      <div ref={box} data-testid="three-posts-check" />
      {failed && (
        <p role="alert" className="text-[14px] text-amber-100">
          The check that you’re a person didn’t work in this browser. Turn off any ad blocker for this page and reload it, or try another browser.
        </p>
      )}
      {failed && onward}
    </>
  );
};
