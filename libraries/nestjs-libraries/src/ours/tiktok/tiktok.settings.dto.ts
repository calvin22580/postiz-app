// OURS: the TikTok post settings our posting panel saves, checked against
// TikTok's Content Sharing Guidelines (section "Required UX"):
// https://developers.tiktok.com/docs/en/content-sharing-guidelines
// It is the `dto` of OursTiktokProvider, so the composer and the server-side
// check before saving (PostsService.validatePosts) both use it. Anything it
// accepts also passes upstream's TikTokDto, which still validates the post
// body by `__type`. It does not extend TikTokDto because a subclass can't drop
// the parent's messages, and "privacy_level must be one of the following
// values: ..." is not something an owner should read.
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  registerDecorator,
} from 'class-validator';
import { JSONSchema } from 'class-validator-jsonschema';

export const TIKTOK_PRIVACY_LEVELS = [
  'PUBLIC_TO_EVERYONE',
  'MUTUAL_FOLLOW_FRIENDS',
  'FOLLOWER_OF_CREATOR',
  'SELF_ONLY',
] as const;

// What our posting panel gets from OursTiktokProvider.creatorInfo
export type TiktokCreatorInfo =
  | {
      ok: true;
      nickname: string;
      username: string;
      avatar: string;
      privacyLevelOptions: (typeof TIKTOK_PRIVACY_LEVELS)[number][];
      commentDisabled: boolean;
      duetDisabled: boolean;
      stitchDisabled: boolean;
      maxVideoPostDurationSec: number;
      audited: boolean;
    }
  | {
      ok: false;
      // reconnect: the access was removed or expired; cannot_post: TikTok
      // says this account can't post right now (daily cap, posting ban)
      reason: 'reconnect' | 'cannot_post' | 'unavailable';
    };

// TikTok's own wording for the commercial content rules (guidelines 5.3, 5.4)
export const TIKTOK_PROMOTES_REQUIRED =
  'You need to indicate if your content promotes yourself, a third party, or both.';
export const TIKTOK_BRANDED_NOT_PRIVATE =
  'Branded content visibility cannot be set to private.';
export const TIKTOK_VIDEO_TOO_LONG =
  'This video is longer than this TikTok account can post.';
export const TIKTOK_CANNOT_POST_NOW =
  'TikTok says this account can’t post right now. Please try again later.';

// When "This content promotes a brand, product or service" is on, at least
// one of "Your brand" / "Branded content" must be ticked.
@ValidatorConstraint({ name: 'IsTiktokDisclosureComplete', async: false })
export class IsTiktokDisclosureCompleteConstraint
  implements ValidatorConstraintInterface
{
  validate(value: unknown, args: ValidationArguments): boolean {
    const settings = args.object as OursTikTokDto;
    return (
      value !== true ||
      settings.brand_organic_toggle === true ||
      settings.brand_content_toggle === true
    );
  }

  defaultMessage(): string {
    return TIKTOK_PROMOTES_REQUIRED;
  }
}

export function IsTiktokDisclosureComplete(
  validationOptions?: ValidationOptions
) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: IsTiktokDisclosureCompleteConstraint,
    });
  };
}

// Branded content can only be public or friends-only, never "Only me".
@ValidatorConstraint({ name: 'IsTiktokBrandedNotPrivate', async: false })
export class IsTiktokBrandedNotPrivateConstraint
  implements ValidatorConstraintInterface
{
  validate(value: unknown, args: ValidationArguments): boolean {
    const settings = args.object as OursTikTokDto;
    return value !== true || settings.privacy_level !== 'SELF_ONLY';
  }

  defaultMessage(): string {
    return TIKTOK_BRANDED_NOT_PRIVATE;
  }
}

export function IsTiktokBrandedNotPrivate(
  validationOptions?: ValidationOptions
) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: IsTiktokBrandedNotPrivateConstraint,
    });
  };
}

export class OursTikTokDto {
  @ValidateIf((p) => p.title)
  @MaxLength(90, { message: 'The TikTok title can be up to 90 characters.' })
  @JSONSchema({ description: 'Title of a photo post (up to 90 characters).' })
  title: string;

  // No default: the owner picks one of the options TikTok returns for the
  // account (creator_info), and only "SELF_ONLY" until our app passes TikTok's
  // audit.
  @IsIn(TIKTOK_PRIVACY_LEVELS, {
    message: 'Choose who can see this post on TikTok.',
  })
  @JSONSchema({
    description:
      'Who can see the post. Must be one of the options TikTok returns for the account; only SELF_ONLY until the app passes TikTok\'s audit.',
  })
  privacy_level: (typeof TIKTOK_PRIVACY_LEVELS)[number];

  @IsBoolean()
  @JSONSchema({ description: 'Allow comments. Off unless the owner turns it on.' })
  comment: boolean;

  @IsBoolean()
  @JSONSchema({ description: 'Allow Duet (videos only). Off by default.' })
  duet: boolean;

  @IsBoolean()
  @JSONSchema({ description: 'Allow Stitch (videos only). Off by default.' })
  stitch: boolean;

  @IsOptional()
  @IsBoolean()
  @JSONSchema({ description: 'Label the video as AI-generated (videos only).' })
  video_made_with_ai: boolean;

  @IsOptional()
  @IsBoolean()
  @IsTiktokDisclosureComplete()
  @JSONSchema({
    description:
      'The post promotes a brand, product or service. When true, brand_organic_toggle and/or brand_content_toggle must be true.',
  })
  disclose?: boolean;

  @IsBoolean()
  @JSONSchema({
    description:
      'Promotes the owner\'s own business. TikTok labels it "Promotional content".',
  })
  brand_organic_toggle: boolean;

  @IsBoolean()
  @IsTiktokBrandedNotPrivate()
  @JSONSchema({
    description:
      'Promotes another brand or a third party. TikTok labels it "Paid partnership"; it cannot be SELF_ONLY.',
  })
  brand_content_toggle: boolean;

  // Upstream's TikTokDto requires these two. Our panel has no music option
  // (TikTok's photo auto-music stays off) and always publishes directly:
  // we don't ask TikTok for video.upload, so the inbox mode can't work.
  @IsIn(['yes', 'no'])
  autoAddMusic: 'yes' | 'no';

  @IsString()
  @IsIn(['DIRECT_POST'], {
    message: 'TikTok posts are published directly.',
  })
  content_posting_method: 'DIRECT_POST';

  // Set by our panel from TikTok's creator info, so a post TikTok would refuse
  // can't be saved (guidelines: check the video length, and stop if the
  // creator can't post right now). Never sent to TikTok.
  @IsOptional()
  @IsIn([false], { message: TIKTOK_VIDEO_TOO_LONG })
  video_too_long?: boolean;

  @IsOptional()
  @IsIn([false], { message: TIKTOK_CANNOT_POST_NOW })
  cannot_post_now?: boolean;
}
