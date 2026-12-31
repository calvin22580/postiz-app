// OURS (2026-12-24): three more free guides under /guides/: getting a Google
// review link, replying to reviews or getting one removed, and QR codes for a
// Page or profile. The rules at the top of basics.mjs apply here too.
// The Google steps and rules come from Google's own help pages, and the UK rules
// from the Competition and Markets Authority. Kanosena doesn't read reviews or
// post to Google, so the pages say so.
import { BASICS_PATH, SCHEDULE_PATH, answers, faq, hero, sourceList, steps, table } from './basics.mjs';
import { PAGE_PATH } from './howtos.mjs';

export const REVIEWS_CHECKED = '24/12/2026';
export const REVIEW_LINK_PATH = BASICS_PATH + 'google-review-link/';
export const REPLY_PATH = BASICS_PATH + 'reply-to-google-reviews/';
export const QR_PATH = BASICS_PATH + 'facebook-and-instagram-qr-codes/';

// Cards on the guides hub, after the ones in facebook.mjs.
export const reviewGuides = [
  { path: REVIEW_LINK_PATH, name: 'How to get your Google review link', short: 'Find the link and QR code, ask in words you can copy, and stay inside Google’s rules and UK law.' },
  { path: REPLY_PATH, name: 'How to reply to Google reviews', short: 'What to write to happy and unhappy customers, and how to report a review that breaks the rules.' },
  { path: QR_PATH, name: 'QR codes for Facebook and Instagram', short: 'Make a free code and a sign to print. No account, and it won’t expire.' },
];

const HELP = 'https://support.google.com/';
const SOURCES = {
  link: ['Review links and QR codes (Google)', HELP + 'business/answer/16816815?hl=en-GB'],
  tips: ['Tips for getting reviews (Google)', HELP + 'business/answer/3474122?hl=en-GB'],
  policy: ['What Google bans in reviews (Google)', HELP + 'contributionpolicy/answer/7400114?hl=en'],
  manage: ['Reading and replying to reviews (Google)', HELP + 'business/answer/3474050?hl=en-GB'],
  report: ['Reporting a review (Google)', HELP + 'business/answer/4596773?hl=en-GB'],
  extortion: ['Review extortion scams (Google)', HELP + 'business/answer/16404809?hl=en-GB'],
  own: ['Changing or deleting your own review (Google)', HELP + 'maps/answer/6230175?hl=en-GB&co=GENIE.Platform%3DDesktop'],
  chrome: ['QR codes in Chrome (Google)', HELP + 'chrome/answer/10051760?hl=en'],
  cma: ['Fake reviews guidance (CMA, April 2025)', 'https://www.gov.uk/government/publications/fake-reviews-cma208'],
  fines: ['How big a fine can be (CMA)', 'https://www.gov.uk/government/publications/how-the-cma-uses-its-direct-consumer-enforcement-powers/how-the-cma-uses-its-direct-consumer-enforcement-powers'],
  marketing: ['Marketing by email and text (ICO)', 'https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guide-to-pecr/electronic-and-telephone-marketing/electronic-mail-marketing/'],
  cases: ['Cases about reviews (CMA, March 2026)', 'https://www.gov.uk/government/news/fake-and-misleading-reviews-5-businesses-under-cma-investigation'],
  apaya: ['Facebook’s own QR codes (Apaya, July 2026)', 'https://apaya.com/blog/facebook-page-qr-code'],
  bullock: ['Facebook’s own QR codes (Lilach Bullock, undated, read December 2026)', 'https://www.lilachbullock.com/does-a-facebook-page-come-with-a-qr-code/'],
  wiremo: ['Getting the link on a phone (Wiremo, 30/11/2026)', 'https://wiremo.co/blog/how-to-get-your-google-review-link'],
  missing: ['Missing reviews (Google)', HELP + 'business/answer/10313341'],
  socialChamp: ['Instagram’s QR code (Social Champ, November 2026)', 'https://www.socialchamp.com/blog/qr-code-for-instagram/'],
};

const small = `Steps checked on ${REVIEWS_CHECKED}. Menus move, so the words on your screen may differ a little.`;

