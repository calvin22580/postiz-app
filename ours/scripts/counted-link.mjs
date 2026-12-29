// OURS: looks up one counted link ("What this brought you") by the end of its
// address, and switches it off or on again. For a link someone reports: it
// opens a page on the owner's behalf from an address of ours. Switched off,
// it answers "This link doesn't work any more" and the owner sees why.
//
// Run from the repo root, against the database the link is in. Without --off
// or --on it only shows the link and changes nothing:
//   DATABASE_URL="postgresql://…" node ours/scripts/counted-link.mjs abc2345
//   DATABASE_URL="postgresql://…" node ours/scripts/counted-link.mjs abc2345 --off
import { PrismaClient } from '@prisma/client';

const args = process.argv.slice(2);
const [code] = args.filter((arg) => !arg.startsWith('--'));
const change = args.filter((arg) => arg.startsWith('--'));
if (!/^[a-z0-9]{1,16}$/i.test(code || '') || change.length > 1 || (change.length && !['--off', '--on'].includes(change[0]))) {
  console.error('Give the end of the address, and --off or --on to change it, for example: counted-link.mjs abc2345 --off');
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  const where = { code: code.toLowerCase() };
  const select = { code: true, organizationId: true, url: true, createdAt: true, blockedAt: true };
  let link = await prisma.oursCountedLink.findUnique({ where, select });
  if (link && change.length) {
    const blockedAt = change[0] === '--on' ? null : link.blockedAt || new Date();
    link = await prisma.oursCountedLink.update({ where, data: { blockedAt }, select });
  }
  if (link) {
    console.log(link);
    console.log(link.blockedAt ? 'Switched off.' : 'Working.');
  } else {
    console.error('There is no counted link with that address.');
    process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
