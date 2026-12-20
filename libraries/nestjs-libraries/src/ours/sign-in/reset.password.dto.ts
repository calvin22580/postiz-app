// OURS: upstream's password reset form and route accept a 3-character
// password. A new password set by a reset follows the same rule as the trial
// sign-up (TrialCompleteDto): 12 to 64 characters as the form counts them,
// and at most 72 bytes, because bcrypt reads only the first 72 and would cut
// a longer password short without saying so. Used by upstream's reset form
// (one marked line) and by ResetPasswordRuleInterceptor on the API.
import { IsByteLength, IsDefined, IsString, Length } from 'class-validator';
import { ForgotReturnPasswordDto } from '@gitroom/nestjs-libraries/dtos/auth/forgot-return.password.dto';

export const RESET_PASSWORD_RULE =
  'Use 12 to 64 characters (up to 72 bytes). A short passphrase of a few words works well.';

export class OursForgotReturnPasswordDto extends ForgotReturnPasswordDto {
  // Once a subclass adds its own checks to a property, class-validator drops
  // the inherited checks of the same kind, so all of them are here. Never
  // trimmed.
  @IsString()
  @IsDefined()
  @Length(12, 64, { message: RESET_PASSWORD_RULE })
  @IsByteLength(12, 72, { message: RESET_PASSWORD_RULE })
  declare password: string;
}
