import { IsBoolean, ValidateIf } from 'class-validator'; // OURS (2026-12-22): each switch sends only its own field (QA R12-002)

export class EmailNotificationsDto {
  @ValidateIf((_, value) => value !== undefined) // OURS (2026-12-22): left out, left as it is (QA R12-002)
  @IsBoolean()
  sendSuccessEmails: boolean;

  @ValidateIf((_, value) => value !== undefined) // OURS (2026-12-22): left out, left as it is (QA R12-002)
  @IsBoolean()
  sendFailureEmails: boolean;

  @ValidateIf((_, value) => value !== undefined) // OURS (2026-12-22): left out, left as it is (QA R12-002)
  @IsBoolean()
  sendStreakEmails: boolean;

  @ValidateIf((_, value) => value !== undefined) // OURS (2026-12-22): left out, left as it is (QA R12-002)
  @IsBoolean()
  sendInfoEmails: boolean;
}

