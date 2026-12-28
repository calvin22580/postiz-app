// OURS (2026-12-27): request bodies for pausing posts.
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

// The screen sends the business it was showing: nothing changes when the
// session has moved to another business since.
class PauseDto {
  @IsString()
  @MaxLength(100)
  organizationId: string;
}

// No channel: every channel.
export class PostPauseDto extends PauseDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  channelId?: string;
}

// What happens to the posts whose time passed while they were paused.
export class WaitingPostsDto extends PauseDto {
  @IsString()
  @IsIn(['move', 'draft'])
  choice: 'move' | 'draft';
}
