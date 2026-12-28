// OURS: stands in for Claude while the browser tests, or the phone apps, try
// "Photos to posts" on a local copy. It never looks at a photo: it knows a few
// made-up businesses by name and answers with posts written beforehand, and
// for any other it writes a plain line per photo. Nothing leaves the machine.
//   node ours/e2e/stand-in-ai.mjs            (port 4801, or STAND_IN_AI_PORT)
//   ANTHROPIC_BASE_URL=http://localhost:4801 ANTHROPIC_API_KEY=stand-in <run the backend>
// A word in the owner's note changes the answer: "child", "face" or "number
// plate" is seen in the first photo, "unsure" asks about it, "price" makes one
// up (which our own check must catch), "broken" fails, "slow" takes 20 seconds.
import http from 'node:http';

const port = Number(process.env.STAND_IN_AI_PORT || 4801);
const delay = Number(process.env.STAND_IN_AI_DELAY_MS || 1500);

// photos in the order they are sent; what isn't in a post is asked about
const BUSINESSES = {
  'Harbour Plumbing': {
    posts: [
      { photos: [1], facebook: 'Mosaic from the basin right up to the ceiling, with a lit mirror in the middle of it. The trick with little tiles is starting from the centre, so the cuts either side match.', instagram: 'Little tiles, lit mirror. Start from the centre and the cuts either side match.\n\n#bathroom #mosaictiles #plumber' },
      { photos: [2], facebook: 'A rainfall shower head over grey tiles in three shades. Mixing them up as you go, from a few boxes at once, stops one shade ending up in a patch.', instagram: 'Rainfall head, three shades of grey, and a plant that likes the steam.\n\n#shower #bathroomideas #plumber' },
      { photos: [3], facebook: 'Kitchen sink and tall pull-out tap, set into a wood worktop. With wood it’s the seal round the sink that matters most: water always finds the gap.', instagram: 'Tall tap, wood worktop. The seal round the sink is the bit that matters.\n\n#kitchensink #plumbing #kitchen' },
      { photos: [4], facebook: 'The part of the job nobody sees: under the sink with a waste pipe. Where do you keep the washing-up liquid when it’s all out on the floor?', instagram: 'Under the sink, where the real work is.\n\n#plumber #plumbinglife #behindthescenes' },
    ],
    asks: { 5: 'What is this fitting for?' },
  },
  'Mill Lane Bakes': {
    posts: [
      { photos: [1], facebook: 'Four layers of dark chocolate sponge with cream between them and flaked almonds on top. Corner slice or middle slice?', instagram: 'Dark chocolate, cream, flaked almonds. Corner or middle?\n\n#chocolatecake #baking #cake' },
      { photos: [2], facebook: 'Cinnamon buns, rolled tight so the middle stays soft. Do you unroll yours or bite straight in?', instagram: 'Rolled tight, soft in the middle.\n\n#cinnamonbuns #baking #bakery' },
      { photos: [3], facebook: 'Pink buttercream on chocolate cupcakes, with a small dinosaur in a party hat keeping watch.', instagram: 'Chocolate cupcakes, pink buttercream, one dinosaur in a party hat.\n\n#cupcakes #birthdaycake #buttercream' },
    ],
  },
  'The Hair Room': {
    posts: [
      { photos: [1], facebook: 'Long, straight copper with a blunt line at the bottom. A clean line like that makes hair look thicker.', instagram: 'Copper, dead straight, blunt at the ends.\n\n#copperhair #haircolour #hairdresser' },
      { photos: [2], facebook: 'At the basin. Conditioner goes on the lengths and ends, not the roots.', instagram: 'Lengths and ends. Never the roots.\n\n#hairtips #salonlife #hairdresser' },
    ],
  },
  'Greenside Gardens': {
    posts: [
      { photos: [1, 2], facebook: 'Clipped shapes and a white gazebo over the paving, with a potted shrub that has made itself at home by the wall.', instagram: 'Clipped shapes, paving, and somewhere to sit out of the sun.\n\n#gardendesign #patio #gardener' },
      { photos: [3], facebook: 'Hedge trimming with hand shears. Slower than a machine, but you see where you’re going.', instagram: 'Hand shears. Slower, and neater for it.\n\n#hedgetrimming #gardener #gardening' },
      { photos: [4], facebook: 'Seedlings going in by hand. Firm the soil round the roots and water them in, even when it looks damp enough.', instagram: 'Firm them in, then water, even when it looks damp enough.\n\n#planting #gardeningtips #gardener' },
    ],
  },
};
const PLAIN = ['One of our jobs, start to finish.', 'A closer look at the detail on this one.', 'We were pleased with how this one turned out.'];

