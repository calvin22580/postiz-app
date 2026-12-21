'use client';
// OURS (2026-12-21): Calendar's channel list (sidebar and Create Post) after
// a channel is added. SWR reuses a channel list request made less than two
// seconds earlier when Calendar mounts again, and every other revalidation
// is off, so a quick connect (Sandbox, or any form-based channel) came back
// to "Channel Updated" with the old list until a page reload. Back with
// ?added=<channel>, the list is read again, as onboarding already does.
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { useRefreshOnChannelAdded } from '@gitroom/frontend/ours/onboarding/refresh.on.added';

export const useCalendarChannels = () => {
  const list = useIntegrationList();
  useRefreshOnChannelAdded(list.mutate);
  return list;
};
