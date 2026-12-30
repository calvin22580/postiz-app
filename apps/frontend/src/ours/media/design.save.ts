'use client';
// OURS: saving from Design Media (components/launches/polonto.tsx). Upstream closes
// the window whatever the server answers, so a refused save lost the design and
// put an empty picture in the post. Throwing stops it before either.
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';

export const useDesignSave = (onRefused: () => void) => {
  const fetch = useFetch();
  const toast = useToaster();
  const t = useT();
  return async (url: string, options: RequestInit) => {
    try {
      const answer = await fetch(url, options);
      if (!answer.ok) throw new Error(`The design was not saved: ${answer.status}`);
      return answer;
    } catch (err) {
      onRefused();
      toast.show(t('ours_design_not_saved', 'Your design wasn’t saved. Please try again.'), 'warning');
      throw err;
    }
  };
};
