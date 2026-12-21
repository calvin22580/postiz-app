'use client';

import React, { FC, ReactNode, useEffect } from 'react';
import {
  ChevronRightIcon,
  CloseIcon,
} from '@gitroom/frontend/components/ui/icons';
import { useT } from '@gitroom/react/translation/get.transation.service.client'; // OURS (2026-12-21): names the close button
import { keyboardButton } from '@gitroom/frontend/ours/a11y/keyboard.choice'; // OURS (2026-12-21): keyboard-operable sheet controls
import { oursSheetProps } from '@gitroom/frontend/ours/modal/modal.focus'; // OURS (2026-12-21): sheets take focus and close on Escape

export const BottomSheetHeader: FC<{
  title: ReactNode;
  onClose: () => void;
}> = ({ title, onClose }) => {
  const t = useT(); // OURS (2026-12-21): names the close button
  return (
    <>
      <div className="self-center w-[33px] h-[4px] mb-[8px] rounded-[2px] bg-newSep" />
      <div className="flex items-center gap-[8px] h-[60px] mb-[16px] px-[16px]">
        <div className="flex-1 text-[20px] font-[600]">{title}</div>
        <div
          onClick={onClose}
          {...keyboardButton({ label: t('close', 'Close') })} // OURS (2026-12-21): reachable with Tab
          className="w-[32px] h-[32px] flex justify-end items-center cursor-pointer text-[#A3A3A3]"
        >
          <CloseIcon />
        </div>
      </div>
    </>
  );
};

export const BottomSheetButton: FC<{
  label: string;
  onClick: () => void;
  disabled?: boolean;
}> = ({ label, onClick, disabled }) => {
  return (
    <div className="px-[16px] pt-[12px]">
      <button
        disabled={disabled}
        onClick={onClick}
        className="w-full h-[44px] rounded-[8px] bg-btnPrimary text-white text-[15px] font-[600] disabled:bg-btnSimple disabled:text-textItemBlur"
      >
        {label}
      </button>
    </div>
  );
};

// slides up from the bottom of the screen, opened from the mobile layout
export const BottomSheet: FC<{
  title: string;
  onClose: () => void;
  children: ReactNode;
  // the main action under the content, like Done or Save
  button?: { label: string; onClick: () => void; disabled?: boolean };
}> = ({ title, onClose, children, button }) => {
  // the support chat bubble would cover the sheet button
  useEffect(() => {
    document.querySelector('body')?.classList.add('bottomSheetOpen');
    return () => {
      document.querySelector('body')?.classList.remove('bottomSheetOpen');
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[600] flex flex-col justify-end" {...oursSheetProps(title, onClose)}>{/* OURS (2026-12-21): sheets take focus and close on Escape */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-popup backdrop-blur-[8px] animate-fadeIn touch-none"
      />
      <div className="relative max-h-[90%] flex flex-col bg-newBgColorInner rounded-t-[24px] pt-[8px] pb-[24px] animate-fade">
        <BottomSheetHeader title={title} onClose={onClose} />
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-[16px] scrollbar scrollbar-thumb-newColColor scrollbar-track-newBgColorInner">
          {children}
        </div>
        {button && <BottomSheetButton {...button} />}
      </div>
    </div>
  );
};

export const BottomSheetRow: FC<{
  icon: ReactNode;
  label: string;
  onClick: () => void;
}> = ({ icon, label, onClick }) => {
  return (
    <div
      onClick={onClick}
      {...keyboardButton()} // OURS (2026-12-21): reachable with Tab
      className="flex items-center gap-[12px] py-[8px] cursor-pointer select-none"
    >
      <div className="text-[#A3A3A3]">{icon}</div>
      <div className="flex-1 text-[15px] font-[600]">{label}</div>
      <ChevronRightIcon size={20} className="text-[#A3A3A3] rtl:rotate-180" />
    </div>
  );
};
