// OURS (2026-12-14): a readable setup prompt for clients without Kanosena tools.
import { starterPrompt } from '@gitroom/frontend/ours/connector/assistant.setup';
import { publicSetup } from '@gitroom/frontend/ours/connector/public.setup';

export const dynamic = 'force-dynamic';

export function GET() {
  const setup = publicSetup();
  return new Response(setup ? starterPrompt('other', setup) : 'Assistant setup is unavailable.', {
    status: setup ? 200 : 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
