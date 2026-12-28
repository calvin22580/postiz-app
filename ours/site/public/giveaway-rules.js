// OURS (2026-12-28): Giveaway rules maker, on /guides/giveaway-rules/. Turns the
// visitor's answers into terms, a post, a story, a message to the winner and a
// record sheet for a free prize draw. It all happens in the browser, so nothing
// typed is sent to us or saved. pages/tools/giveaway-rules.mjs runs the same
// words at build time, so the page has a template to fill in without JavaScript.
//
// The rules come from the sources below, opened on the date in CHECKED. Read
// them again before changing a term, and never write terms for anything that
// people have to pay, buy or show skill to enter.
(() => {
  const CHECKED = '28/12/2026';
  const CAP = 'https://www.asa.org.uk/type/non_broadcast/code_section/08.html';
  const SOURCES = {
    social: ['Prize draws in social media (ASA)', 'https://www.asa.org.uk/advice-online/promotional-marketing-prize-draws-in-social-media.html'],
    draws: ['Prize draws (ASA)', 'https://www.asa.org.uk/advice-online/promotional-marketing-prize-draws.html'],
    conditions: ['Terms and significant conditions (ASA)', 'https://www.asa.org.uk/advice-online/promotional-marketing-terms-and-conditions-tcs.html'],
    children: ['Promotions and children (ASA)', 'https://www.asa.org.uk/advice-online/children-promotional-marketing.html'],
    alcohol: ['Alcohol as a prize (ASA)', 'https://www.asa.org.uk/advice-online/alcohol-promotional-marketing.html'],
    skill: ['Prize competitions (ASA)', 'https://www.asa.org.uk/advice-online/promotional-marketing-competitions.html'],
    free: ['Free draws and prize competitions (Gambling Commission)', 'https://www.gamblingcommission.gov.uk/public-and-players/guide/page/free-draws-and-prize-competitions'],
    raffles: ['Raffles and lotteries (Gambling Commission)', 'https://www.gamblingcommission.gov.uk/public-and-players/guide/fundraising-prize-draws-raffles-and-lotteries'],
    ni: ['Betting, Gaming, Lotteries and Amusements (Amendment) Act (Northern Ireland) 2022, section 12', 'https://www.legislation.gov.uk/nia/2022/14/section/12'],
    instagram: ['Promotion guidelines (Instagram)', 'https://help.instagram.com/179379842258600'],
    // Facebook's own page refuses robots, so this is a guide that quotes it. Gleam's
    // guide, updated on 04/12/2026, quotes the same rule on sharing and tagging.
    facebook: ['Facebook’s promotion rules (ShortStack, reviewed 04/11/2026)', 'https://www.shortstack.com/help/facebook-promotion-guidelines/'],
    marketing: ['Marketing by email and text (ICO)', 'https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guide-to-pecr/electronic-and-telephone-marketing/electronic-mail-marketing/'],
    reviews: ['What Google bans in reviews (Google)', 'https://support.google.com/contributionpolicy/answer/7400114?hl=en'],
    privacy: ['What to tell people about their details (ICO)', 'https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/the-right-to-be-informed/what-privacy-information-should-we-provide/'],
  };
  const cap = (rule) => ['CAP Code ' + rule, CAP];

  // What the questions start with. The dates are filled in by the browser.
  const START = {
    kind: 'free', name: '', address: '', contact: '',
    prize: '', value: '', winners: '1', limit: 'none', details: '', delivery: 'post', arrives: '28',
    opens: '', opensAt: '09:00', closes: '', closesAt: '23:59',
    age: '18', place: 'uk', area: '',
    platform: 'instagram', app: '', like: true, comment: true, says: '', follow: false, tag: false, share: false, step: '', entries: 'one', bonus: false, bonusFor: '',
    pick: 'computer', tells: 'both', told: '3', reply: '14', who: 'ask', keep: '3', full: '', privacy: '',
  };

  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const real = (iso) => {
    const date = new Date((/^20\d\d-\d\d-\d\d$/.test(iso) ? iso : '') + 'T00:00Z');
    return !isNaN(date) && date.toISOString().startsWith(iso) ? date : null;
  };
  const add = (date, days, months = 0) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate() + days));
  const day = (date) => `${DAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
  // Midnight is the start of a day, which people read as the end of it.
  const clock = (time) => {
    const [hour, minute] = time.split(':').map(Number);
    if (!minute && hour % 12 === 0) return hour ? '12 noon' : 'midnight at the start of the day';
    return `${hour % 12 || 12}${minute ? ':' + time.slice(3, 5) : ''}${hour < 12 ? 'am' : 'pm'}`;
  };
  const count = (number, one, many = one + 's') => `${number} ${number === 1 ? one : many}`;
  const tidy = (typed) => String(typed || '').replace(/\s+/g, ' ').trim().replace(/[\s.,;:]+$/, '');
  const inside = (words) => words.replace(/^(A|An|The|One|Two|Three|Our|Your)(?= )/, (word) => word.toLowerCase());
  const capital = (words) => words.charAt(0).toUpperCase() + words.slice(1);

  const PLACES = {
    gb: ['Entry is open to people who live in Great Britain: England, Scotland or Wales.', 'Great Britain only'],
    uk: ['Entry is open to people who live in the United Kingdom, including Northern Ireland.', 'UK only'],
    england: ['Entry is open to people who live in England.', 'England only'],
    scotland: ['Entry is open to people who live in Scotland.', 'Scotland only'],
    wales: ['Entry is open to people who live in Wales.', 'Wales only'],
    ni: ['Entry is open to people who live in Northern Ireland.', 'Northern Ireland only'],
  };
  const PLATFORMS = {
    instagram: ['our Instagram post', 'Instagram'],
    facebook: ['our Facebook post', 'Facebook'],
    meta: ['our post on Instagram or Facebook', 'Instagram or Facebook'],
    tiktok: ['our TikTok video', 'TikTok'],
  };
  const TELLS = {
    both: 'by direct message and by replying to their comment',
    message: 'by direct message',
    email: 'by email',
    phone: 'by phone',
  };
  // Words that say someone has to pay, once the harmless ones are taken out: “pay
  // us a visit”, “order your free sample”, “no purchase needed” and “what you’d
  // buy with £50”. “Order” and “book” only count as an instruction.
  const HARMLESS = /\bpay (us|me|our \w+) a visit\b|\bpay attention\b|\b(order|book) (an? |your |our |the )?free \w+|\b(no|without|no need to|do(n[’']t| not) (have|need) to) (any )?(buy(ing)?|purchase|pay(ing|ment)?|spend(ing)?|donat(e|ion|ing))\b|\byou([’']d| would)\b(?! (have|need) to)((?!\b(and|then|or)\b)[^,.;])*/gi;
  const MONEY = /(^\W*|\b(and|then|please|just|first|must|to) )(order|book an?)\b|\b(place|make) an order\b|\b(buy|buying|bought|purchas(e[sd]?|ing)|spend|spending|spent|pay|paid|paying|payments?|donat\w+|receipts?)\b|[£€$]|\b\d+ ?(p|quid|pounds?)\b/i;
  const costs = (words) => MONEY.test(words.replace(HARMLESS, ' '));
  const BIG = 1000;

  const STOPS = {
    paid: {
      title: 'This isn’t a free draw, so we haven’t written terms for it',
      text: 'If people have to pay, donate or buy something for a chance to win, it could be an illegal lottery. A draw with a paid way in and a free one can be allowed, but the free way has to meet the law’s tests. Read the Gambling Commission’s page, or ask a solicitor. If you can let everyone enter free, choose the first answer and carry on.',
      sources: ['free', 'raffles'],
    },
    raffle: {
      title: 'A raffle has its own rules, so we haven’t written terms for it',
      text: 'Selling tickets for a chance to win is a lottery in law, even for a good cause. The Gambling Commission says you need a licence or registration to run one online, and that includes social media. Start with its pages before you sell a ticket.',
      sources: ['raffles', 'free'],
    },
    skill: {
      title: 'This is a competition, so we haven’t written terms for it',
      text: 'When the best entry or the right answer wins, you need to say how entries are judged, and an independent judge if it’s a matter of opinion. A question that’s too easy can turn it into a lottery if people pay. Start with these pages. If you’d rather pick at random from everyone who enters, choose the first answer.',
      sources: ['skill', 'free'],
    },
  };

  // Everything the page shows for one set of answers. `blanks` are questions the
  // terms still need, shown as [words in brackets], and `fixes` can't be right.
  const make = (given, today = '') => {
    const a = { ...START, ...given };
    if (STOPS[a.kind]) return { stop: STOPS[a.kind] };
    const paid = ['step', ...(a.bonus ? ['bonusFor'] : [])].filter((id) => costs(tidy(a[id])));
    if (paid.length) {
      return {
        stop: { ...STOPS.paid, text: `You’ve written “${tidy(a[paid[0]])}”. ${STOPS.paid.text.replace('choose the first answer', 'change that step')}` },
        fixes: paid.map((id) => [id, 'This looks like something people pay for. A free draw can’t ask for that, so we’ve stopped writing your terms. Change it to carry on. If nobody has to pay, put it another way.']),
      };
    }

    const blanks = [];
    const fixes = [];
    const checks = [];
    const check = (title, text, ...sources) => checks.push({ title, text, sources });
    const say = (id, words) => {
      const said = tidy(a[id]);
      if (!said) blanks.push([id, words]);
      return said || `[${words}]`;
    };

    // Who
    const name = say('name', 'your business name');
    const address = say('address', 'your postal address');
    const contact = say('contact', 'your email or phone number');

    // What
    const prize = inside(say('prize', 'the prize'));
    const pounds = tidy(a.value).replace(/[£,\s]/g, '');
    const amount = /^\d{1,9}(\.\d{1,2})?$/.test(pounds) ? Number(pounds) : 0;
    if (pounds && !amount) fixes.push(['value', 'Write the value as a number, such as 40. We’ve left it out until then.']);
    const worth = amount ? `, worth £${amount.toLocaleString('en-GB', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2 })}` : '';
    const typed = tidy(a.winners);
    const winners = /^\d{1,3}$/.test(typed) && Number(typed) ? Number(typed) : 0;
    if (typed && !winners) fixes.push(['winners', 'Write a whole number of winners, from 1 to 999.']);
    if (!typed) blanks.push(['winners', 'number of winners']);
    const one = winners === 1;
    const prizes = one ? 'one prize' : `${winners || '[number of winners]'} prizes`;
    const winner = one ? 'the winner' : 'each winner';
    const details = tidy(a.details);

    // When
    const opens = real(a.opens);
    let closes = real(a.closes);
    if (!opens) blanks.push(['opens', 'opening date']);
    if (!closes) blanks.push(['closes', 'closing date']);
    const at = (id, words) => (/^([01]\d|2[0-3]):[0-5]\d/.test(a[id]) ? clock(a[id]) : (blanks.push([id, words]), `[${words}]`));
    const opensAt = at('opensAt', 'opening time');
    const closesAt = at('closesAt', 'closing time');
    if (opens && closes && a.closes + a.closesAt <= a.opens + a.opensAt) {
      fixes.push(['closes', 'The draw closes before it opens. We’ve left the closing date out until that’s fixed.']);
      closes = null;
    } else if (closes && today && a.closes < today) {
      check('That closing date has passed', 'That’s fine if you’re here for the winner’s message or the record sheet. For a new draw, choose a date to come.');
    }
    const opening = `${opensAt} on ${opens ? day(opens) : '[opening date]'}`;
    const closing = `${closesAt} on ${closes ? day(closes) : '[closing date]'}`;
    const by = (days) => (closes ? `by ${day(add(closes, days))}` : `within ${count(days, 'day')} of the closing date`);
    const told = Number(a.told);
    const reply = Number(a.reply);
    const arrives = Number(a.arrives);
    const deleted = closes ? `by ${day(add(closes, 0, Number(a.keep)))}` : `within ${count(Number(a.keep), 'month')} of the closing date`;

    // Who can enter
    const age = a.limit === 'none' ? a.age : '18';
    const ages = {
      18: 'You must be 18 or over.',
      16: 'You must be 16 or over. If you’re 16 or 17, you need a parent or guardian’s permission.',
      any: 'You can be any age. If you’re under 18, you need a parent or guardian’s permission.',
    }[age];
    const area = PLACES[a.place] || (() => {
      const words = say('area', 'where people have to live');
      return [`Entry is open to people who live here: ${words}.`, `${words} only`];
    })();

    // How
    const [ourPost, app] = PLATFORMS[a.platform] || (() => {
      const words = say('app', 'the app or site');
      return [`our post on ${words}`, words];
    })();
    const comments = tidy(a.says) && `: ${tidy(a.says)}`;
    const step = tidy(a.step);
    const stepsFor = (post) => {
      const list = [
        a.like && `Like ${post}`,
        a.comment && `Comment on ${post}${comments}`,
        a.follow && 'Follow our account',
        a.tag && `Tag a friend in ${a.comment ? 'your' : 'a'} comment`,
        a.share && `Share ${post} to your story`,
        step && capital(step),
      ].filter(Boolean);
      return list.length ? list : ['[how to enter]'];
    };
    const steps = stepsFor(ourPost);
    if (steps[0] === '[how to enter]') blanks.push(['like', 'how to enter']);
    const extra = a.bonus ? say('bonusFor', 'what earns an extra entry') : '';
    // Nobody can like or follow twice, so only comments can be extra entries.
    const many = a.entries === 'many' && a.comment;
    const each = !many
      ? `One entry for each person${extra ? `, plus extra entries for this: ${extra}` : ''}.`
      : `You can enter as many times as you like. Do every step once. After that, each extra comment counts as another entry.${extra ? ` You can also get extra entries for this: ${extra}.` : ''}`;
    const full = say('full', 'where people can read these terms');
    const notice = say('privacy', 'where your privacy notice is');
    const how = TELLS[a.tells === 'both' && !a.comment ? 'message' : a.tells];
    const picked = a.pick === 'computer'
      ? `picked at random by a computer`
      : `picked at random, with an independent person picking or watching`;
    const sending = {
      post: `We’ll post the prize to ${winner} so that it arrives ${by(arrives)}. There’s nothing to pay for delivery.`,
      collect: `The prize will be ready for ${winner} to collect from us ${by(arrives)}.`,
      email: `We’ll email the prize to ${winner} ${by(arrives)}.`,
    }[a.delivery];
    const onFacebook = a.platform === 'facebook' || a.platform === 'meta';
    const released = { facebook: 'Facebook and its owner, Meta,', meta: 'Instagram, Facebook and their owner, Meta,' }[a.platform] || app;
    const linked = `This draw isn’t sponsored, endorsed or run by ${app}, or associated with ${app} in any way.`;

    const terms = [
      { title: 'Who runs it', text: [`This free prize draw is run by ${name}, ${address}. If you have a question, contact us: ${contact}.`], rules: [cap('8.17.9')] },
      { title: 'How to enter', text: ['Entry is free. You don’t have to buy anything.', `To enter, do ${steps.length > 1 ? 'all of these' : 'this'} before the draw closes:`], steps, rules: [cap('8.17.1'), SOURCES.free] },
      { title: 'How many times you can enter', text: [each + (many || extra ? '' : ' More comments or more accounts won’t give you a better chance.')], rules: [cap('8.28.1')] },
      { title: 'Opening and closing dates', text: [`The draw opens at ${opening} and closes at ${closing}, UK time. We won’t count entries made after that.`, 'We won’t change the closing date unless something outside our control means we have to, and only if it’s fair to everyone who has already entered.'], rules: [cap('8.17.3'), cap('8.17.4')] },
      { title: 'Who can enter', text: [`${ages}${a.limit === 'none' ? '' : ` ${capital(winner)} must show proof that they’re ${age} or over.`} ${area[0]}`, 'People who work for us, and their close family, can’t enter.'], rules: [cap('8.17.7'), ...(a.limit === 'none' ? [] : [cap('8.27')])] },
      {
        title: one ? 'The prize' : 'The prizes',
        text: [
          one ? `There’s ${prizes}: ${prize}${worth}.` : `There are ${prizes}, one for each winner. Each prize is ${prize}${worth}.`,
          ...(details ? [capital(details) + (/[!?)]$/.test(details) ? '' : '.')] : []),
          'You can’t swap the prize for cash. If something outside our control means we can’t give this prize, we’ll give one of the same value or more.',
        ],
        rules: [cap('8.17.6'), cap('8.28.2'), cap('8.15.1')],
      },
      {
        title: one ? 'How we pick the winner' : 'How we pick the winners',
        text: [`After the draw closes, we’ll list every valid entry. ${one ? 'The winner' : 'Each winner'} will be picked at random ${a.pick === 'computer' ? 'by a computer program' : 'by someone independent of us, or by us while they watch'}.${extra ? ' Extra entries go in the draw in the same way.' : ''} We’ll keep a record of the draw.`],
        rules: [cap('8.24')],
      },
      {
        title: one ? 'How we tell the winner' : 'How we tell the winners',
        text: [
          `We’ll contact ${winner} ${how} ${by(told)}, and try more than once. They’ll have ${count(reply, 'day')} from our first message to reply.`,
          'If they don’t reply in time, or they haven’t followed these terms, we’ll pick someone else in the same way. We’ll never ask you to pay to claim a prize.',
        ],
        rules: [cap('8.28.4'), cap('8.27'), cap('8.21.1')],
      },
      { title: 'When the prize arrives', text: [`${sending} If we have to pick someone else, we’ll give them a new date when we tell them.`], rules: [cap('8.15.1'), cap('8.28.3')] },
      {
        title: one ? 'The winner’s name' : 'The winners’ names',
        text: [
          a.who === 'publish' ? `After the draw, we’ll publish the surname and county of ${winner} on ${app.replace(' or ', ' and ')}.` : `After the draw, we’ll give the surname and county of ${winner} to anyone who asks us.`,
          'If you don’t want us to share yours, or want us to share less, tell us when you enter or at any time before we do. If the Advertising Standards Authority asks, we still have to tell it who won. We won’t use your name or picture in any other advert unless you agree.',
        ],
        rules: [cap('8.28.5'), cap('8.28.9')],
      },
      { title: 'Your details', text: [`We’ll use your details only to run this draw and show that it was fair. We won’t add you to a mailing list. We’ll delete our own copies ${deleted}. Our privacy notice tells you more, including your rights and how to complain: ${notice}.`], rules: [SOURCES.privacy] },
      {
        title: 'About ' + app,
        text: [`${linked} By entering, you release ${released} from any responsibility for it.`],
        rules: [...(/instagram|meta/.test(a.platform) ? [SOURCES.instagram] : []), ...(onFacebook ? [SOURCES.facebook] : [])],
        note: onFacebook ? 'We couldn’t open Facebook’s own page, so we used a guide that quotes it.' : a.platform === 'instagram' ? '' : `Read the promotion rules for ${app} too. We haven’t checked those.`,
      },
      { title: 'These terms', text: [`You can read or save these terms until the draw is over and every prize has been given out. They’re here: ${full}.`], rules: [cap('8.28')] },
    ];

    const young = age === '18' ? '' : ' Under 18? Get a parent or guardian’s permission first.';
    const who = `${age === 'any' ? 'All ages' : age + ' or over'}, ${area[1]}.${young}`;
    const soon = reply < 14 ? ` You’ll have ${count(reply, 'day')} to reply.` : '';
    const late = arrives > 30 ? ` ${capital(winner)} will get the prize ${by(arrives)}.` : '';
    const win = one ? `Win ${prize}${worth}` : `Win ${prize}${worth}. ${winners || '[number of winners]'} to give away`;
    const post = [
      `${win}. It’s free to enter.`,
      ['To enter:', ...stepsFor('this post').map((words, i) => `${i + 1}. ${words}`)].join('\n'),
      ...(details ? [`About the prize: ${details}.`] : []),
      `Opens at ${opening}. Closes at ${closing}, UK time.`,
      `${who} Not open to our staff or their families. ${each}`,
      `${one ? 'One winner' : `${winners || '[number of winners]'} winners`}, ${picked}. We’ll contact ${winner} ${how} ${by(told)}.${soon}${late}`,
      `Run by ${name}, ${address}. Full terms: ${full}. Not linked to ${app}.`,
    ];
    const story = [
      `${win}. Free to enter. Closes at ${closing}.`,
      `How to enter: go to ${ourPost} and follow the steps there. ${who}`,
      `${one ? 'One winner' : `${winners || '[number of winners]'} winners`}, picked at random. Run by ${name}. Full terms: ${full}. Not linked to ${app}.`,
    ];
    const needs = { post: 'your full name and the address to post it to', collect: 'your full name and a day you could collect it', email: 'your full name and the email address to send it to' }[a.delivery];
    const message = [
      'Hello [winner’s name],',
      `Congratulations, you’ve won our free prize draw, which closed ${closes ? `on ${day(closes)}` : 'on [closing date]'}. Your prize is ${prize}${worth}.`,
      `To claim it, please reply within ${count(reply, 'day')} of this message with ${needs}. ${{ post: 'We’ll post it to arrive', collect: 'It’ll be ready', email: 'We’ll email it' }[a.delivery]} ${by(arrives)}. If we don’t hear from you in time, we’ll pick someone else.`,
      ...(age === '18' ? [] : ['If you’re under 18, please ask your parent or guardian to reply to us for you.']),
      ...(a.limit === 'none' ? [] : ['You must be 18 or over to have this prize, so we’ll need to see proof of your age.']),
      `As our terms say, we’ll ${a.who === 'publish' ? `publish your surname and county on ${app.replace(' or ', ' and ')}` : 'give your surname and county to anyone who asks who won'}. If you’d rather we didn’t, tell us when you reply.`,
      'You don’t have to pay anything, and we’ll never ask for your card or bank details.',
      `${name}\n${contact}`,
    ];
    const line = '';
    const record = {
      facts: [
        ['Run by', `${name}, ${address}`],
        ['Prize', `${capital(prize)}${worth}${one ? '' : `, for each of ${winners || '[number of winners]'} winners`}`],
        ['Open', `${opening} to ${closing}`],
        ['How people entered', steps.join('. ')],
        ['Entries listed by, and when', line],
        ['Number of valid entries', line],
        ...(extra ? [['Number of extra entries', line]] : []),
        ['Entries left out, and why', line],
        ['Date and time of the draw', line],
        ['Who ran the draw', line],
        ['Method', a.pick === 'computer' ? 'Random computer pick' : 'Random pick by, or watched by, an independent person'],
        ...(a.pick === 'computer'
          ? [['Program used, and where its proof is saved', line]]
          : [['Independent person, and how they’re independent', line], ['Their signature', line]]),
        ['Winner’s name published or given to', line],
        [`Entrants’ details to delete ${deleted}`, 'Done on:'],
      ],
      // A spare row, for when somebody doesn't reply and another winner is picked.
      winners: Math.min(winners || 1, 20) + 1,
      more: winners > 20,
    };

    // Things to think about. None of them stops the terms being made.
    const typedIn = [tidy(a.says), step, extra, details];
    const asked = typedIn.find((words) => costs(words) || /\btickets?\b/i.test(words));
    if (asked) check('Is it still free?', `You’ve written “${asked}”. If anyone has to pay or buy something to enter or to claim the prize, it isn’t a free draw, and these terms won’t do.`, 'free');
    const judged = typedIn.find((words) => /\b(best|\w+iest|cutest|favou?rite|correct|right|closest|nearest|most|first)\b.*(?<!\b(to|could) )\bwins?\b/i.test(words));
    if (judged) check('Is it still picked at random?', `You’ve written “${judged}”. These terms pick the winner at random, so nobody can win for being the best, right or first. Take that out. If you want to judge the entries, choose “The best entry or the right answer wins” at the top.`, 'skill');
    const reviewed = [tidy(a.says), step, extra].find((words) => /\b(reviews?|trustpilot|rate us|(five|5)[ -]stars?)\b/i.test(words));
    if (reviewed) check('Don’t reward a review', `You’ve written “${reviewed}”. Google bans businesses from offering anything in return for a review, and a chance to win counts. Leave this out. Other review sites have their own rules.`, 'reviews');
    // Subscribing to a channel isn't a mailing list.
    const listed = [step, extra].find((words) => /mailing list|newsletter|e-?mail list|sign(ing)?[ -]up|subscri(be|bing|ption)/i.test(words.replace(/\bsubscri\w+\b(?=.*\b(youtube|twitch|channel|podcast)\b)/gi, '')));
    if (listed) check('Is that a mailing list?', `You’ve written “${listed}”. Your terms say you won’t add people to a mailing list. If this step does, take it out, or ask for marketing permission separately and change the terms.`, 'marketing');
    const passed = [tidy(a.says), step, extra].some((words) => /\b(tag(ging)?|repost(ing)?|shar(e|ing) (this|it|our|the post|to|on))\b/i.test(words));
    if (onFacebook && (a.tag || a.share || passed)) check('Facebook doesn’t allow tagging or sharing to enter', 'Its rules say a promotion can’t make people tag others, share or repost, or reward them for it. Leave this out.', 'facebook');
    if (a.share && !onFacebook) check('Sharing to a story is hard to check', 'You can’t see a story shared from a private account, so you can’t count every entry. The ASA says not to use a way of entering that you can’t track. In 2021 it ruled against a draw that gave extra entries for this.', 'social');
    if (a.tag && !onFacebook) check('Tagging a friend', `Only ask for it if you can check it for every entry.${a.platform === 'instagram' ? ' Instagram says not to encourage people to tag things inaccurately, so never ask people to tag someone who isn’t in a picture.' : ''}`, 'social', ...(a.platform === 'instagram' ? ['instagram'] : []));
    if (a.bonus) check('Extra entries have to count', 'You must be able to show that each extra entry really went into the draw. In 2021 the ASA ruled against two draws where the promoter couldn’t.', 'social');
    if (a.follow || (a.like && !a.comment)) check('Can you list everyone?', `Before you start, check you can see every ${[a.follow && 'follow', a.like && 'like'].filter(Boolean).join(' and ')}. You need a full list of entries to pick from, and comments are easier to list.`, 'social');
    if (a.platform === 'meta') check('Two places, one list', 'Put the entries from both posts into one list before you pick, so everyone has the same chance.', 'draws');
    if (arrives > 30) check('That’s a long wait for the prize', 'Prizes should normally be given within 30 days of the closing date. If yours can’t be, people must be told the date before they enter. We’ve put it in the terms and the post.', 'draws');
    if (told + reply > arrives) check('The dates are tight', `A winner could take until ${closes ? day(add(closes, told + reply)) : `${told + reply} days after the closing date`} to reply, which is after the prize is due. Give them less time to reply, or a later date for the prize.`);
    if (closes ? add(closes, 0, Number(a.keep)) <= add(closes, arrives) : Number(a.keep) * 30 <= arrives) check('You’d delete their details too soon', `You’d delete people’s details ${deleted}, and the prize is due ${by(arrives)}. Keep them for longer, or give the prize sooner.`);
    if (a.tells === 'email' || a.tells === 'phone') check(`How will you get their ${a.tells === 'email' ? 'email address' : 'phone number'}?`, 'Your steps have to collect it in private. Never ask people to put it in a comment.');
    if (reply < 7) check('That’s not long to reply', 'People go on holiday and miss messages. We’ve put the time limit in the post, because leaving out a short one could mislead people.', 'conditions');
    if (age !== '18') check('Under-18s can enter', `The advertising rules count under-16s as children and ask for special care. The prize has to suit them, and the closing date must be easy to see. Check ${app}’s own minimum age too. Don’t share a child’s name without a parent’s agreement.`, 'children');
    if (a.limit === 'alcohol') check('Alcohol as a prize', 'We’ve set the age to 18 or over. Make sure an adult receives it, by handing it over in person or checking age on delivery, and don’t give so much that it encourages heavy drinking. If you don’t have an alcohol licence, ask your council first.', 'alcohol');
    if (a.limit === 'other') check('A prize with an age limit', 'We’ve set the age to 18 or over. Check the law on advertising it and giving it away before you start, because some products have extra rules.', 'children');
    if (a.who === 'publish') check('Sharing the winner’s name', 'Surname and county are usually enough. Leave the name out if the winner says no, and never post their address or phone number.', 'draws');
    if (/^(uk|ni|local)$/.test(a.place) || /northern ireland|\bBT\d{1,2}\b/i.test(tidy(a.address) + ' ' + tidy(a.area))) check('Northern Ireland has its own gambling law', 'The Gambling Commission’s page covers Great Britain. Northern Ireland has its own law. Since 27 April 2022 its ban on prize competitions hasn’t covered ones that are free to enter. If anyone has to pay, ask a solicitor first.', 'ni');
    if (a.place === 'other') check('Other countries have their own rules', 'Each one has its own law on prize draws. Ask a solicitor who knows it, or keep your draw to the UK.');
    if (amount * Math.max(winners, 1) >= BIG) check('That’s a big prize', `Have a solicitor read your terms before you start. We say this from £${BIG.toLocaleString('en-GB')} in total, which is our own figure and not a rule.`);

    return { blanks, fixes, checks, terms, post, story, message, record };
  };

  const plain = {
    terms: ({ terms }) => ['Terms for our free prize draw', ...terms.map(({ title, text, steps = [] }, i) => [`${i + 1}. ${title}`, ...text, ...steps.map((words) => '- ' + words)].join('\n'))].join('\n\n'),
    post: ({ post }) => post.join('\n\n'),
    story: ({ story }) => story.join('\n\n'),
    message: ({ message }) => message.join('\n\n'),
  };

  // The results as [tag, attributes, ...what's inside], drawn as HTML by the
  // build and as elements by the browser. Words in brackets are still to fill in.
  const words = (text) => text.split(/(\[[^[\]]+\])/).filter(Boolean).map((part) => (/^\[.+\]$/.test(part) ? ['mark', {}, part] : part));
  const p = (text) => ['p', {}, ...words(text)];
  const links = (sources) => sources.flatMap(([label, href], i) => [...(i ? [', '] : []), ['a', { href }, label]]);
  const views = {
    terms: ({ terms }) => terms.map(({ title, text, steps, rules, note }) => ['li', {},
      ['div', {}, ['h4', {}, title], ...text.map(p), ...(steps ? [['ul', {}, ...steps.map((step) => ['li', {}, ...words(step)])]] : [])],
      ['p', { class: 'rule' }, ...(rules.length ? [['b', {}, 'Why it’s here'], ...links(rules), `. Checked ${CHECKED}.`] : []), ...(note ? [' ' + note] : [])],
    ]),
    post: ({ post }) => post.map(p),
    story: ({ story }) => story.map((text, i) => ['li', {}, ['b', {}, `Story ${i + 1}`], p(text)]),
    message: ({ message }) => message.map(p),
    record: ({ record }) => [
      ['table', { class: 'facts' }, ['caption', {}, 'The draw'], ['tbody', {}, ...record.facts.map(([label, value]) => ['tr', {}, ['th', { scope: 'row' }, label], ['td', {}, ...words(value)]])]],
      ['table', { class: 'won' }, ['caption', {}, 'The winners, with a spare row in case someone doesn’t reply'],
        ['thead', {}, ['tr', {}, ...['Name and county', 'Username', 'First message', 'Second try', 'Replied', 'Prize sent'].map((label) => ['th', { scope: 'col' }, label])]],
        ['tbody', {}, ...Array.from({ length: record.winners }, () => ['tr', {}, ...Array.from({ length: 6 }, () => ['td', {}])])]],
      ...(record.more ? [p('There are more winners than rows. Print this sheet again for the rest.')] : []),
    ],
    checks: ({ checks }) => checks.map(({ title, text, sources }) => ['li', {}, ['b', {}, title], ' ' + text + ' ', ...links(sources.map((key) => SOURCES[key])), ...(sources.length ? ['.'] : [])]),
  };

  if (typeof module === 'object') {
    module.exports = { CAP, CHECKED, SOURCES, START, make, plain, views };
    return;
  }

  const get = (id) => document.getElementById(id);
  const form = get('questions-to-answer');
  const fields = form.querySelectorAll('input,select');
  const draw = (node) => {
    if (typeof node === 'string') return document.createTextNode(node);
    const [tag, attributes, ...kids] = node;
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    element.append(...kids.map(draw));
    return element;
  };
  const fill = (id, nodes) => get(id).replaceChildren(...nodes.map(draw));
  const today = () => {
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  };
  const iso = (date) => date.toISOString().slice(0, 10);
  let result;

  const show = () => {
    const answers = {};
    for (const field of fields) {
      if (field.type === 'radio' ? field.checked : true) answers[field.name] = field.type === 'checkbox' ? field.checked : field.value;
    }
    for (const part of form.querySelectorAll('[data-when]')) {
      const [name, value] = part.dataset.when.split('=');
      part.hidden = value ? !value.split(' ').includes(answers[name]) : !answers[name];
    }
    result = make(answers, iso(today()));
    const { stop, blanks = [], fixes = [], checks = [] } = result;
    form.classList.toggle('stopped', answers.kind !== 'free');
    for (const part of document.querySelectorAll('.made')) part.hidden = Boolean(stop);
    get('stop').hidden = !stop;
    if (stop) fill('stop', [['h3', {}, stop.title], ['p', {}, stop.text], ['ul', {}, ...stop.sources.map((key) => ['li', {}, ['a', { href: SOURCES[key][1] }, SOURCES[key][0]]])]]);
    for (const field of fields) {
      const wrong = fixes.find(([id]) => id === field.id);
      const note = get(field.id + '-wrong');
      if (!note) continue;
      field.setAttribute('aria-invalid', Boolean(wrong));
      note.textContent = wrong ? wrong[1] : '';
    }
    const left = blanks.length + fixes.length;
    const said = stop ? stop.title + '.'
      : [left ? `${count(left, 'thing')} still to fill in.` : 'Everything’s filled in.', checks.length && `${count(checks.length, 'thing')} to think about.`].filter(Boolean).join(' ');
    // Said out loud, so only when it changes.
    if (get('summary').textContent !== said) get('summary').textContent = said;
    get('to-fill').hidden = !left;
    get('to-think').hidden = !checks.length;
    fill('blanks', [...fixes, ...blanks].map(([id, label]) => ['li', {}, ['a', { href: '#' + id }, id === 'like' ? 'How to enter' : fixes.some(([wrong, why]) => wrong === id && why === label) ? label : capital(label)]]));
    if (stop) return;
    for (const id of Object.keys(views)) fill(id, views[id](result));
  };

  // A draw that opens tomorrow and closes two weeks later, unless they've chosen.
  for (const [id, days] of [['opens', 1], ['closes', 15]]) if (!get(id).value) get(id).value = iso(add(today(), days));
  for (const part of document.querySelectorAll('.working')) part.hidden = false;
  form.addEventListener('input', show);
  form.addEventListener('change', show);
  form.addEventListener('submit', (event) => event.preventDefault());
  get('blanks').addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (!link) return;
    event.preventDefault();
    get(link.hash.slice(1)).focus();
  });
  for (const button of document.querySelectorAll('[data-copy]')) {
    button.onclick = async () => {
      const text = get(button.dataset.copy);
      const status = button.parentElement.querySelector('[role=status]');
      const empty = text.querySelector('mark');
      status.textContent = '';
      try {
        await navigator.clipboard.writeText(plain[button.dataset.copy](result));
        status.textContent = empty ? 'Copied. Fill in the words in [brackets] before you use it.' : 'Copied.';
      } catch {
        text.focus();
        getSelection().selectAllChildren(text);
        status.textContent = 'Copy the selected text using your device’s Copy command.';
      }
    };
  }
  for (const button of document.querySelectorAll('[data-print]')) {
    button.onclick = () => {
      document.body.dataset.printing = button.dataset.print;
      print();
    };
  }
  addEventListener('afterprint', () => { delete document.body.dataset.printing; });
  show();
})();
