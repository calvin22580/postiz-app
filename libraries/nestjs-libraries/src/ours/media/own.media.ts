// OURS (2026-12-21): a post's media are refreshed from the media library
// (upstream's PostsService.updateMedia). Only the post's own organisation's
// media records are used; any other record, or a lookup without an
// organisation, is treated as not found.
export const ownMedia = <T extends { organizationId: string }>(media: T | null | undefined, orgId?: string) =>
  media && orgId && media.organizationId === orgId ? media : null;
