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

// Some are left, but not enough for a post and its replies.
export const monthShort = (
  identifier: string, monthly: number, period: string, needs: number, left: number, replies: boolean
) => {
  if (left < 1) return monthFull(identifier, monthly, period);
  const month = dayjs.utc(`${period}-01`);
  const name = platformName(identifier);
  return `This needs ${needs} ${name} posts in ${month.format('MMMM')}, and you have ${left} of your ${monthly} left. ` +
    `${replies ? 'Use fewer replies, choose' : 'Choose'} a date in ${month.add(1, 'month').format('MMMM')}, or leave ${name} out.`;
};

// The first date fits, and a later month has no room for the repeats. That can
// be years away, so a month that isn't one of the next eleven has its year.
export const repeatShort = (identifier: string, monthly: number, period: string, needs: number, left: number) => {
  const name = platformName(identifier);
  const month = dayjs.utc(`${period}-01`);
  const far = month.isAfter(dayjs.utc().add(11, 'month'));
  return `Repeating this needs ${needs} ${name} post${needs === 1 ? '' : 's'} in ${month.format(far ? 'MMMM YYYY' : 'MMMM')}, ` +
    `and you have ${Math.max(0, left)} of your ${monthly} left. Repeat it less often, post it just once, or leave ${name} out.`;
};

// No month has room for it.
export const repeatTooOften = (identifier: string, monthly: number, needs: number, replies: boolean) => {
  const name = platformName(identifier);
  return `Repeating this takes up to ${needs} ${name} posts a month, and you have ${monthly}. ` +
    `Repeat it less often, ${replies ? 'use fewer replies, ' : ''}or leave ${name} out.`;
};

export async function takePlace(db: CounterStore, place: Place, monthly: number) {
  await db.oursUsageCounter.createMany({ data: [place], skipDuplicates: true });
  const { count } = await db.oursUsageCounter.updateMany({
    where: { ...place, used: { lt: monthly } }, data: { used: { increment: 1 } },
  });
  return count === 1;
}

export async function monthUsed(db: CounterStore, place: Place) {
  const row = await db.oursUsageCounter.findUnique({
    where: { organizationId_period_metric: place }, select: { used: true },
  });
  return row?.used ?? 0;
}

export const returnPlace = (db: CounterStore, place: Place) => db.oursUsageCounter.updateMany({
  where: { ...place, used: { gt: 0 } }, data: { used: { decrement: 1 } },
});
