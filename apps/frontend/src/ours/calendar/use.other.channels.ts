'use client';
// OURS (2026-12-27): a post made for several channels has a card for each, and
// deleting or dragging one leaves the others. An owner with three shops did it
// three times, or missed one. Once a card is deleted or moved, this asks about
// the others that are still waiting.
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useDecisionModal } from '@gitroom/frontend/components/layout/new-modal';
import { useChannelLabel } from '@gitroom/frontend/ours/channels/channel.label';
import { minute, Opened, waits } from '@gitroom/frontend/ours/calendar/matching.channels';

type Group = Omit<Opened, 'posts'> & {
  group: string;
  posts: (Opened['posts'][number] & { creationMethod?: string })[];
};
type Card = { group?: string; state?: string; publishDate?: string | Date };

// more names than this read as a wall, so they are counted instead
const NAMED = 3;

export const useOtherChannels = () => {
  const t = useT();
  const fetch = useFetch();
  const decision = useDecisionModal();
  const { integrations } = useCalendar();
  const label = useChannelLabel(integrations);
  const plain = { interpolation: { escapeValue: false } };
  const names = (groups: Group[]) =>
    groups.length > NAMED
      ? t('ours_channels_count', '{{count}} channels', { count: groups.length })
      : groups
          .map(({ integration }) => integrations.find(({ id }) => id === integration))
          .map((channel) => (channel ? label(channel) : ''))
          .filter(Boolean)
          .join(', ');

  // The card's own post and its copies that still wait. None when the card's
  // own has gone out, or when this can't be read: only the one card changes.
  const load = async (card?: Card) => {
    if (!card?.group || !waits(card)) return undefined;
    const own: (Group & { siblings?: Group[] }) | null = await fetch(`/posts/group/${encodeURIComponent(card.group)}`, {
      cache: 'no-store',
    })
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
    const others = (own?.siblings || []).filter(({ posts }) => posts[0] && waits(posts[0]));
    return own && others.length ? { own, others } : undefined;
  };

  return {
    names,
    // before a delete: every card to delete. Closing the question leaves the others
    toDelete: async (card: Card & { id: string }) => {
      const found = await load(card);
      if (!found) return [card];
      const values = { one: names([found.own]), others: names(found.others), ...plain };
      return (await decision.open({
        title: t('ours_delete_others', 'Delete it for the other channels too?'),
        description: t('ours_delete_others_text', 'The same post is also in your calendar for {{others}}.', values),
        approveLabel: t('ours_delete_others_yes', 'Delete them too'),
        cancelLabel: t('ours_match_channels_no', 'Only {{one}}', values),
        destructive: true,
      }))
        ? [card, ...found.others.map(({ group, posts }) => ({ group, id: posts[0].id }))]
        : [card];
    },
    // after a move: the others still at the time the card had. A repeating
    // post's date is its first one, and an assistant's draft is moved in the editor
    toMove: async (card?: Card) => {
      const found = await load(card);
      const others = (found?.others || []).filter(
        ({ posts: [post] }) =>
          !post.intervalInDays && post.creationMethod !== 'MCP' && minute(post.publishDate) === minute(card?.publishDate)
      );
      if (!found || !others.length) return [];
      const values = { one: names([found.own]), others: names(others), ...plain };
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
