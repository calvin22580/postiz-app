// OURS (2026-12-27): request bodies of the phone apps' notifications.
import { IsBoolean, IsDefined, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class PhoneTokenDto {
  // the address Apple or Google gave this phone: letters, digits and :_- only,
  // because it becomes part of a web address
  @IsDefined()
  @IsString()
  @MaxLength(400)
  @Matches(/^[A-Za-z0-9:_-]{20,}$/)
  token: string;
}

export class PhoneDto extends PhoneTokenDto {
  @IsDefined()
  @IsIn(['IPHONE', 'ANDROID'])
  platform: 'IPHONE' | 'ANDROID';

  // an iPhone app built on a developer's Mac: Apple keeps those apart
  @IsOptional()
  @IsBoolean()
  development?: boolean;

  @IsDefined()
  @IsBoolean()
  onSuccess: boolean;

  @IsDefined()
  @IsBoolean()
  onFail: boolean;

  @IsDefined()
  @IsBoolean()
  onInfo: boolean;
}
