// OURS: the request body for a new campaign. It only caps sizes; what the
// answers mean together is checked by the service (briefProblem).
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import {
  CAMPAIGN_KINDS,
  CampaignKind,
  CONDITIONS_MAX,
  DETAILS_MAX,
  HEADLINE_MAX,
  LINK_MAX,
  PRICE_MAX,
} from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';

export class StartCampaignDto {
  // the business the screen was showing, as for a week of posts: nothing
  // starts when the session has moved to another one since
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  organizationId: string;

  @IsIn(CAMPAIGN_KINDS)
  kind: CampaignKind;

  @IsString()
  @MaxLength(HEADLINE_MAX, { message: `Keep what you’re promoting under ${HEADLINE_MAX} characters.` })
  headline: string;

  @IsOptional()
  @IsString()
  @MaxLength(DETAILS_MAX, { message: `Keep the details under ${DETAILS_MAX} characters.` })
  details?: string;

  @IsOptional()
  @IsString()
  @MaxLength(PRICE_MAX)
  price?: string;

  @IsOptional()
  @IsString()
  @MaxLength(PRICE_MAX)
  usualPrice?: string;

  @IsOptional()
  @IsBoolean()
  usualPriceReal?: boolean;

  @IsString()
  @MaxLength(10)
  startsOn: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  endsOn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(CONDITIONS_MAX, { message: `Keep the conditions under ${CONDITIONS_MAX} characters.` })
  conditions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(LINK_MAX)
  link?: string;
}
