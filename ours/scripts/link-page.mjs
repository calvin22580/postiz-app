// OURS (2026-12-27): looks up one business's link page by the end of its
// address, and takes it down or allows it again. For a page someone reports.
// Taken down, visitors read "This page isn't online" and the owner sees why.
//
// Run from the repo root, against the database the page is in. Without --off
// or --on it only shows the page and changes nothing:
//   DATABASE_URL="postgresql://…" node ours/scripts/link-page.mjs fernlea-plumbing
//   DATABASE_URL="postgresql://…" node ours/scripts/link-page.mjs fernlea-plumbing --off
import { PrismaClient } from '@prisma/client';

const args = process.argv.slice(2);
const [name] = args.filter((arg) => !arg.startsWith('--'));
const change = args.filter((arg) => arg.startsWith('--'));
if (!/^[a-z0-9-]{1,40}$/i.test(name || '') || change.length > 1 || (change.length && !['--off', '--on'].includes(change[0]))) {
  console.error('Give the end of the address, and --off or --on to change it, for example: link-page.mjs fernlea-plumbing --off');
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  const where = { name: name.toLowerCase() };
  const select = { name: true, organizationId: true, title: true, links: true, online: true, blockedAt: true };
  let page = await prisma.oursLinkPage.findUnique({ where, select });
  if (page && change.length) {
    const blockedAt = change[0] === '--on' ? null : page.blockedAt || new Date();
    page = await prisma.oursLinkPage.update({ where, data: { blockedAt }, select });
  }
  if (page) {
    console.log(page);
    console.log(page.blockedAt ? 'Taken down by us.' : page.online ? 'Online.' : 'Not online.');
  } else {
    console.error('There is no link page with that address.');
    process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
