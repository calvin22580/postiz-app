// OURS (2026-12-27): what the two-step login routes accept.
import { IsString, Matches, MaxLength } from 'class-validator';

export class TwoStepPasswordDto {
  @IsString()
  @MaxLength(200)
  password: string;
}

export class TwoStepCodeDto {
  // 6 digits or a recovery code, however it was typed
  @IsString()
  @MaxLength(40)
  code: string;
}

export class TwoStepTicketDto {
  // 32 random bytes, base64url
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  ticket: string;
}

export class TwoStepSignInDto extends TwoStepTicketDto {
  @IsString()
  @MaxLength(40)
  code: string;
}
