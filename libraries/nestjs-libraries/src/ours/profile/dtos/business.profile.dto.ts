// OURS: request bodies for the business profile endpoints.
import {
  ArrayMaxSize,
  IsArray,
  ValidateIf,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

// "context": which business and which version of its profile the screen was
// showing, as GET /ours/business-profile gave it. A write is refused when
// either changed since. Optional where screens from before it still call.

export class BuildBusinessProfileDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  url: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(128)
  context?: string;
}

export class UpdateProfileFieldDto {
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(600, { each: true })
  values: string[];

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(128)
  context?: string;
}

// A profile from the owner's own details, for a business without a website
// or whose website we couldn't read.
export class StartProfileFromOwnerDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  businessName: string;

  // one thing they do or sell, or whatTheyDo
  @ValidateIf((body: StartProfileFromOwnerDto) => body.whatTheyDo === undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(600)
  service?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(600)
  whatTheyDo?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  context: string;
}

// Back to the saved profile after reading the website again failed.
export class KeepSavedProfileDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  context: string;
}
