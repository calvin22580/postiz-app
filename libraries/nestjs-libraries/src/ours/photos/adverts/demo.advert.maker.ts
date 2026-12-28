// OURS: adverts without an AI service. With no OURS_FAL_API_KEY the demo puts
// the owner's whole photo where the product would stand, and the app labels it
// as a demo.
import { lookOf } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.config';
import { framedPhoto } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.image';
import { AdvertInput, AdvertMaker, AdvertOutput } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.maker';

export class DemoAdvertMaker implements AdvertMaker {
  readonly name = 'demo' as const;

  async make({ look, shape, jpeg, brandColour }: AdvertInput): Promise<AdvertOutput> {
    return { image: await framedPhoto(jpeg, shape, lookOf(look)?.ground || brandColour), model: 'demo', calls: [] };
  }
}
