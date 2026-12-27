'use client';
// OURS (2026-12-27): what stops an owner's posts, said at the top of the
// calendar with the way to put it right. A failed payment showed nowhere here,
// and was found out by a refused post. A channel to connect again was only a
// red "!" in the channel list, which phones keep closed.
import { FC } from 'react';
import Link from 'next/link';
import { capitalize } from 'lodash';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { ReconnectBanner, ReconnectChannel } from '@gitroom/frontend/components/launches/reconnect.suggested';
import { useChannelLabel } from '@gitroom/frontend/ours/channels/channel.label';
import { usePlanFeatures } from '@gitroom/frontend/ours/plans/plans.hooks';

const button =
  'inline-flex min-h-[36px] max-w-full items-center justify-center rounded-[8px] bg-btnPrimary px-[12px] py-[6px] text-[13px] font-[500] text-white mobile:min-h-[44px] mobile:w-full';

const PaymentFailed: FC = () => {
  const t = useT();
  const user = useUser();
  const { data: plan } = usePlanFeatures(user?.orgId);
  if (!plan?.paymentFailed) {
    return null;
  }
  const paused = t('ours_payment_failed_text', 'New scheduling and channel connections are paused until it’s paid. We’ll still try to publish posts you’ve already scheduled.');
  return (
    <ReconnectBanner
      title={t('ours_payment_failed', 'Your last payment didn’t go through')}
      description={user?.role === 'USER' ? `${paused} ${t('ours_payment_failed_member', 'Only an admin of your team can update the card.')}` : paused}
    >
      {user?.role !== 'USER' && (
        <div className="flex">
          <Link href="/plan" className={button}>{t('ours_update_card', 'Update your card')}</Link>
        </div>
      )}
    </ReconnectBanner>
  );
};

const ConnectAgain: FC<{
  channels: ReconnectChannel[];
  reconnect: (channel: any) => () => Promise<void>;
  // for one whose Page still has to be chosen again
  finish: (channel: any) => () => Promise<void>;
}> = ({ channels, reconnect, finish }) => {
  const t = useT();
  const label = useChannelLabel(channels);
  const stopped = channels.filter((channel) => (channel.refreshNeeded || channel.inBetweenSteps) && !channel.disabled);
  if (!stopped.length) {
    return null;
  }
  const [first] = stopped;
  const again = !!first.refreshNeeded;
  const plain = { interpolation: { escapeValue: false } };
  return (
    <ReconnectBanner
      title={
        stopped.length > 1
          ? t('ours_connect_many', '{{count}} channels need connecting', { count: stopped.length })
          : again
          ? t('ours_connect_again_one', '{{name}} needs connecting again', { name: label(first), ...plain })
          : t('ours_connect_finish_one', '{{name}} isn’t fully connected', { name: label(first), ...plain })
      }
      description={
        stopped.length > 1
          ? t('ours_connect_again_many_text', 'Posts to them won’t go out until you do.')
          : t('ours_connect_again_one_text', 'Posts to this {{platform}} channel won’t go out until you do.', {
              platform: capitalize(first.identifier.split('-')[0]),
              ...plain,
            })
      }
    >
      <div className="flex flex-wrap gap-[8px]">
        {stopped.map((channel) => (
          <button key={channel.id} type="button" className={button} onClick={(channel.refreshNeeded ? reconnect : finish)(channel)}>
            <span className="truncate">
              {stopped.length > 1
                ? t('ours_connect_name', 'Connect {{name}}', { name: label(channel), ...plain })
                : again
                ? t('ours_connect_again', 'Connect again')
                : t('ours_connect_finish', 'Finish connecting')}
            </span>
          </button>
        ))}
      </div>
    </ReconnectBanner>
  );
};

export const CalendarNotices: typeof ConnectAgain = (props) => (
  <>
    <PaymentFailed />
    <ConnectAgain {...props} />
  </>
);
