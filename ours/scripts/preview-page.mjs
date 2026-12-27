// OURS (2026-12-27): looks up one post's preview page (/p/<post id>) and takes
// it down, or puts it back. For a page someone reports. The post itself stays
// as it is: nothing is deleted, unscheduled or changed. Taken down, everyone
// reads "Post not found", the business's own team too, so write to its owner.
//
// Run from the repo root, against the database the post is in, with the
// page's address or the id at the end of it. Without --off or --on it only
// shows the page and changes nothing:
//   DATABASE_URL="postgresql://…" node ours/scripts/preview-page.mjs https://…/p/cmabc123
//   DATABASE_URL="postgresql://…" node ours/scripts/preview-page.mjs cmabc123 --off
import { PrismaClient } from '@prisma/client';

const args = process.argv.slice(2);
const [page] = args.filter((arg) => !arg.startsWith('--'));
const change = args.filter((arg) => arg.startsWith('--'));
const id = /(?:^|\/p\/)([\w-]{1,64})(?:[/?#].*)?$/.exec(page || '')?.[1];
if (!id || change.length > 1 || (change.length && !['--off', '--on'].includes(change[0]))) {
  console.error('Give the address of the page, and --off or --on to change it, for example: preview-page.mjs cmabc123 --off');
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  const select = { id: true, parentPostId: true, organizationId: true, group: true, batchId: true, integrationId: true, content: true, state: true, publishDate: true };
  let post = await prisma.post.findUnique({ where: { id }, select });
  // the address of a reply in a thread: the whole thread shares one entry
  for (let i = 0; post?.parentPostId && i < 100; i++) {
    post = await prisma.post.findUnique({ where: { id: post.parentPostId }, select });
  }
  if (post) {
    const postId = post.id;
    if (change[0] === '--off') {
      await prisma.oursPreviewBlock.upsert({ where: { postId }, create: { postId, organizationId: post.organizationId }, update: {} });
    }
    if (change[0] === '--on') await prisma.oursPreviewBlock.deleteMany({ where: { postId } });
    const block = await prisma.oursPreviewBlock.findUnique({ where: { postId } });
    console.log(post);
    console.log(block ? `Taken down by us on ${block.createdAt.toISOString()}.` : 'Not taken down.');
    // the same post on the business's other channels, each with its own page
    const others = post.batchId ? await prisma.post.findMany({
      where: { organizationId: post.organizationId, batchId: post.batchId, parentPostId: null, deletedAt: null, id: { not: postId } }, select: { id: true },
    }) : [];
    if (others.length) console.log(`Made together with: ${others.map((other) => other.id).join(', ')}. Each has a page of its own.`);
  } else {
    console.error('There is no post with that address.');
    process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
