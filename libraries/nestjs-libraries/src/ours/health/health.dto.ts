import { IsDateString } from 'class-validator';

export class HealthDto {
  // count posts that failed from here on
  @IsDateString()
  since: string;
}
