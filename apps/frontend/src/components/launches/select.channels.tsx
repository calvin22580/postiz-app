'use client';

import React, { FC, useCallback, useMemo, useState } from 'react';
import clsx from 'clsx';
import { uniqBy } from 'lodash';
import { useClickOutside } from '@mantine/hooks';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Checkbox } from '@gitroom/react/form/checkbox';
import { FilterIcon } from '@gitroom/frontend/components/ui/icons';
import { Check } from '@gitroom/frontend/components/launches/tags.component';
import { IntegrationListRow } from '@gitroom/frontend/components/new-launch/picks.socials.component';
import { keyboardButton, keyboardChoice } from '@gitroom/frontend/ours/a11y/keyboard.choice'; // OURS (2026-12-21): keyboard-operable channel filter
import { SandboxChannelName } from '@gitroom/frontend/ours/sandbox/sandbox.markers'; // OURS (2026-12-21): Sandbox label under the channel name
import { channelLabel } from '@gitroom/frontend/ours/channels/channel.label'; // OURS (2026-12-21): tell apart channels of the same name (QA R08-003)

export const SelectChannels: FC<{
  list?: boolean;
}> = ({ list }) => {
  const { integrations, customer, selectedChannels, setSelectedChannels } =
    useCalendar();
  const t = useT();
  const [pos, setPos] = useState<any>({});
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => {
    if (open) {
      setOpen(false);
    }
  });

  const channels = useMemo(
    () =>
      integrations.filter((i) => !customer || i.customer?.id === customer),
    [integrations, customer]
  );

  const selectedIds = selectedChannels ?? channels.map((c) => c.id);
  const allSelected = channels.every((c) => selectedIds.includes(c.id));

  const openClose = useCallback(() => {
    if (open) {
      setOpen(false);
      return;
    }

    const { x, y, height } = ref.current?.getBoundingClientRect();
    setPos({ top: y + height, left: Math.min(x, window.innerWidth - 270) });
    setOpen(true);
  }, [open]);

  const toggleAll = useCallback(() => {
    setSelectedChannels(allSelected ? [] : null);
  }, [allSelected]);

  const toggle = useCallback(
    (id: string) => () => {
      const next = selectedIds.includes(id)
        ? selectedIds.filter((s) => s !== id)
        : [...selectedIds, id];
      setSelectedChannels(next.length === channels.length ? null : next);
    },
    [selectedIds, channels]
  );

  if (channels.length <= 1) {
    return null;
  }

  if (list) {
    // the customers are listed above the channels when there are any
    const hasCustomers =
      uniqBy(integrations, (i) => i?.customer?.id).length > 1;
    return (
      <div className="flex flex-col gap-[4px]">
        {hasCustomers && (
          <div className="text-[14px] font-[600] text-textItemBlur">
            {t('channels', 'Channels')}
          </div>
        )}
        <div
          onClick={toggleAll}
          {...keyboardChoice(allSelected)} // OURS (2026-12-21): Tab, Space and Enter tick every channel
          className="flex items-center gap-[12px] py-[8px] cursor-pointer select-none"
        >
          <div className="flex-1 text-[14px] font-[600]">
            {t('select_all', 'Select all')}
          </div>
          <Check onChange={() => {}} value={allSelected} />
        </div>
        {channels.map((p) => (
          <IntegrationListRow
            key={p.id}
            integration={p}
            selected={selectedIds.includes(p.id)}
            onClick={toggle(p.id)}
            label={channelLabel(integrations, p)} // OURS (2026-12-21): told apart from a channel of the same name (QA R08-003)
          />
        ))}
      </div>
    );
  }

  return (
    <div className="relative select-none z-[500]" ref={ref}>
      <div
        data-tooltip-id="tooltip"
        data-tooltip-content={t('select_channels_tooltip', 'Select Channels')}
        onClick={openClose}
        {...keyboardButton({ label: t('select_channels_tooltip', 'Select Channels') })} // OURS (2026-12-21): reachable with Tab
        className={clsx(
          'relative z-[20] cursor-pointer h-[42px] rounded-[8px] px-[12px] border flex items-center',
          open || !allSelected ? 'border-[#612BD3]' : 'border-newColColor'
        )}
      >
        <FilterIcon />
      </div>
      {open && (
        <div
          style={pos}
          className="flex flex-col fixed py-[12px] bg-newBgColorInner menu-shadow min-w-[250px] max-h-[320px] overflow-y-auto"
        >
          <div className="p-[12px] hover:bg-newBgColor text-[14px] font-[600] flex items-center">
            <Checkbox
              disableForm={true}
              checked={allSelected}
              onChange={toggleAll}
              label={t('select_all', 'Select all')}
            />
          </div>
          {channels.map((p) => (
            <div
              key={p.id}
              className="p-[12px] hover:bg-newBgColor text-[14px] font-[500] flex items-center gap-[10px]"
            >
              <Checkbox
                disableForm={true}
                checked={selectedIds.includes(p.id)}
                onChange={toggle(p.id)}
                aria-label={channelLabel(integrations, p)} // OURS (2026-12-21): named after the channel, apart from one of the same name
              />
              <img
                className="w-[24px] h-[24px] rounded-full"
                src={p.picture || '/no-picture.jpg'}
                alt=""
              />
              <div className="truncate"><SandboxChannelName name={channelLabel(integrations, p)} identifier={p.identifier} />{/* OURS (2026-12-21): the Sandbox label survives a rename; named apart from a channel of the same name */}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
