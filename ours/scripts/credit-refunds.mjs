// OURS (2026-12-27): what to refund when a customer changes their mind about
// credits they bought (ours/docs/credits.md, "Refunds"): how many of each
// payment are left, and what that part cost. Read-only: the refund itself is
// made in Stripe. The same sum as CreditRepository.unused, which the app uses
// when a business closes.
//
// Run from the repo root, against the database the business is in:
//   DATABASE_URL="postgresql://…" node ours/scripts/credit-refunds.mjs --org <id>
import { PrismaClient } from '@prisma/client';

const at = process.argv.indexOf('--org');
const organizationId = at > -1 ? process.argv[at + 1] : '';
if (!organizationId) {
  console.error('Say which business: --org <id>');
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  const purchases = await prisma.oursCreditPurchase.findMany({
    where: { organizationId },
    orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
    select: { invoiceId: true, credits: true, minor: true, currency: true, refundedMinor: true, disputedMinor: true, paidAt: true },
  });
  const { _sum } = await prisma.oursCreditHold.aggregate({
    where: {
      organizationId,
      bought: { gt: 0 },
      OR: [{ status: 'CONFIRMED' }, { status: 'HELD', expiresAt: { gt: new Date() } }],
    },
    _sum: { bought: true },
  });
  const worth = ({ credits, minor, refundedMinor, disputedMinor }) =>
    minor > 0 ? Math.max(0, credits - Math.ceil((credits * (refundedMinor + disputedMinor)) / minor)) : credits;
  // the oldest are spent first
  let spent = _sum.bought || 0;
  const rows = purchases.map((purchase) => {
    const used = Math.min(spent, worth(purchase));
    spent -= used;
    const unused = worth(purchase) - used;
    return {
      invoice: purchase.invoiceId,
      paid: purchase.paidAt.toLocaleDateString('en-GB', { timeZone: 'Europe/London' }),
      bought: purchase.credits,
      unused,
      refund: `${(Math.floor((unused * purchase.minor) / purchase.credits) / 100).toFixed(2)} ${purchase.currency.toUpperCase()}`,
    };
  });
  if (rows.length) console.table(rows);
  else console.log('This business has not bought any credits.');
} finally {
  await prisma.$disconnect();
}
