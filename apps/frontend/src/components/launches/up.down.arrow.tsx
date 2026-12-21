import { FC, useCallback } from 'react';
import clsx from 'clsx';
import { ChevronUpIcon } from '@gitroom/frontend/components/ui/icons';
import { useT } from '@gitroom/react/translation/get.transation.service.client'; // OURS (2026-12-21): names the arrows

const Arrow: FC<{
  flip: boolean;
}> = (props) => {
  const { flip } = props;
  return (
    <ChevronUpIcon
      style={{
        transform: !flip ? 'rotate(180deg)' : '',
      }}
    />
  );
};
export const UpDownArrow: FC<{
  isUp: boolean;
  isDown: boolean;
  onChange: (type: 'up' | 'down') => void;
}> = (props) => {
  const { isUp, isDown, onChange } = props;
  const t = useT(); // OURS (2026-12-21): names the arrows
  const changePosition = useCallback(
    (type: 'up' | 'down') => () => {
      onChange(type);
    },
    []
  );
  return (
    <div className="flex flex-col gap-[8px] pt-[8px]">
      <button
        onClick={changePosition('up')}
        aria-label={t('move_up', 'Move up')} // OURS (2026-12-21): named, out of the Tab order when it can't move, a visible focus (QA R05-011)
        disabled={!isUp} // OURS (2026-12-21)
        className={clsx(
          'outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary w-[20px] h-[20px] flex justify-center items-center',
          isUp
            ? 'cursor-pointer'
            : 'pointer-events-none text-textColor opacity-50'
        )}
      >
        <Arrow flip={true} />
      </button>
      <button
        onClick={changePosition('down')}
        aria-label={t('move_down', 'Move down')} // OURS (2026-12-21): named, out of the Tab order when it can't move, a visible focus (QA R05-011)
        disabled={!isDown} // OURS (2026-12-21)
        className={clsx(
          'outline-none focus-visible:ring-2 focus-visible:ring-btnPrimary rounded-bl-[20px] w-[20px] h-[20px] flex justify-center items-center',
          isDown
            ? 'cursor-pointer'
            : 'pointer-events-none text-textColor opacity-50'
        )}
      >
        <Arrow flip={false} />
      </button>
    </div>
  );
};
