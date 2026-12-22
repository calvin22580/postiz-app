// OURS: the finished picture or video of one idea in a hands-off month, from
// its cards, the business's brand kit and the owner's photos.
import { drawCard, CardBrand, flatten, VIDEO_SIZE } from '@gitroom/nestjs-libraries/ours/month/month.card';
import { renderVideo } from '@gitroom/nestjs-libraries/ours/month/month.video';
import { Month, MonthCard, MonthIdea } from '@gitroom/nestjs-libraries/ours/month/month.plan';

export interface MediaInput {
  month: Month;
  idea: MonthIdea;
  brand: CardBrand;
  // the owner's photos, by id
  photos?: Map<string, Buffer>;
}

const has = ({ month, photos }: MediaInput, card: MonthCard) => ({
  art: month.drawings.find((d) => d.shows === card.art)?.svg || null,
  photo: photos?.get(card.photoId) || null,
});

export const ideaPicture = async (input: MediaInput & { width: number; height: number }) => {
  const { month, idea, brand, width, height } = input;
  if (!idea.picture) return null;
  // cards next to each other in the feed look different
  const look = month.ideas.filter((i) => i.picture).indexOf(idea) % 4;
  return flatten(await drawCard({ card: idea.picture, brand, width, height, look, numbered: idea.shape === 'steps', ...has(input, idea.picture) }));
};

export const ideaVideo = async (input: MediaInput) => {
  const { idea, brand } = input;
  if (!idea.scenes.length) return null;
  const { width, height, top, bottom } = VIDEO_SIZE;
  const scenes = [];
  for (const [i, scene] of idea.scenes.entries()) {
    const card = await drawCard({ card: scene, brand, width, height, top, bottom, look: i + 1, numbered: idea.shape === 'steps', ...has(input, scene) });
    scenes.push({ card, seconds: scene.seconds });
  }
  return renderVideo(scenes);
};
