// OURS: the second step of the public trial sign-up. The first step takes
// only an address (OwnerEmailDto). Everything else arrives with the emailed
// code, so nothing is stored before the address is proved.
import { IsByteLength, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { THREE_POSTS_TOKEN } from '@gitroom/helpers/ours/three.posts';
import { LocalOwnerDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';

export class TrialCompleteDto extends LocalOwnerDto {
  // Exactly as sent: eight digits, no spaces.
  @IsString()
  @Matches(/^\d{8}$/)
  code: string;

  // Never trimmed: 12 to 64 characters, as the form counts them, and at
  // most 72 bytes, because bcrypt reads only the first 72 and would cut a
  // longer password short without saying so. All three are needed here:
  // once a subclass adds its own checks to a property, class-validator
  // drops the inherited checks of the same kind, so LocalOwnerDto's
  // @IsString and @Length would no longer apply.
  @IsString()
  @Length(12, 64)
  @IsByteLength(12, 72)
  declare password: string;

  // OURS (2026-12-22): the label from the link that brought them, only while
  // OURS_SIGNUP_SOURCE is on. One we don't know never stops a sign-up: it is
  // saved as unknown (helpers/ours/signup.source.ts).
  @IsOptional()
  @IsString()
  @MaxLength(64)
  from?: string;

  // OURS (2026-12-27): the free posts they signed up from, kept for their new
  // business (ours/three-posts).
  @IsOptional()
  @IsString()
  @Matches(THREE_POSTS_TOKEN)
  posts?: string;
}
