// OURS (2026-12-27): the link page as its form sends it. Shapes and sizes are
// checked here; the service checks what they say.
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
import {
  INTRO_MAX,
  LABEL_MAX,
  LINKS_MAX,
  NAME,
  NAME_MAX,
  NAME_MIN,
  PageLink,
  TITLE_MAX,
  URL_MAX,
} from '@gitroom/nestjs-libraries/ours/link-page/link.page.config';

export class PageLinkDto implements PageLink {
  @IsString()
  @MaxLength(LABEL_MAX, { message: `Keep the words on each button under ${LABEL_MAX} characters.` })
  label: string;

  @IsString()
  @MaxLength(URL_MAX, { message: 'One of your web addresses is too long.' })
  url: string;
}

export class LinkPageDto {
  // The screen sends the business it was showing: nothing is saved when the
  // session has moved to another business since.
  @IsString()
  @MaxLength(128)
  organizationId: string;

  @IsString()
  @MinLength(NAME_MIN, { message: `Your page’s address needs at least ${NAME_MIN} letters.` })
  @MaxLength(NAME_MAX, { message: `Keep your page’s address under ${NAME_MAX} characters.` })
  @Matches(NAME, { message: 'Use only small letters, numbers and dashes in your page’s address.' })
  name: string;

  @IsString()
  @MaxLength(TITLE_MAX, { message: `Keep the name of your business under ${TITLE_MAX} characters.` })
  title: string;

  @IsString()
  @MaxLength(INTRO_MAX, { message: `Keep the line about your business under ${INTRO_MAX} characters.` })
  intro: string;

  @IsString()
  @MaxLength(40, { message: 'That phone number is too long.' })
  phone: string;

  @IsString()
  @MaxLength(40, { message: 'That WhatsApp number is too long.' })
  whatsapp: string;

  @IsString()
  @MaxLength(254, { message: 'That email address is too long.' })
  email: string;

  @IsArray()
  @ArrayMaxSize(LINKS_MAX, { message: `Your page can have up to ${LINKS_MAX} buttons.` })
  @ValidateNested({ each: true })
  @Type(() => PageLinkDto)
  links: PageLinkDto[];

  @IsOptional()
  @IsString()
  @MaxLength(128)
  postsFrom?: string | null;

  @IsBoolean()
  online: boolean;

  // when the page the owner was changing was last saved; null for a new one
  @IsOptional()
  @IsString()
  @MaxLength(40)
  version?: string | null;
}

export class LinkPageDownDto {
  @IsString()
  @MaxLength(128)
  organizationId: string;
}
