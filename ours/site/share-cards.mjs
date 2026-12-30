// OURS (2026-12-16): words and photos of the link previews, shared by the artwork
// (render-share-cards.mjs) and its image descriptions (build-pages.mjs).
import { trades } from './pages/trades.mjs';
import { exampleWeeks } from './pages/showcase.mjs';

export const cards = {
  home: { lines: ['Schedule a month', 'of social media posts'], caption: 'For cafés, law firms, shops and more', photos: ['buns', 'chambers', 'mugs'] },
  assistants: { lines: ['Optional', 'AI guides'], caption: 'Check access and permissions before connecting' },
  roofers: { lines: ['Five posts', 'for roofers'], caption: 'Facebook examples you can adapt', photos: ['house', 'frame', 'tools'] },
  guides: { lines: ['What to post', 'on social media'], caption: 'Free guides for UK businesses', photos: ['yoga', 'keys', 'milling'] },
  ...Object.fromEntries(trades.map(({ slug, title }) => [slug, {
    lines: ['Social media for', title.replace(/^Social media (posts )?for |: (what to post|ideas to copy)| \| Kanosena$/g, '')],
    caption: 'What to post, when to start and which rules apply',
    photos: exampleWeeks.find(week => week.slug === slug).posts.map(({ photo }) => photo),
  }])),
};
