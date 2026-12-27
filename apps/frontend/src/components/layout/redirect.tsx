'use client';

import { FC, useEffect } from 'react';
import { useRouter } from 'next/navigation';
export const Redirect: FC<{
  url: string;
  delay: number;
}> = (props) => {
  const { url, delay } = props;
  const router = useRouter();
  useEffect(() => {
    const timer = setTimeout(() => { // OURS (2026-12-26)
      router.push(url);
    }, delay);
    return () => clearTimeout(timer); // OURS (2026-12-26): never pull back someone who has already left
  }, []);
  return null;
};
