'use client';

import { FC, useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

interface Business {
  id: string;
  name: string;
}

// The same key and settings as upstream's OrganizationSelector, so it's asked for once
const useBusinesses = () => {
  const fetch = useFetch();
  const load = useCallback(async (): Promise<Business[]> => (await fetch('/user/organizations')).json(), []);
  return useSWR('organizations', load, {
    revalidateIfStale: false,
    revalidateOnFocus: false,
    refreshWhenOffline: false,
    refreshWhenHidden: false,
    revalidateOnReconnect: false,
  });
};

// On a phone there's no room for the name beside the icons, so it stands under
// the page's title: someone in two businesses has to see which one they post for.
export const WhichBusiness: FC = () => {
  const user = useUser();
  const { data } = useBusinesses();
  const name = Array.isArray(data) && data.length > 1 && data.find((b) => b.id === user?.orgId)?.name;
  return name ? <p className="hidden truncate text-[13px] font-[400] leading-[1.3] text-textItemBlur mobile:block">{name}</p> : null;
};
