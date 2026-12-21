// OURS (2026-12-21): upstream's OpenAI helpers (the editor's chat assistant,
// "Generate AI Image", the design tool's "AI Img" tab, the post generator and
// "separate posts") only work with OPENAI_API_KEY. Without it upstream still
// shows them, and still sends the owner's words to OpenAI with a dummy key
// (openai/openai.service.ts), where the request fails. Our hosted app does not
// set the key (OpenAI is not one of our processors), so:
//   - the API refuses those routes with 503 before anything is sent
//     (apps/backend/src/ours/openai.helpers.guard.ts);
//   - the app hides their buttons (the `aiHelper` variable, from the layout).
// Both ask this one question. With a key set, upstream's behaviour is unchanged.
// No Nest imports here: the frontend's server layout imports this file too.
type Env = Record<string, string | undefined>;

export const openAiHelpersOn = (env: Env = process.env) =>
  !!env.OPENAI_API_KEY?.trim();

export const OPENAI_HELPERS_OFF_MESSAGE =
  'This AI helper is not available on this service.';