function linkPage(esc) {
  return {
    path: REVIEW_LINK_PATH,
    name: 'How to get your Google review link',
    title: 'Google review link and QR code: how to get yours',
    description: 'Find your Google review link and QR code, copy a message that asks customers for a review, and see what Google and UK law don’t allow.',
    heroContent: `${hero(esc, {
      h1Html: 'How to get your <span class="hl">Google review link</span>',
      lede: 'On a computer, open your Business Profile, choose Read reviews, then Get more reviews. Copy the link, or save the QR code. Send it to every customer, not only the happy ones, and don’t offer anything in return.',
      ctas: `<a class="btn btn-butter" href="#steps">Show me the steps</a>
        <a class="btn btn-ghost" href="#ask">Words to copy</a>`,
      small,
    })}`,
    panel: answers(esc, [
      ['The link', 'Free from Google', 'You don’t need a paid tool'],
      ['The QR code', 'On a computer only', 'Google’s phone version can’t make one'],
      ['A discount for a review', 'Not allowed', 'Google bans it, even if the review says so'],
    ]),
    body: `<section id="steps">
    <div class="wrap">
      <div class="section-head">
        <h2>Get the <span class="hl">link and code</span></h2>
        <p>You need to be signed in to the Google account that looks after your Business Profile.</p>
      </div>
      ${steps(esc, [
        ['Open your profile', 'Go to business.google.com on a computer and pick your business.'],
        ['Choose Get more reviews', 'Select Read reviews, then Get more reviews. It has a share icon.'],
        ['Copy or save', 'Select Copy for the link. For the QR code, right-click it and choose Save image as.'],
      ])}
      <p class="guide-link">Try the link on your own phone before you send it, and check the right business opens. Customers need a Google account to leave a review.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.link, SOURCES.tips])}.</p>
    </div>
  </section>

  <section id="ask">
    <div class="wrap">
      <div class="section-head">
        <h2>How to <span class="hl">ask</span></h2>
        <p>Ask soon after the job, while it’s fresh. Change the words in brackets and keep it short.</p>
      </div>
      ${table(esc, 'Messages that ask for a review', ['Where', 'You could write'], [
        ['Text or WhatsApp', 'Hi [name], thanks for having us round to [the job]. If you have a minute, would you leave us an honest review on Google? It helps other people decide. [link] Thanks, [your name]'],
        ['Email', 'Hi [name], I hope you’re happy with [the job]. If anything isn’t right, reply here and I’ll look into it. Either way, we’d be glad of an honest review: [link]'],
        ['Receipt or invoice', 'How did we do? Leave us a review on Google: [link]'],
        ['Sign by the till', 'Tell others how we did. Scan to review us on Google.'],
      ], ' stacked')}
      <p class="guide-link">Want the sign? <a href="${QR_PATH}#make">Paste your review link here</a> and print one with your business name on it.</p>
      <p class="fine">Keep it to recent customers, leave out offers and adverts, and stop if they ask. If your message sells anything as well, the rules on ${sourceList(esc, [SOURCES.marketing])} apply.</p>
    </div>
  </section>

  <section id="rules">
    <div class="wrap">
      <div class="section-head">
        <h2>What you <span class="hl">can’t do</span></h2>
        <p>Google can take reviews down for these. Some of them also break UK law, which bans fake reviews and hidden rewards.</p>
      </div>
      ${table(esc, 'Ways of asking for reviews that break the rules', ['Don’t', 'Why', 'Do this instead'], [
        ['Offer money off, a gift or a free coffee', 'Google bans any reward for a review, or for changing or removing one', 'Ask, and say thank you'],
        ['Ask only the customers you know are happy', 'Google bans it. The UK regulator calls it cherry-picking', 'Send the same message to everyone'],
        ['Put people off leaving a bad review', 'Google bans it. UK law also bans misleading people by hiding bad reviews', 'Give an easy way to complain as well'],
        ['Write your own, or ask staff to', 'Google bans both. Writing your own is a fake review, and UK guidance says a review you ask staff for can break the law if it doesn’t say so', 'Leave it to customers'],
        ['Stand over someone while they do it', 'Google says not to require or press for reviews on the premises', 'Let them take the link away'],
      ], ' stacked')}
      <p class="guide-link">The Competition and Markets Authority can fine a business up to £300,000 for breaking consumer law, or 10% of its worldwide turnover if that’s more. In March 2026 it started investigating five businesses over reviews. We found no decisions when we checked in December 2026.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.link, SOURCES.policy, SOURCES.cma, SOURCES.fines, SOURCES.cases])}. This is a summary, not legal advice.</p>
    </div>
  </section>

  <section id="next" class="band butter">
    <div class="wrap split">
      <h2>When they start to arrive</h2>
      <div class="say">
        <p>Reply to the ones where you’ve something to add. Our guide to <a href="${REPLY_PATH}">replying to Google reviews</a> has words for good, bad and mixed ones.</p>
        <p>You can share a review as a post too. Ask the customer first, use their exact words, and pick one that’s typical of what people say. Kanosena doesn’t collect reviews or post to Google, but it can <a href="${SCHEDULE_PATH}">schedule the post</a> for Facebook and Instagram.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Can I get my Google review link on my phone?', 'Usually, yes. In the Google Maps app, tap your profile picture, open your Business Profile, then tap Get more reviews or Ask for reviews. Google’s help page doesn’t cover this, and the names can change, so use a computer if you can’t find it. The QR code can only be made on a computer.'],
    ['Can I give customers a discount for a Google review?', 'No. Google bans rewards for reviews. UK law allows some rewarded reviews if the reward is made clear, but that doesn’t change Google’s rule.'],
    ['Can I ask customers for a five-star review?', 'Ask for an honest one instead. You can invite reviews, but you shouldn’t tell people what to say.'],
    ['Do my customers need Gmail?', 'They need a Google account, but it can use any email address.'],
  ])}
  <div class="wrap"><p class="fine">Finding the link on a phone: ${sourceList(esc, [SOURCES.wiremo])}.</p></div>`,
  };
}

