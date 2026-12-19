// OURS: brand settings for the frontend. Every value can be overridden with an
// environment variable, so the placeholder brand is easy to swap later.
import type { NextRequest, NextResponse } from 'next/server';
import defaults from './brand.defaults.json';

const hex = /^#[0-9a-fA-F]{6}$/;

type Mode = 'light' | 'dark';
const isMode = (value?: string): value is Mode =>
  value === 'light' || value === 'dark';

// The AGPL asks us to offer the source of the version that is running. A
// deploy records its commit (ours/deploy/cloudflare/deploy.sh), so the link
// opens that exact tree; without one (local dev) it opens the repository.
export const sourceAt = (repository: string, commit?: string) =>
  /^[0-9a-f]{7,64}$/.test(commit || '')
    ? `${repository.replace(/\/+$/, '')}/tree/${commit}`
    : repository;

export const brand = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME || defaults.name,
  colour: hex.test(process.env.NEXT_PUBLIC_BRAND_COLOUR || '')
    ? (process.env.NEXT_PUBLIC_BRAND_COLOUR as string)
    : defaults.colour,
  // Light or dark for anyone who hasn't picked one with the sun/moon switch.
  mode: (isMode(process.env.NEXT_PUBLIC_BRAND_MODE)
    ? process.env.NEXT_PUBLIC_BRAND_MODE
    : defaults.mode) as Mode,
  // Optional image logo. Without it we show a text wordmark.
  logoUrl: process.env.NEXT_PUBLIC_BRAND_LOGO_URL || defaults.logoUrl,
  sourceCodeUrl: sourceAt(
    process.env.NEXT_PUBLIC_SOURCE_CODE_URL || defaults.sourceCodeUrl,
    process.env.NEXT_PUBLIC_SOURCE_COMMIT
  ),
};

// Upstream keeps the owner's choice in a "mode" cookie and reads it with
// "dark" as the fallback in several components. We start everyone on
// brand.mode instead: the page body follows the cookie from the first paint
// ((app)/layout.tsx), and the proxy writes the mode into the cookie on every
// page, so upstream's readers see our default on a first visit. The sun/moon
// switch still sets the cookie as upstream does; the proxy then keeps that
// choice for a year (upstream's own cookie lapses after 7 days).
export const MODE_COOKIE = 'mode';

export const bodyMode = (cookie?: string): Mode =>
  isMode(cookie) ? cookie : brand.mode;

export const keepMode = (request: NextRequest, response: NextResponse) => {
  // Only on full page loads: an in-app fetch still in flight when the owner
  // flips the switch would otherwise put the old mode back.
  if (request.headers.has('rsc') || request.headers.has('next-router-prefetch')) {
    return response;
  }
  response.cookies.set(
    MODE_COOKIE,
    bodyMode(request.cookies.get(MODE_COOKIE)?.value),
    { path: '/', sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 }
  );
  return response;
};

// Mixes the brand colour with white (amount > 0) or black (amount < 0).
export const shade = (colour: string, amount: number) => {
  const n = parseInt(colour.slice(1), 16);
  const mix = (c: number) => {
    const target = amount > 0 ? 255 : 0;
    return Math.round(c + (target - c) * Math.abs(amount));
  };
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
};
