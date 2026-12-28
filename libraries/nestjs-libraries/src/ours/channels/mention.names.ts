// OURS (2026-12-27): names suggested after an @. A provider with
// `freshMentions` always asks its platform. Any other may also use names
// found before, as upstream does.
export interface MentionNames {
  freshMentions?: boolean;
}

export const reusesMentionNames = (provider?: object) =>
  !(provider as MentionNames | undefined)?.freshMentions;