function replyPage(esc) {
  return {
    path: REPLY_PATH,
    name: 'How to reply to Google reviews',
    title: 'How to reply to Google reviews, or get one removed',
    description: 'Reply to good and bad Google reviews with examples you can change, report one that breaks the rules, and appeal if Google says no.',
    heroContent: `${hero(esc, {
      h1Html: 'How to <span class="hl">reply to Google reviews</span>',
      lede: 'Open your Business Profile, choose Read reviews, then Reply beside the review. Keep it short, polite and about what they said. You can’t delete a review, but you can report one that breaks Google’s rules.',
      ctas: `<a class="btn btn-butter" href="#examples">See example replies</a>
        <a class="btn btn-ghost" href="#remove">Get a review removed</a>`,
      small,
    })}`,
    panel: answers(esc, [
      ['Your reply shows', 'In about 10 minutes', 'Google checks it first. It can take up to 30 days'],
      ['A review you don’t like', 'Stays up', 'Unless it breaks Google’s rules'],
      ['If Google says no', 'One appeal', 'So say clearly which rule it breaks'],
    ]),
    body: `<section id="steps">
    <div class="wrap">
      <div class="section-head">
        <h2>Post <span class="hl">a reply</span></h2>
        <p>Your business has to be verified with Google first. Everyone can see your reply, and it shows your business name, not yours.</p>
      </div>
      ${steps(esc, [
        ['Open your reviews', 'Go to business.google.com, pick your business and select Read reviews.'],
        ['Write it', 'Select Reply beside the review, type your answer and select Reply again.'],
        ['Change it if you need to', 'Go back to Read reviews. Under your reply, choose Edit or Delete.'],
      ])}
      <p class="guide-link">Google tells the customer that you’ve replied. They can still change their review afterwards.</p>
      <p class="fine">Source: ${sourceList(esc, [SOURCES.manage])}.</p>
    </div>
  </section>

  <section id="examples">
    <div class="wrap">
      <div class="section-head">
        <h2>What <span class="hl">to write</span></h2>
        <p>Change the words in brackets, and only say what’s true. In health, care, law or money, use the private one every time, so you never confirm that someone’s a client.</p>
      </div>
      ${table(esc, 'Example replies to Google reviews', ['The review', 'You could write', 'Why'], [
        ['Happy, with details', 'Thanks, [first name]. [Team member] will be pleased to hear you liked [the thing they mentioned]. See you next time.', 'It shows you read it'],
        ['Happy, no words', 'Nothing, or: Thank you, we’re glad you came.', 'Google says you don’t need to thank everyone'],
        ['Mixed', 'Thanks for telling us. I’m glad [the good part] went well, and sorry about [the problem]. We’ve [what you’ve really changed].', 'Be exact about the fix, or leave it out'],
        ['Unhappy, and fair', 'I’m sorry, [first name]. [The problem] shouldn’t have happened. Please ring me on [number] so I can put it right. [Your name], [role]', 'Own it, then talk in private'],
        ['Unhappy, and you disagree', 'I’m sorry you were disappointed. I’d like to understand what happened and see what we can do. Please email [address]. [Your name]', 'Calm words are for the next customer who reads it'],
        ['One star, no words', 'I’m sorry you weren’t happy. We’d like to know what went wrong. Please email [address].', 'An offer to help is enough'],
        ['Any, when it’s private', 'Thank you for your feedback. We can’t discuss anything here, but please contact us on [number].', 'It doesn’t say whether they’re a client'],
        ['Not a customer, you think', 'We can’t find a visit or order that matches this. Please contact us on [number] so we can check.', 'Then report it, with the reason'],
      ], ' stacked')}
      <p class="fine">Based on ${sourceList(esc, [SOURCES.tips])}. The examples are ours.</p>
    </div>
  </section>

  <section id="avoid">
    <div class="wrap">
      <div class="section-head">
        <h2>What to <span class="hl">leave out</span></h2>
        <p>Write it, wait an hour, then read it as if you were a new customer.</p>
      </div>
      <ul class="helps">
        <li><b>Anything private</b><span>No addresses, bills or appointments. In health, care, law or money, don’t even confirm that they’re a client.</span></li>
        <li><b>A row</b><span>Don’t get personal, however unfair it feels. Move it to the phone or email.</span></li>
        <li><b>An offer</b><span>Google asks you not to put deals in replies. Paying someone to change or remove a review is banned.</span></li>
        <li><b>The same line every time</b><span>If you’ve nothing to add, it’s fine not to reply.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.tips, SOURCES.link])}.</p>
    </div>
  </section>

  <section id="remove">
    <div class="wrap">
      <div class="section-head">
        <h2>Get a review <span class="hl">removed</span></h2>
        <p>Google won’t take one down because it’s harsh or you disagree with it. It has to break the rules: spam, abuse, a conflict of interest, or a review that isn’t about a real experience of your business.</p>
      </div>
      ${steps(esc, [
        ['Report it', 'In Read reviews, select Report beside the review. Choose the closest reason and send it. Checking usually takes several days.'],
        ['Check what happened', 'Open Google’s Reviews Management Tool. It shows whether a decision is pending or no rule was broken. After an appeal, it can say Escalated, which means Google will email you its final decision.'],
        ['Appeal once', 'If Google leaves it up, choose Appeal eligible reviews in the same tool. You can pick up to 10 at a time, and you get one appeal for each.'],
      ])}
      <p class="guide-link">While you wait, post a calm reply. If the review stays up, your side is there beside it.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.report, SOURCES.policy])}. The report page links to the tool.</p>
    </div>
  </section>

  <section id="threats">
    <div class="wrap split">
      <h2>If someone asks for money</h2>
      <div class="say">
        <p>Some scammers post a batch of bad reviews, then ask to be paid to stop. Google’s advice is not to pay and not to get into a conversation.</p>
        <p>Save everything straight away: screenshots with dates, the messages, and links to the reviews. Then send Google its extortion report form, which is linked from the page below.</p>
        <p class="fine">Source: ${sourceList(esc, [SOURCES.extortion])}.</p>
      </div>
    </div>
  </section>

  <section id="next" class="band butter">
    <div class="wrap split">
      <h2>The best answer to a bad review</h2>
      <div class="say">
        <p>More honest ones. Google says a mix of good and bad often looks more trustworthy. Here’s <a href="${REVIEW_LINK_PATH}">how to get your review link</a> and ask everyone for one.</p>
        <p>Kanosena doesn’t read or answer Google reviews. It’s for planning your posts, so you can <a href="/#try">try the calendar demo</a> without signing up if that would help.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Can a business delete a Google review?', 'No. Only Google or the person who wrote it can take it down. You can report a review that breaks Google’s rules.'],
    ['How do I delete a Google review I wrote myself?', 'Open Google Maps, select the menu, then Your contributions, then Reviews. Select More beside the review and choose Delete review.'],
    ['Does the customer see my reply?', 'Yes. Google lets them know, and anyone who opens your profile can read it.'],
    ['Why has a good review disappeared?', 'Google may have removed it for breaking its rules, and it says it won’t restore those. New reviews can also take a few days to show. If you think it’s a mistake, contact Google’s support for Business Profiles.'],
  ])}
  <div class="wrap"><p class="fine">Deleting your own review: ${sourceList(esc, [SOURCES.own])}. When a review disappears: ${sourceList(esc, [SOURCES.missing])}.</p></div>`,
  };
}

