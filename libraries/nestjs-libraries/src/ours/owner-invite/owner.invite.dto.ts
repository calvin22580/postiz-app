// OURS: inherit the local registration rules. The transports accept only
// email, company and password, plus the invitation's or the emailed trial
// code. No provider, tracking or team fields.
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, Matches } from 'class-validator';
import { Provider } from '@prisma/client';
import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';

const normalise = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class OwnerEmailDto {
  @Transform(normalise)
  @IsEmail()
  email: string;
}

// A new local owner, for the invitation and the public trial sign-up.
export class LocalOwnerDto extends CreateOrgUserDto {
  override provider = Provider.LOCAL;

  @Transform(normalise)
  declare email: string;

  @IsString()
  @Length(12, 64)
  declare password: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  declare company: string;
}

export class OwnerRegistrationDto extends LocalOwnerDto {
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  code: string;
}
