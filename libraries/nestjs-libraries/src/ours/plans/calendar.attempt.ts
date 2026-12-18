// OURS (2026-12-15): the dashboard's mapTypeToPost preserves extra post
// properties. Validate here so the shared DTO and other callers stay unchanged.
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Post } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';

export type CalendarAttempt = { integrationId: string; saveId: string };

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function calendarAttempts(posts: Post[]) {
  const attempts = new Map<Post, CalendarAttempt>();
  if (!posts.some(post => 'calendarSaveId' in post)) return attempts; // legacy editor

  const channels = new Set<string>();
  for (const post of posts) {
    const saveId = 'calendarSaveId' in post ? post.calendarSaveId : undefined;
    const integrationId = post.integration.id;
    if (typeof saveId !== 'string' || !uuidV4.test(saveId) || channels.has(integrationId)) {
      throw new BadRequestException('Expected one Calendar save ID per channel.');
    }
    channels.add(integrationId);
    attempts.set(post, { integrationId, saveId });
  }
  return attempts;
}

export function calendarAlreadySaved(savedIntegrationIds: string[]) {
  return new ConflictException({
    calendarAlreadySaved: true,
    savedIntegrationIds,
    message: 'An earlier save for a channel in this request completed. Check Calendar before making further changes.',
  });
}