function qrPage(esc) {
  return {
    path: QR_PATH,
    name: 'QR codes for Facebook and Instagram',
    title: 'Free QR code for your Facebook Page or Instagram',
    description: 'Make a free QR code for your Facebook Page, Instagram or Google reviews, and print it on a sign. No account needed, and the code doesn’t expire.',
    heroContent: `${hero(esc, {
      h1Html: 'A QR code for your <span class="hl">Facebook Page or Instagram</span>',
      lede: 'Paste your link below to get a code and a sign to print. It’s free, there’s no account, and the code doesn’t expire because it holds your own link. Instagram also has a code in the app, under Share profile.',
      ctas: `<a class="btn btn-butter" href="#make">Make a code</a>
        <a class="btn btn-ghost" href="#own">Use the ones in the apps</a>`,
      small: `Checked on ${REVIEWS_CHECKED}. Your link stays on your device.`,
    })}`,
    panel: answers(esc, [
      ['Print it at least', '2 cm wide', 'Bigger if people stand further back'],
      ['Colours', 'Dark on white', 'With a clear white edge all round'],
      ['Before you print', 'Scan it yourself', 'On an iPhone and an Android if you can'],
    ]),
    body: `<section id="make" class="band butter ph-no-capture">
    <div class="wrap split">
      <div><h2>Make your code and sign</h2>
        <p>Your link isn’t sent to us or saved. The code is drawn on your own device.</p>
        <noscript><p>This needs JavaScript. The other ways below work without it.</p></noscript></div>
      <div class="checker">
        <div class="controls" hidden>
          <p><label for="link">Your link</label><input id="link" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="facebook.com/yourpage" aria-describedby="full made"><span id="full">The full link, not only your name.</span></p>
          <p><label for="words">Words on the sign</label><input id="words" type="text" maxlength="60" value="Scan to find us online"></p>
          <p><label for="business">Your business name</label><input id="business" type="text" maxlength="60" autocomplete="organization"></p>
          <p class="ctas"><button class="btn" id="print" type="button" disabled>Print the sign</button> <button class="btn-line" id="download" type="button" disabled>Download the code</button></p>
          <p id="made" role="status"></p>
        </div>
        <div class="sign">
          <p id="says">Scan to find us online</p>
          <canvas id="code" role="img" aria-label="Your QR code" hidden></canvas>
          <span id="sample">Your code goes here</span>
          <p id="whose"></p>
          <p id="goes"></p>
        </div>
      </div>
    </div>
  </section>

  <section id="link-to-use">
    <div class="wrap">
      <div class="section-head">
        <h2>Find the <span class="hl">right link</span></h2>
        <p>Open the page you want people to land on and copy its address.</p>
      </div>
      ${table(esc, 'Links to use in a QR code', ['For', 'The link', 'Watch out for'], [
        ['Facebook Page', 'facebook.com/ followed by your username', 'Open it while you’re signed out, to check people can see it'],
        ['Instagram', 'instagram.com/ followed by your username', 'If your account is private, people can’t see your posts until you let them follow you'],
        ['Google reviews', 'The one from Get more reviews in your Business Profile', 'Don’t offer a reward for a review'],
        ['Booking page or menu', 'The page on your own website', 'Use a page you can edit, so the code can stay the same'],
      ], ' stacked')}
      <p class="guide-link">No link for reviews yet? See <a href="${REVIEW_LINK_PATH}">how to get your Google review link</a>. No Page yet? Here’s <a href="${PAGE_PATH}">how to set one up</a>.</p>
    </div>
  </section>

  <section id="own">
    <div class="wrap">
      <div class="section-head">
        <h2>Codes the apps <span class="hl">already give you</span></h2>
        <p>These are free too. They carry the app’s own style, so check they still scan well when printed.</p>
      </div>
      ${table(esc, 'Where to find a QR code in each app', ['Where', 'What to open', 'Good to know'], [
        ['Instagram app', 'Your profile, then Share profile', 'You can change the colour, then save it to your photos'],
        ['Instagram on a computer', 'Your profile, the gear, then QR code', 'The button moves. If you can’t find it, use the Chrome way below'],
        ['Facebook Page', 'The share or three-dot menu on your Page, or its settings in Meta Business Suite', 'One guide says every Page has it. Another says only some do, and that it moves'],
        ['Any page in Chrome', 'The three-dot menu, Cast, save and share, then Create QR code', 'Works on a computer for any web page'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.socialChamp, SOURCES.bullock, SOURCES.apaya, SOURCES.chrome])}.</p>
    </div>
  </section>

  <section id="where">
    <div class="wrap">
      <div class="section-head">
        <h2>Where to <span class="hl">put it</span></h2>
        <p>Somewhere people are already waiting, with a reason to scan.</p>
      </div>
      <ul class="helps">
        <li><b>By the till or in the waiting room</b><span>Say what they’ll get: this week’s specials, new stock, late appointments.</span></li>
        <li><b>On the invoice or receipt</b><span>A good place for your review link, because the job’s just finished.</span></li>
        <li><b>On packaging or a thank-you card</b><span>Ask people to show you how they used it.</span></li>
        <li><b>Not on a moving van</b><span>Nobody can scan it safely. Put your name in large letters instead.</span></li>
      </ul>
      <p class="fine">The 2 cm at the top of this page comes from ${sourceList(esc, [SOURCES.socialChamp, SOURCES.bullock])}.</p>
      <p class="guide-link">Always print the name as well, such as @yourname. Some people would rather search than scan. If the sign’s in public, check now and then that nobody has stuck another code over it.</p>
    </div>
  </section>

  <section id="next" class="band butter">
    <div class="wrap split">
      <h2>Give them something to see</h2>
      <div class="say">
        <p>A code only helps if the page behind it is alive. Before you put the sign up, have a few recent posts ready and more on the way.</p>
        <p>Our guide to <a href="${SCHEDULE_PATH}">scheduling Facebook and Instagram posts</a> covers the free ways. Or <a href="/#try">try Kanosena’s calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Do these QR codes expire?', 'Not the ones made here. The code holds your link itself, so it works for as long as the link does. Some paid services send people through their own address, and those codes can stop if you stop paying.'],
    ['What if I change my username?', 'The code will still point to the old address, so make a new one and replace your signs. That’s a good reason to settle on a username before you print.'],
    ['Can I see how many people scanned it?', 'Not with a plain code like this one. Ask new customers how they found you, or watch whether your follower numbers move after the sign goes up.'],
    ['Do people need an app to scan it?', 'Most phones can do it with the camera. The link opens in the Facebook or Instagram app if they have it, or in a browser if not.'],
  ])}`,
  };
}

export const reviewPages = (esc) => [linkPage(esc), replyPage(esc), qrPage(esc)];
