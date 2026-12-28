// OURS: posts a platform charges us for (SendRules.monthly). A workspace has
// so many a month, by the calendar in UTC. Each one that goes out takes a
// place in OursUsageCounter just before the platform is asked, in one write,
// so two at once can't both have the last place. A place goes back only when
// the platform surely didn't publish.
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { Prisma } from '@prisma/client';
import { platformName } from './send.outcome';

dayjs.extend(utc);

type CounterStore = Pick<Prisma.TransactionClient, 'oursUsageCounter'>;
export type Place = { organizationId: string; period: string; metric: string };

export const chargedMonth = (date?: string | Date) => dayjs.utc(date).format('YYYY-MM');

export const chargedPlace = (organizationId: string, identifier: string, period = chargedMonth()): Place => ({
  organizationId, period, metric: `${identifier}Posts`,
});

export const monthFull = (identifier: string, monthly: number, period: string) => {
  const month = dayjs.utc(`${period}-01`);
  const name = platformName(identifier);
  return `You’ve used your ${monthly} ${name} posts for ${month.format('MMMM')}. ` +
    `Choose a date in ${month.add(1, 'month').format('MMMM')}, or leave ${name} out.`;
};

export async function takePlace(db: CounterStore, place: Place, monthly: number) {
  await db.oursUsageCounter.createMany({ data: [place], skipDuplicates: true });
  const { count } = await db.oursUsageCounter.updateMany({
    where: { ...place, used: { lt: monthly } }, data: { used: { increment: 1 } },
  });
  return count === 1;
}

// `parts`: the post and its replies, which go out together or not at all
export async function monthIsFull(db: CounterStore, place: Place, monthly: number, parts = 1) {
  const row = await db.oursUsageCounter.findUnique({
    where: { organizationId_period_metric: place }, select: { used: true },
  });
  return (row?.used ?? 0) + parts > monthly;
}

export const returnPlace = (db: CounterStore, place: Place) => db.oursUsageCounter.updateMany({
  where: { ...place, used: { gt: 0 } }, data: { used: { decrement: 1 } },
});
