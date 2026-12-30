'use client';

import React, { FC, useCallback, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { Button } from '@gitroom/react/form/button';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { setCookie } from '@gitroom/frontend/components/layout/layout.context';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { TrashIcon } from '@gitroom/frontend/components/ui/icons';

// OURS (2026-12-12): show billing help on either preflight or final refusal
import { copyFirst, DeleteAccountInfo, DeletionBillingHelp, deletionBlockedMessage, onlyLoginGoes, readDeletionInfo } from '@gitroom/frontend/ours/account/deletion.billing';

export const useDeleteAccountInfo = () => {
  const fetch = useFetch();

  const load = useCallback(async () => {
    return readDeletionInfo(fetch('/user/delete-account-info')); // OURS (2026-12-12): fail closed
  }, []);

  return useSWR<DeleteAccountInfo>('delete-account-info', load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
    revalidateOnMount: true,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
  });
};

export const useConfirmDeleteAccount = () => {
  const t = useT();
  const toaster = useToaster(); // OURS (2026-12-19): explain a blocked deletion on the deletion-link page too
  const { mutate } = useDeleteAccountInfo();

  return useCallback(async () => {
    const info = await mutate();
    // OURS (2026-12-12): never promise cancellation or confirm an unchecked deletion
    if (!info || 'deletionBlocked' in info) {
      toaster.show(deletionBlockedMessage(info && 'deletionBlocked' in info ? info.deletionBlocked : 'unverified'), 'warning'); // OURS (2026-12-19): say why
      return;
    }
    const message =
      onlyLoginGoes(info) ? t('ours_delete_login_confirm', 'Your login will be deleted. Your team keeps its posts and channels. This can’t be undone. Are you sure?') : // OURS (2026-12-28): a team member
      info?.hasAdditionalMembers // OURS (2026-12-12): the two subscription messages promised a cancellation
        ? t(
            'delete_account_confirm_members',
            'Your account, organizations, channels and posts will be deleted and the additional team members will be removed from your organization. This action cannot be undone, are you sure?'
          )
        : t(
            'delete_account_confirm',
            'Your account, organizations, channels and posts will be deleted. This action cannot be undone, are you sure?'
          );

    return deleteDialog(
      `${onlyLoginGoes(info) ? '' : `${copyFirst()} `}${info.hasSubscription ? 'This also requests cancellation of your subscription. ' : ''}${message}`, // OURS (2026-12-12): upstream billing only; (2026-12-27) and how to get a copy first
      t('yes_delete_my_account', 'Yes, delete my account')
    );
  }, []);
};

const DeleteAccountComponent: FC<{ isLink?: boolean }> = ({ isLink }) => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { isSecured } = useVariables();
  const [loading, setLoading] = useState(false);
  const { data, mutate } = useDeleteAccountInfo(); // OURS (2026-12-12): billing help
  const confirmDelete = useConfirmDeleteAccount();

  const deleteAccount = useCallback(async () => {
    if (!(await confirmDelete())) {
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/user/delete-account', {
        method: 'POST',
      });

      if (response.status !== 200 && response.status !== 201) {
        // OURS (2026-12-12): billing could have changed during confirmation
        if (response.status === 409 || response.status === 503) {
          await mutate(readDeletionInfo(response), false);
          return;
        }
        const { message } = await response.json().catch(() => ({
          message: '',
        }));
        toaster.show(
          message ||
            t('could_not_delete_account', 'Could not delete your account'),
          'warning'
        );
        return;
      }

      if (!isSecured) {
        setCookie('auth', '', -10);
      }
      window.location.href = '/account-deleted.html'; // OURS (2026-12-27): says it's done, was the sign-in page
    } finally {
      setLoading(false);
    }
  }, [isSecured]);

  const loadingOverlay = loading && (
    <div className="text-textColor fixed start-0 top-0 bg-primary/80 z-[500] w-full h-full animate-fade flex flex-col items-center justify-center gap-[24px]">
      <div className="w-[48px] h-[48px] border-[3px] border-forth border-t-transparent rounded-full animate-spin" />
      <div className="text-[20px] font-semibold">
        {t('deleting_your_account', 'Deleting your account...')}
      </div>
      <div className="text-[14px] text-textItemBlur">
        {t(
          'deleting_your_account_description',
          'We are removing your channels and posts, this can take a while. Please don’t close this window.'
        )}
      </div>
    </div>
  );

  // OURS (2026-12-12): retry only refreshes the check, never submits deletion
  if (data && 'deletionBlocked' in data) {
    return <DeletionBillingHelp reason={data.deletionBlocked} retry={() => mutate()} />;
  }

  if (isLink) {
    return (
      <>
        {loadingOverlay}
        <div
          className="cursor-pointer flex items-center gap-[8px] text-red-400 hover:text-red-500 text-[14px]"
          onClick={deleteAccount}
        >
          <TrashIcon size={16} />
          <div>{t('delete_account', 'Delete Account')}</div>
        </div>
      </>
    );
  }

  return (
    <div className="my-[16px] mt-[16px] bg-sixth border-fifth border rounded-[4px] p-[24px] flex flex-col gap-[24px]">
      {loadingOverlay}
      <div className="mt-[4px]">{t('delete_account', 'Delete Account')}</div>
      <div className="flex items-center justify-between">
        <div className="flex flex-col">
          <div className="text-[14px]">
            {t('delete_your_account', 'Delete your account')}
          </div>
          <div className="text-[12px] text-textItemBlur">
            {onlyLoginGoes(data) ? t('ours_delete_login', 'Only your login will be deleted. Your team keeps its posts and channels.') : t( // OURS (2026-12-28): a team member
              'delete_account_description',
              'Your account, organizations and channels will be deleted permanently'
            )}
          </div>
        </div>
        <Button
          className="!bg-red-800 mobile:!h-auto mobile:min-h-[40px]" // OURS (2026-12-27): on phones the label takes two lines
          loading={loading}
          onClick={deleteAccount}
        >
          {t('delete_account', 'Delete Account')}
        </Button>
      </div>
    </div>
  );
};

export default DeleteAccountComponent;