const write = (text) => {
  const count = (text.match(/^Photo \d+:$/gm) || []).length;
  const numbers = (text.match(/^Photo (\d+):$/gm) || []).map((t) => Number(t.match(/\d+/)[0]));
  const platforms = [...text.matchAll(/^- [^("]+ \("([\w-]+)",/gm)].map((m) => m[1]);
  const note = (text.match(/note about these photos: ([^<]*)/) || [])[1]?.toLowerCase() || '';
  const again = text.includes('The owner was asked about these photos');
  const business = Object.entries(BUSINESSES).find(([name]) => text.includes(`>${name}<`))?.[1];
  const known = !again && business && count >= Math.max(...business.posts.flatMap((p) => p.photos)) && business;
  const asks = known?.asks || {};
  const planned = known
    ? known.posts
    : numbers.map((n, i) => ({ photos: [n], facebook: again ? 'New stopcock in under the sink, with a handle you can turn without a spanner.' : PLAIN[i % PLAIN.length] }));
  const posts = planned
    .filter((p) => !(note.includes('unsure') && p.photos.includes(1)))
    .map((p) => ({
      photos: p.photos.map(String),
      texts: platforms.map((platform) => ({
        platform,
        text: `${platform === 'instagram' && p.instagram ? p.instagram : p.facebook}${note.includes('price') && p.photos.includes(1) ? ' Only £2,400.' : ''}`,
      })),
    }));
  const used = new Set(posts.flatMap((p) => p.photos));
  return {
    photos: numbers.map((n) => ({
      photo: String(n),
      shows: 'a photo',
      people: n === 1 && note.includes('child') ? 'child' : n === 1 && note.includes('face') ? 'face' : 'none',
      private: n === 1 && note.includes('number plate') ? 'number-plate' : 'none',
      unsafe: false,
      use: used.has(String(n)) ? 'post' : 'unclear',
      question: used.has(String(n)) ? '' : asks[n] || 'What does this photo show?',
    })),
    posts,
  };
};

// passes every post as it is, apart from one with a made-up price
const check = (text) => ({
  photos: (text.match(/^Photo (\d+):$/gm) || []).map((t) => ({ photo: t.match(/\d+/)[0], people: 'none', private: 'none', unsafe: false, question: '' })),
  texts: [...text.matchAll(/<post key="(\w+)" platform="(\w+)"[^>]*>\n([\s\S]*?)\n<\/post>/g)].map(([, key, platform, words]) => ({
    key, platform, ok: !words.includes('£'), text: words.includes('£') ? '' : words,
  })),
});

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (req.method !== 'POST' || !req.url.startsWith('/v1/messages')) {
    res.writeHead(404).end();
    return;
  }
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const text = body.messages.flatMap((m) => m.content).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  const checking = text.includes('Check these posts.');
  await new Promise((r) => setTimeout(r, /these photos: [^<]*slow/i.test(text) && !checking ? 20_000 : delay));
  if (/these photos: [^<]*broken/i.test(text)) {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'stand-in: broken on purpose' } }));
    return;
  }
  const answer = JSON.stringify(checking ? check(text) : write(text));
  const usage = { input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const send = (event) => res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  send({ type: 'message_start', message: { id: 'msg_stand_in', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } });
  send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: answer } });
  send({ type: 'content_block_stop', index: 0 });
  send({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
  send({ type: 'message_stop' });
  res.end();
});
server.listen(port, '127.0.0.1', () => console.log(`Stand-in AI on http://localhost:${port}. No real AI is used.`));
