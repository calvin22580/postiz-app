// OURS: the second step of the public trial sign-up. The first step takes
// only an address (OwnerEmailDto). Everything else arrives with the emailed
// code, so nothing is stored before the address is proved.
import { IsByteLength, IsString, Length, Matches } from 'class-validator';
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
}
