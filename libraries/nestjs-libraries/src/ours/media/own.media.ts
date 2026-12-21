// OURS (2026-12-21): a post's media are refreshed from the media library
// (upstream's PostsService.updateMedia). When the caller knows the post's
// organisation, only that organisation's media records are used; any other
// record is treated as not found.
export const ownMedia = <T extends { organizationId: string }>(media: T | null | undefined, orgId?: string) =>
  !media || !orgId || media.organizationId === orgId ? media ?? null : null;
