'use client';
// OURS (2026-12-15): a decision lives only as long as the reviewed row.
import { ReactNode, useId, useLayoutEffect, useRef } from 'react';

type Props = {
  title: string;
  action: string;
  children: ReactNode;
  onDecision: (confirmed: boolean) => void;
};

export function ConnectorConfirmation({ title, action, children, onDecision }: Props) {
  const label = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    heading.current?.focus();
    return () => { if (node.open) node.close(); };
  }, []);

  const decide = (confirmed: boolean) => {
    const node = dialog.current;
    if (!node?.open) return;
    node.close();
    onDecision(confirmed);
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={label}
      className="m-auto w-[460px] max-w-[calc(100%-32px)] max-h-[85dvh] overflow-auto overscroll-contain rounded-[14px] border border-newBorder bg-newBgColorInner p-[20px] text-newTextColor shadow-xl backdrop:bg-black/60 [overflow-wrap:anywhere]"
      onCancel={event => {
        event.preventDefault();
        decide(false);
      }}
      onKeyDown={event => {
        // Keep both directions inside the two actions, including in Safari.
        if (event.key !== 'Tab') return;
        event.preventDefault();
        const toConfirm = event.target === cancel.current ||
          (event.target !== confirm.current && event.shiftKey);
        (toConfirm ? confirm : cancel).current?.focus();
      }}
    >
      <h2 ref={heading} id={label} tabIndex={-1} className="text-[20px] font-[600]">
        {title}
      </h2>
      <div className="mt-[12px] flex flex-col gap-[12px] text-[15px] leading-[1.5]">
        {children}
      </div>
      <div className="mt-[20px] flex flex-wrap justify-end gap-[12px] text-[14px] font-[600]">
        <button ref={cancel} type="button" onClick={() => decide(false)}
          className="min-h-[44px] rounded-[8px] border border-newTextColor/40 px-[16px] hover:bg-newBgLineColor">
          Cancel
        </button>
        <button ref={confirm} type="button" onClick={() => decide(true)}
          className="min-h-[44px] rounded-[8px] bg-red-700 px-[16px] text-white hover:bg-red-800">
          {action}
        </button>
      </div>
    </dialog>
  );
}
