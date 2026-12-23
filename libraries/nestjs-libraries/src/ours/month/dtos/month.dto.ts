// OURS: request bodies for the hands-off month endpoints. Its posts are
// caption drafts, so they are changed with the bodies in caption.dto.ts.
import { WriteCaptionsDto } from '@gitroom/nestjs-libraries/ours/captions/dtos/caption.dto';

// Which business the month screen was showing (see WriteCaptionsDto).
export class WriteMonthDto extends WriteCaptionsDto {}
