// OURS: a picture in the media library is drawn about 200 pixels wide from the
// full file, so one page downloads several megabytes. With
// NEXT_PUBLIC_OURS_SMALL_PICTURES set to the address our uploads are served from
// (https://media.kanosena.com), Cloudflare makes and keeps a small copy instead.
// It needs "Transformations" switched on for that domain in Cloudflare. The free
// allowance is 5,000 copies a month with no charge after it: from there on, or if
// anything else goes wrong, the full picture is shown.
// https://developers.cloudflare.com/images/optimization/transformations/url/
import { SyntheticEvent } from 'react';

const from = () => (process.env.NEXT_PUBLIC_OURS_SMALL_PICTURES || '').replace(/\/+$/, '');

export const smallPicture = (path: string) => {
  const base = from();
  if (!base || !path?.startsWith(`${base}/`) || !/\.(jpe?g|png|webp)$/i.test(path)) return { src: path };
  return {
    src: `${base}/cdn-cgi/image/width=480,fit=scale-down,format=auto,onerror=redirect/${path.slice(base.length + 1)}`,
    onError: ({ currentTarget }: SyntheticEvent<HTMLImageElement>) => {
      if (currentTarget.dataset.full) return; // the full picture failed too
      currentTarget.dataset.full = 'true';
      currentTarget.src = path;
    },
  };
};
