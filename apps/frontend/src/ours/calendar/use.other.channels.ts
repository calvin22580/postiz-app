'use client';
// OURS (2026-12-27): a post made for several channels has a card for each, and
// deleting or dragging one leaves the others. An owner with three shops did it
// three times, or missed one. Once a card is deleted or moved, this asks about
// the others that are still waiting. Closing the question leaves them alone.
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useDecisionModal } from '@gitroom/frontend/components/layout/new-modal';
import { channelLabel, NamedChannel } from '@gitroom/frontend/ours/channels/channel.label';
import { Opened } from '@gitroom/frontend/ours/calendar/matching.channels';
dayjs.extend(utc);

type Post = Opened['posts'][number] & {
  creationMethod?: string;
  integration?: { name: string; providerIdentifier: string };
};
export type OtherChannel = { integration: string; group: string; posts: Post[] };
type Card = { group?: string; state?: string; publishDate?: string | Date; intervalInDays?: number | null };

// more names than this read as a wall, so they are counted instead
const NAMED = 3;

const waits = ({ state, publishDate }: Card) =>
  state === 'DRAFT' || (state === 'QUEUE' && dayjs.utc(publishDate).isAfter(dayjs()));
// a repeating post keeps its first date, and carries on after it
const goesOn = (post: Card) => waits(post) || (!!post.intervalInDays && post.state !== 'ERROR');

export const useOtherChannels = () => {
  const t = useT();
  const fetch = useFetch();
  const decision = useDecisionModal();
  const toaster = useToaster();
  const plain = { interpolation: { escapeValue: false } };

  // The post with its copies. Nothing when it can't be read in time: then only
  // the one card changes, as before.
  const read = async (card?: Card): Promise<(OtherChannel & { siblings?: OtherChannel[] }) | null> =>
    card?.group
      ? Promise.race([
          fetch(`/posts/group/${encodeURIComponent(card.group)}`, { cache: 'no-store' })
            .then((response) => (response.ok ? response.json() : null))
            .catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
        ])
      : null;

  // Named as on every other screen: over the whole channel list, read only when
  // there is something to ask (a calendar has a drop target for every hour).
  const names = async (groups: OtherChannel[]) => {
    if (groups.length > NAMED) return t('ours_channels_count', '{{count}} channels', { count: groups.length });
    const channels: NamedChannel[] = await fetch('/integrations/list')
      .then(async (response) => (await response.json()).integrations || [])
      .catch(() => []);
    return groups
      .map(({ integration, posts: [post] }) => {
        const channel = channels.find(({ id }) => id === integration);
        return channel ? channelLabel(channels, channel) : post.integration?.name;
      })
      .filter(Boolean)
      .join(', ');
  };

  return {
    names,
    // read before the card is deleted: afterwards its copies can't be found
    besides: async (card: Card) =>
      goesOn(card) ? ((await read(card))?.siblings || []).filter(({ posts }) => posts[0] && goesOn(posts[0])) : [],
    // once the card is deleted
    deleteToo: async (others: OtherChannel[], remove: (targets: { group: string; id: string }[]) => Promise<boolean>) => {
      const agreed = await decision.open({
        title: t('ours_delete_others', 'Delete the other channels’ posts too?'),
        description: t(
          'ours_delete_others_text',
          'That post is deleted. You made it for {{others}} as well, and it’s still in your calendar. The text or time may be different there.',
          { others: await names(others), ...plain }
        ),
        approveLabel: t('ours_delete_others_yes', 'Delete them too'),
        cancelLabel: t('ours_delete_others_no', 'Keep them'),
        destructive: true,
      });
      if (agreed && (await remove(others.map(({ group, posts }) => ({ group, id: posts[0].id }))))) {
        toaster.show(t('ours_others_deleted', 'The other channels’ posts were deleted'), 'success');
      }
    },
    // once a card is moved: the others still at the time it had. A repeating
    // post is moved one at a time, and an assistant's draft in the editor
    toMove: async (card?: Card) => {
      const own = card && waits(card) ? await read(card) : null;
      const others = (own?.siblings || []).filter(
        ({ posts: [post] }) =>
          post &&
          waits(post) &&
          !post.intervalInDays &&
          post.creationMethod !== 'MCP' &&
          dayjs.utc(post.publishDate).isSame(dayjs.utc(card?.publishDate), 'minute')
      );
      if (!own || !others.length) return [];
      const values = { one: await names([own]), others: await names(others), ...plain };
      return (await decision.open({
        title: t('ours_move_others', 'Move the other channels too?'),
        description: t('ours_move_others_text', 'You moved this post for {{one}} only. It’s still at the old time for {{others}}.', values),
        approveLabel: t('ours_move_others_yes', 'Move them too'),
        cancelLabel: t('ours_match_channels_no', 'Only {{one}}', values),
      }))
        ? others
        : [];
    },
  };
};
