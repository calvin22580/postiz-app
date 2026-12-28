// OURS: on its own, without the translations load.later.tsx needs, because
// sentry.client.ts is part of every page, the legal ones too.
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// A phone that drops its connection for a moment gets two more tries.
export const tryAgain = async <T,>(load: () => Promise<T>, pauses = [500, 2000]): Promise<T> => {
  for (const pause of pauses) {
    try {
      return await load();
    } catch {
      await wait(pause);
    }
  }
  return load();
};
