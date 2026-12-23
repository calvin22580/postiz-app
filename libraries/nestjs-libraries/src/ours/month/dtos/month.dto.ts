// OURS: request bodies for the hands-off month endpoints. Its posts are
// caption drafts, so they are changed with the bodies in caption.dto.ts.
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional } from 'class-validator';
import { CAPTION_PLATFORMS, CaptionPlatform } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { WriteCaptionsDto } from '@gitroom/nestjs-libraries/ours/captions/dtos/caption.dto';
import { MONTH_MAX_PLATFORMS } from '@gitroom/nestjs-libraries/ours/month/month.plan';

const PICK_CHANNELS = `Pick between one and ${MONTH_MAX_PLATFORMS} channels for your month.`;

// Which business the month screen was showing (see WriteCaptionsDto), and the
// channels the owner picked; without them it is for the ones we suggest.
export class WriteMonthDto extends WriteCaptionsDto {
  @IsOptional()
  @IsArray({ message: PICK_CHANNELS })
  @ArrayMinSize(1, { message: PICK_CHANNELS })
  @ArrayMaxSize(MONTH_MAX_PLATFORMS, { message: PICK_CHANNELS })
  @IsIn(CAPTION_PLATFORMS.map((p) => p.key), { each: true, message: PICK_CHANNELS })
  platforms?: CaptionPlatform[];
}
