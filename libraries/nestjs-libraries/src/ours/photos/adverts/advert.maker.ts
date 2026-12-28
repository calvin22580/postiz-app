// OURS: adverts from the owner's photos. The adapter between the advert
// service and whatever makes the picture: fal.ai's models when
// OURS_FAL_API_KEY is set, otherwise a labelled demo, and for "Your photo as
// it is" just us.
import { falApiKey } from '@gitroom/nestjs-libraries/ours/fal/fal.client';
import { AdvertLook, AdvertShape, lookOf } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.config';

export interface AdvertInput {
  look: AdvertLook;
  shape: AdvertShape;
  // the owner's photo as we stored it: a JPEG with no metadata
  jpeg: Buffer;
  // #RRGGBB
  brandColour: string;
  // asked before the dearest call: false once the owner has deleted the advert
  stillWanted?: () => Promise<boolean>;
}

// a paid call, for the cost log
export interface AdvertCall {
  provider: string;
  endpoint: string;
  costUsd: number;
}

export interface AdvertOutput {
  // the finished picture, without the words
  image: Buffer;
  model: string;
  calls: AdvertCall[];
}

export interface AdvertMaker {
  readonly name: 'fal' | 'demo' | 'ours';
  make(input: AdvertInput): Promise<AdvertOutput>;
}

// who makes adverts in a look, with the keys that are set now
export const advertMakerName = (look: string): AdvertMaker['name'] =>
  !lookOf(look)?.ai ? 'ours' : falApiKey() ? 'fal' : 'demo';

// `message` is for logs; `ownerMessage` is safe to show the owner. Calls that
// were billed before it failed come with it, so they are logged too.
export class AdvertMakerError extends Error {
  constructor(message: string, public readonly ownerMessage: string, public readonly calls: AdvertCall[] = []) {
    super(message);
  }
}
