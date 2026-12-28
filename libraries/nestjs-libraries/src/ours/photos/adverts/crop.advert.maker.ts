// OURS: "Your photo as it is", an advert made by us from the owner's whole
// photo. It never needs an AI service, with or without a key.
import { cropToShape } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.image';
import { AdvertInput, AdvertMaker, AdvertOutput } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.maker';

export class CropAdvertMaker implements AdvertMaker {
  readonly name = 'ours' as const;

  async make({ shape, jpeg }: AdvertInput): Promise<AdvertOutput> {
    return { image: await cropToShape(jpeg, shape), model: 'crop', calls: [] };
  }
}
