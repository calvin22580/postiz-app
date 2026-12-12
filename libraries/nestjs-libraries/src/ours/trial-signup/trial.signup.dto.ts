// OURS: the second step of the public trial sign-up. The first step takes
// only an address (OwnerEmailDto). Everything else arrives with the emailed
// code, so nothing is stored before the address is proved.
import { IsByteLength, IsString, Matches } from 'class-validator';
import { LocalOwnerDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';

export class TrialCompleteDto extends LocalOwnerDto {
  // Exactly as sent: eight digits, no spaces.
  @IsString()
  @Matches(/^\d{8}$/)
  code: string;

  // Never trimmed. bcrypt reads only the first 72 bytes, so a longer
  // password would be cut short without saying so.
  @IsByteLength(12, 72)
  declare password: string;
}
