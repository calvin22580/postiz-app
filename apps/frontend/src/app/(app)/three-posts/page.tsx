// OURS (2026-12-27): posts for a visitor's business, from their photos or their
// website, free and without an account (ours/docs/three-posts.md). Not found unless OURS_THREE_POSTS is on
// and people can start a trial from it.
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { firstWeekFrom } from '@gitroom/nestjs-libraries/ours/first-week/first.week.config';
import { isPhotoPostsEnabled } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';
import { signupSource, UNKNOWN_SOURCE } from '@gitroom/helpers/ours/signup.source';
import { threePostsMode } from '@gitroom/helpers/ours/three.posts';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { publicTrialsEnabled } from '@gitroom/frontend/ours/sign-in/sign.in.config';
import { ThreePostsPage } from '@gitroom/frontend/ours/three-posts/three.posts.page';
import { trialSource, trialTakesCard } from '@gitroom/frontend/ours/trial/trial.sign.up';

export const dynamic = 'force-dynamic';

const website = {
  title: `Three free posts for your business | ${brand.name}`,
  description: 'Give us your website’s address and we write three Facebook posts from what it says.',
};
const photos = {
  title: `Your photos as posts, free | ${brand.name}`,
  description: 'Add one to three photos of your work and see the Facebook posts we’d write for them. No account or card needed.',
};

export const generateMetadata = async (): Promise<Metadata> => ({
  ...(isPhotoPostsEnabled() ? photos : website),
  // other websites learn the app's address, not this page's
  referrer: 'strict-origin',
  // until we know it helps people
  robots: { index: false },
});

export default async function Page(params: { searchParams: Promise<{ from?: string | string[] }> }) {
  // the words about the free trial are the ones for the trial with a card,
  // and the posts wait for a new owner in their first week
  if (!threePostsMode() || !publicTrialsEnabled() || !trialTakesCard() || !firstWeekFrom()) notFound();
  // an advert's own label, or this page's
  const from = signupSource((await params.searchParams).from);
  return (
    <ThreePostsPage
      source={trialSource(from === UNKNOWN_SOURCE ? 'three-posts' : from)}
      // only what a trial can do too
      photosOn={isPhotoPostsEnabled()}
      siteKey={process.env.OURS_TURNSTILE_SITE_KEY || undefined}
    />
  );
}
