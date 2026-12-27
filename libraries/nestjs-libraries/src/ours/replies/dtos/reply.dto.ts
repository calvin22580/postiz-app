// OURS: the request body for a drafted reply. It only caps sizes; what is
// needed to write one is checked by the service (askProblem).
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import {
  COMMENT_MAX,
  NOTE_MAX,
  REPLY_PLACES,
  ReplyPlace,
} from '@gitroom/nestjs-libraries/ours/replies/reply.plan';

export class DraftReplyDto {
  // the business the screen was showing, as for a campaign: nothing is
  // written when the session has moved to another one since
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  organizationId: string;

  @IsIn(REPLY_PLACES)
  place: ReplyPlace;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  stars?: number;

  @IsString()
  @MaxLength(COMMENT_MAX, { message: `Paste in up to ${COMMENT_MAX} characters.` })
  comment: string;

  @IsOptional()
  @IsString()
  @MaxLength(NOTE_MAX, { message: `Keep your note under ${NOTE_MAX} characters.` })
  note?: string;

  @IsOptional()
  @IsString()
  @MaxLength(COMMENT_MAX, { message: `Keep the reply under ${COMMENT_MAX} characters.` })
  before?: string;

  @IsOptional()
  @IsBoolean()
  notSpam?: boolean;
}
