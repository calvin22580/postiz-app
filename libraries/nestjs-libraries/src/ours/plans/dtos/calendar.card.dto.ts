// OURS (2026-12-22): what a calendar card showed when it was dragged. Old
// clients send no card and keep upstream's behaviour (calendar.version.ts).
import { Type } from 'class-transformer';
import { IsIn, IsISO8601, IsObject, IsOptional, IsString, ValidateNested } from 'class-validator';

export class CalendarCardDto {
  @IsString()
  group: string;

  @IsISO8601({ strict: true })
  publishDate: string;

  @IsIn(['QUEUE', 'PUBLISHED', 'ERROR', 'DRAFT'])
  state: 'QUEUE' | 'PUBLISHED' | 'ERROR' | 'DRAFT';
}

// The body of PUT /posts/:id/date. Upstream reads `date` and `action` itself.
export class CalendarDateDto {
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CalendarCardDto)
  calendarCard?: CalendarCardDto;
}
