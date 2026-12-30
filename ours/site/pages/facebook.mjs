// OURS (2026-12-24): three more free guides under /guides/, for running a
// Facebook Page: linking Instagram to it, who has access, and changing its name
// or closing it. The rules at the top of basics.mjs apply here too.
// facebook.com/help doesn't let robots read it, so the steps come from guides
// that say when they checked Meta's own. Where those guides disagree, say so.
import { BASICS_PATH, SCHEDULE_PATH, answers, faq, hero, sourceList, steps, table } from './basics.mjs';
import { FIND_PATH, PAGE_PATH } from './howtos.mjs';

export const FACEBOOK_CHECKED = '24/12/2026';
export const LINK_PATH = BASICS_PATH + 'link-instagram-to-a-facebook-page/';
export const ACCESS_PATH = BASICS_PATH + 'facebook-page-access/';
export const NAME_PATH = BASICS_PATH + 'change-a-facebook-page-name/';

// Cards on the guides hub, after the ones in howtos.mjs.
export const facebookGuides = [
  { path: LINK_PATH, name: 'How to link Instagram to a Facebook Page', short: 'Three ways to do it, how to undo it, and what to check when the button won’t work.' },
  { path: ACCESS_PATH, name: 'Who can run your Facebook Page', short: 'Add or remove someone, hand the Page over, and get back in when the person with access has left.' },
  { path: NAME_PATH, name: 'How to change a Facebook Page name', short: 'The steps, the names Facebook refuses, and how to pause or delete a Page.' },
];

const SOURCES = {
  apaya: ['Linking Instagram to a Page (Apaya, July 2026)', 'https://apaya.com/blog/link-instagram-to-facebook-page'],
  socialChamp: ['Linking and unlinking Instagram (Social Champ, December 2026)', 'https://www.socialchamp.com/blog/how-to-link-instagram-to-facebook/'],
  presly: ['Linking Instagram in the app (Presly, October 2026)', 'https://presly.ai/blog/connect-instagram-to-facebook-page'],
  superprofile: ['Professional accounts, from Instagram’s help pages (SuperProfile, December 2026)', 'https://superprofile.bio/guides/instagram-professional-account'],
  sociality: ['Business and creator accounts compared (Sociality.io, July 2026)', 'https://sociality.io/blog/instagram-creator-account/'],
  leadsie: ['Giving Page access (Leadsie, December 2026)', 'https://www.leadsie.com/blog/give-facebook-page-access'],
  relevant: ['Access levels (Relevant Audience, October 2026)', 'https://www.relevantaudience.com/facebook-ads/how-to-add-admin-facebook-page/'],
  cloudspress: ['Adding and removing people (CloudsPress, September 2026)', 'https://www.cloudspress.com/how-to-add-and-remove-admins-on-a-facebook-page-current-page-access-guide/'],
  socialRails: ['Handing over a Page (SocialRails, July 2026)', 'https://socialrails.com/blog/how-to-transfer-facebook-page-ownership'],
  scripe: ['Handing over a Page, from Meta’s help pages (Scripe, December 2026)', 'https://scripe.io/blog/how-to-transfer-ownership-of-facebook-page'],
  webLeveling: ['Lost access to a Page (Web Leveling, September 2026)', 'https://webleveling.com/blog/lost-admin-access-to-business-facebook-page/'],
  boom: ['Changing a Page’s name (Digital Boom, December 2026)', 'https://adigitalboom.com/guides/change-facebook-page-name/'],
  relevantName: ['Page name rules (Relevant Audience, November 2026)', 'https://www.relevantaudience.com/facebook-ads/how-to-change-facebook-page-name/'],
  birdeyeName: ['What happens after a name change (Birdeye, August 2026)', 'https://birdeye.com/blog/how-to-change-name-on-facebook-business-page/'],
  birdeyeAdmin: ['Who can see a Page’s admins (Birdeye, August 2026)', 'https://birdeye.com/blog/how-to-add-admin-to-facebook-page'],
  username: ['Changing a Page’s web address (Lilach Bullock, 2026)', 'https://www.lilachbullock.com/how-to-change-facebook-page-url/'],
  reverb: ['Deleting a Page (Reverb, December 2026)', 'https://reverbico.com/blog/delete-facebook-page/'],
  techBriefly: ['Deleting or pausing a Page (TechBriefly, November 2026)', 'https://techbriefly.com/2026/11/17/delete-facebook-business-page-mobile-desktop/'],
};

const small = `Steps checked against recent guides on ${FACEBOOK_CHECKED}. Meta moves its menus often, so the words on your screen may differ a little.`;

function linkPage(esc, { accountsPath }) {
  return {
    path: LINK_PATH,
    name: 'How to link Instagram to a Facebook Page',
    title: 'How to link Instagram to a Facebook Page',
    description: 'Link a business Instagram account to your Facebook Page on a computer or phone, unlink it again, and fix the reasons it won’t connect.',
    heroContent: `${hero(esc, {
      h1Html: 'How to <span class="hl">link Instagram</span> to a Facebook Page',
      lede: 'On a computer, switch to your Page, open Settings, then Linked accounts. Choose Instagram, then Connect account, and sign in. Your Instagram has to be a professional account first, and you need access to the Page.',
      ctas: `<a class="btn btn-butter" href="#computer">Show me the steps</a>
        <a class="btn btn-ghost" href="#problems">It won’t connect</a>`,
      small,
    })}`,
    panel: answers(esc, [
      ['Your Instagram', 'A professional account', 'Business or creator. It’s free to switch', 'instagram'],
      ['Your Facebook', 'A Page you can manage', 'Not only your own profile', 'facebook'],
      ['The limit', 'One Page each', 'Unlink the old one first'],
    ]),
    body: `<section id="ready">
    <div class="wrap">
      <div class="section-head">
        <h2>First, get Instagram <span class="hl">ready</span></h2>
        <p>Skip this if your profile already has a professional dashboard. Switching makes a private account public and accepts any follow requests that are waiting.</p>
      </div>
      ${steps(esc, [
        ['Open the settings', 'In the Instagram app, go to your profile and tap the menu. Under For professionals, tap Account type and tools.'],
        ['Switch', 'Tap Switch to professional account and pick the category closest to what you do. You can hide it later.'],
        ['Choose Business or Creator', 'Business suits shops, trades and local services. Creator suits people known for their own content. Either can be linked to a Page.'],
      ])}
      <p class="guide-link">One thing to know: a business account only gets music that’s licensed for commercial use, so some songs won’t be there for your reels.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.superprofile, SOURCES.sociality])}.</p>
    </div>
  </section>

  <section id="computer">
    <div class="wrap">
      <div class="section-head">
        <h2>Link them on a <span class="hl">computer</span></h2>
        <p>This is the way we’d start, because it’s clear which Page you’re linking.</p>
      </div>
      ${steps(esc, [
        ['Switch to your Page', 'Sign in to Facebook, click your picture at the top right and choose the Page.'],
        ['Open Linked accounts', 'Go to Settings, then Linked accounts, and choose Instagram. It can also be in the Page’s Professional dashboard.'],
        ['Connect and sign in', 'Click Connect account, sign in to the Instagram account and confirm. Check that the right username shows when you’re done.'],
      ])}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.socialChamp, SOURCES.apaya])}.</p>
    </div>
  </section>

  <section id="phone">
    <div class="wrap">
      <div class="section-head">
        <h2>Two other <span class="hl">ways</span></h2>
        <p>Use one of these if you only have your phone, or if a business portfolio holds your Page.</p>
      </div>
      ${table(esc, 'Other ways to link Instagram to a Facebook Page', ['Where', 'What to open', 'Then'], [
        ['Instagram app', 'Profile, menu, Settings, then Business tools and controls under For professionals', 'Choose the Facebook Page option, tap Connect, pick the Page and confirm'],
        ['Meta Business Suite', 'Settings, then Accounts, then Instagram accounts', 'Add the account and sign in, then assign your Page to it. People often miss that last part'],
      ], ' stacked')}
      <p class="fine">Source: ${sourceList(esc, [SOURCES.apaya])}.</p>
    </div>
  </section>

  <section id="problems">
    <div class="wrap">
      <div class="section-head">
        <h2>If it won’t <span class="hl">connect</span></h2>
        <p>Work down the list. The first two are the likeliest.</p>
      </div>
      <ul class="helps">
        <li><b>Instagram is still a personal account</b><span>The button can be missing or greyed out until you switch.</span></li>
        <li><b>You don’t have enough access</b><span>Being able to post isn’t always enough. Ask the person with full control to <a href="${ACCESS_PATH}">check yours</a>.</span></li>
        <li><b>It’s linked to an old Page</b><span>An Instagram account can only be linked to one Page. Disconnect it there first.</span></li>
        <li><b>You’re signed in as someone else</b><span>Your Page won’t be in the list if you signed in with a different Facebook account.</span></li>
        <li><b>You linked your profile instead</b><span>Accounts Centre often joins Instagram to your own Facebook profile only. Guides differ on whether you can link a Page there, so check that your Page shows as linked.</span></li>
        <li><b>The app is out of date</b><span>Update both apps, or try again on a computer in another browser.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.apaya, SOURCES.presly, SOURCES.socialChamp])}.</p>
    </div>
  </section>

  <section id="unlink">
    <div class="wrap split">
      <h2>How to unlink them</h2>
      <div class="say">
        <p>On a computer, switch to the Page and open Settings, then Linked accounts. Choose Instagram, then Disconnect.</p>
        <p>If your own Facebook profile is joined to Instagram too, that’s separate. In the Instagram app, open Settings, Accounts Centre, then Accounts. Pick the Facebook account and remove it.</p>
        <p>Before you unlink, look for anything waiting to go out. Meta Business Suite and many scheduling tools post to Instagram through the Page, so <a href="${FIND_PATH}">check your scheduled posts</a> first.</p>
        <p class="fine">Source: ${sourceList(esc, [SOURCES.socialChamp])}.</p>
      </div>
    </div>
  </section>

  <section id="next" class="band butter">
    <div class="wrap split">
      <h2>What linking lets you do</h2>
      <div class="say">
        <p>You can plan posts for both in Meta Business Suite, which is free. Our guide to <a href="${SCHEDULE_PATH}">scheduling Facebook and Instagram posts</a> has the steps.</p>
        <p>It’s also what Kanosena needs to post to Instagram for you. See <a href="${accountsPath}">which accounts you can connect</a>, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Do I need a Facebook Page to have a business Instagram?', 'No. Linking a Page is optional. You’ll need one to schedule Instagram posts in Meta Business Suite, and for many scheduling tools, ours included.'],
    ['Can I link one Instagram account to two Pages?', 'No. It can only be linked to one Page at a time. To change it, disconnect the old Page and then connect the new one.'],
    ['Will everything I post on Instagram go on Facebook too?', 'Not unless sharing is turned on. Look for the Facebook switch when you make a post, and check the sharing settings in Accounts Centre.'],
  ])}`,
  };
}

function accessPage(esc) {
  return {
    path: ACCESS_PATH,
    name: 'Who can run your Facebook Page',
    title: 'Facebook Page access: add, remove or change an admin',
    description: 'Give someone access to your Facebook Page, choose what they can do, remove an old admin, hand the Page over or get back in when you’re locked out.',
    heroContent: `${hero(esc, {
      h1Html: 'Add or remove someone on your <span class="hl">Facebook Page</span>',
      lede: 'Switch to your Page and open Settings, then Page setup, then Page access. That’s where you add someone, change what they can do or take their access away. You need full control to do it.',
      ctas: `<a class="btn btn-butter" href="#add">Show me the steps</a>
        <a class="btn btn-ghost" href="#locked-out">I’m locked out</a>`,
      small,
    })}`,
    panel: answers(esc, [
      ['For you and one person you trust', 'Full control', 'It can remove you or delete the Page'],
      ['For staff who post and reply', 'Partial control', 'They can’t change settings or access'],
      ['For a freelancer or agency', 'Task access', 'Only the jobs you pick'],
    ]),
    body: `<section id="levels">
    <div class="wrap">
      <div class="section-head">
        <h2>What each person <span class="hl">can do</span></h2>
        <p>Facebook used to call them admins and editors. An admin is now someone with full control.</p>
      </div>
      ${table(esc, 'Facebook Page access levels', ['Access', 'They can', 'They can’t'], [
        ['Facebook access with full control', 'Do everything, including change settings, add and remove people and delete the Page', 'Nothing is off limits, so be careful who gets it'],
        ['Facebook access with partial control', 'Post, reply to comments and messages, run ads, see results and manage linked accounts', 'Change Page settings, manage access or delete the Page'],
        ['Task access', 'Only what you tick: content, messages, ads or insights. They work in Meta Business Suite or Ads Manager', 'Switch into the Page on Facebook'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.relevant, SOURCES.leadsie, SOURCES.birdeyeAdmin])}.</p>
    </div>
  </section>

  <section id="add">
    <div class="wrap">
      <div class="section-head">
        <h2>Add <span class="hl">someone</span></h2>
        <p>They need their own Facebook account. Never share your password.</p>
      </div>
      ${steps(esc, [
        ['Open Page access', 'Click your picture, choose See all profiles and pick the Page. Open Settings and privacy, Settings, Page setup, then Page access.'],
        ['Choose the kind', 'Click Add new beside Facebook access or Task access. Search for the person by name or email, and check the photo is really them.'],
        ['Send the invitation', 'Leave full control off unless they need it. Click Give access and enter your password. They usually have 30 days to accept, and can’t do anything until they do.'],
      ])}
      <p class="guide-link">If your Page sits in a business portfolio, do it in Meta Business Suite instead. Add the person under Settings, Users, People first. Then open Accounts, Pages, choose your Page and click Assign people. For an agency, choose Assign partner.</p>
      <p class="fine">Source: ${sourceList(esc, [SOURCES.leadsie])}.</p>
    </div>
  </section>

  <section id="remove">
    <div class="wrap">
      <div class="section-head">
        <h2>Change or remove <span class="hl">someone</span></h2>
        <p>Do it the day somebody leaves, or when a freelancer finishes.</p>
      </div>
      ${steps(esc, [
        ['Find their name', 'Open Page access and look under both Facebook access and Task access. Pending invitations are listed there too.'],
        ['Use the options beside it', 'Choose Edit access to change what they can do, or Remove access to take it away.'],
        ['Check the other doors', 'Access to your business portfolio, ad account and Instagram is separate. Look at each one.'],
      ])}
      <p class="guide-link">Can’t remove another person with full control? If you’ve only just been given full control yourself, it can take about a week before Facebook lets you. They may also be asked to approve it. If they don’t answer within 30 days, it may go through anyway.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.leadsie, SOURCES.cloudspress, SOURCES.socialRails, SOURCES.scripe])}. Meta doesn’t publish the exact wait.</p>
    </div>
  </section>

  <section id="hand-over">
    <div class="wrap">
      <div class="section-head">
        <h2>Hand the Page to <span class="hl">a new owner</span></h2>
        <p>There’s no button for it. You add the new person, then the old one leaves.</p>
      </div>
      ${steps(esc, [
        ['Give the new owner full control', 'Add them under Facebook access with full control turned on, and wait until they’ve accepted.'],
        ['Ask them to prove it works', 'They should switch to the Page and open Page access themselves before anyone is removed.'],
        ['Then take the old owner off', 'Remove yourself, or let them do it. A Page with nobody in full control is switched off and set to be deleted, so never do this first.'],
      ])}
      <p class="guide-link">If a portfolio holds the Page, unlink Instagram and WhatsApp first. The old owner removes the Page from their portfolio, then the new owner adds it to theirs. Buying or selling a business? Put the Page, and who does this and when, in the agreement.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.scripe, SOURCES.socialRails])}.</p>
    </div>
  </section>

  <section id="locked-out">
    <div class="wrap">
      <div class="section-head">
        <h2>If you’ve lost <span class="hl">access</span></h2>
        <p>Try these in order. The quick way is always a person who still has full control.</p>
      </div>
      <ul class="helps">
        <li><b>Ask everyone who’s ever helped</b><span>Old staff, a web designer, an agency, a relative. Ask them to open Page access and tell you who’s listed.</span></li>
        <li><b>Look for a business portfolio</b><span>If one holds your Page and you still have full control of the Page, you can ask it to let go. It has 30 days to answer. If it says no you can ask again, but no answer means the Page stays where it is.</span></li>
        <li><b>Recover the old account</b><span>If the only person with control is locked out of Facebook, sort out their account first.</span></li>
        <li><b>Ask Meta</b><span>It has forms for Pages held by someone who’s left. Expect to show ID, proof that the business is yours, such as your registration, and a signed letter confirming it. Meta decides, and doesn’t say how long it takes.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.webLeveling, SOURCES.scripe])}. Be wary of anyone who offers to get a Page back for a fee or asks for your password.</p>
    </div>
  </section>

  <section id="next" class="band butter">
    <div class="wrap split">
      <h2>A two-minute check</h2>
      <div class="say">
        <p>Open Page access now and read the names. You want at least two people with full control, both still part of the business, and nobody you don’t recognise.</p>
        <p>Then make sure each scheduling tool you use was connected by somebody who’s staying. If their access goes, the posts it was due to send may not go out. See <a href="${FIND_PATH}">how to find your scheduled posts</a>.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Can customers see who runs my Page?', 'Not by name. Only the Page’s admins can see the list, under Page access. The Page transparency section may show which country they’re in.'],
    ['How do I remove myself from a Facebook Page?', 'Switch to the Page, open Page access, find your own name and choose Remove access. Make sure somebody else has full control first.'],
    ['Can I add an admin who isn’t on Facebook?', 'No. They need their own Facebook account. For someone who only writes the posts, a shared document or a scheduling tool may be simpler.'],
  ])}`,
  };
}

function namePage(esc) {
  return {
    path: NAME_PATH,
    name: 'How to change a Facebook Page name',
    title: 'How to change your Facebook Page name, or delete the Page',
    description: 'Change your Facebook Page name on a computer or phone, avoid the names Facebook refuses, and see how to pause or delete a Page you’ve finished with.',
    heroContent: `${hero(esc, {
      h1Html: 'How to change your <span class="hl">Facebook Page name</span>',
      lede: 'Switch to your Page and open Settings, then Page setup, then Name. Type the new name, choose Review change and enter your password. Facebook checks it before it changes. Finished with the Page? You can pause it or delete it.',
      ctas: `<a class="btn btn-butter" href="#steps">Show me the steps</a>
        <a class="btn btn-ghost" href="#close">Pause or delete a Page</a>`,
      small,
    })}`,
    panel: answers(esc, [
      ['Who can ask', 'Anyone with Facebook access', 'Partial control may not always be enough', 'facebook'],
      ['Changing it again', 'Allow 60 days', 'So check the spelling'],
      ['Your web address', 'Stays the same', 'You change the username separately'],
    ]),
    body: `<section id="steps">
    <div class="wrap">
      <div class="section-head">
        <h2>Change <span class="hl">the name</span></h2>
        <p>It’s nearly the same in the Facebook app. There’s no password step, and the last button says Submit for approval.</p>
      </div>
      ${steps(esc, [
        ['Switch to the Page', 'Click your picture, choose See all profiles and pick the Page. You can’t do it from your own profile.'],
        ['Open the name', 'Go to Settings and privacy, Settings, Page setup, then Name. On some Pages you click Edit beside it.'],
        ['Ask for the change', 'Type the new name, click Review change, enter your password and click Request change.'],
      ])}
      <p class="guide-link">Meta doesn’t say how long the check takes. Birdeye’s guide says some people wait a day and others several.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.relevantName, SOURCES.boom, SOURCES.birdeyeName])}. The 60 days comes from the message Digital Boom saw on screen. Meta’s own page doesn’t give a number.</p>
    </div>
  </section>

  <section id="refused">
    <div class="wrap">
      <div class="section-head">
        <h2>Names Facebook <span class="hl">turns down</span></h2>
        <p>The simplest rule: use the name on your sign, and nothing else.</p>
      </div>
      ${table(esc, 'Page names Facebook refuses, with made-up examples', ['The problem', 'It may refuse', 'Try'], [
        ['All capitals', 'HARBOUR STREET BAKERY', 'Harbour Street Bakery'],
        ['A slogan or description', 'Harbour Street Bakery, best bread in town', 'Harbour Street Bakery. Put the rest in About'],
        ['Symbols or odd punctuation', 'Harbour Street Bakery®!!', 'Harbour Street Bakery'],
        ['One general word or place', 'Bakery', 'The full business name'],
        ['Facebook’s own names', 'Harbour Street Bakery Facebook', 'Harbour Street Bakery'],
      ], ' stacked')}
      <p class="fine">Source: ${sourceList(esc, [SOURCES.relevantName])}. It also refuses abusive words, and “official” on a Page that isn’t.</p>
    </div>
  </section>

  <section id="cannot">
    <div class="wrap">
      <div class="section-head">
        <h2>If you can’t <span class="hl">change it</span></h2>
        <p>When the Edit button is missing, it’s usually one of these.</p>
      </div>
      <ul class="helps">
        <li><b>Your access is too low</b><span>You need Facebook access. Meta isn’t clear whether partial control is always enough, so if you can’t see Name, ask the person with full control to <a href="${ACCESS_PATH}">check yours</a>.</span></li>
        <li><b>Somebody changed it recently</b><span>Ask the others who run the Page, then wait.</span></li>
        <li><b>Facebook has limited the Page</b><span>Look for a message at the top of the Page. If it’s a mistake, there should be an Appeal link.</span></li>
        <li><b>It belongs to a bigger brand</b><span>A regional Page under a global one can’t change its own name. Speak to whoever runs the main Page.</span></li>
      </ul>
      <p class="fine">Source: ${sourceList(esc, [SOURCES.relevantName])}.</p>
    </div>
  </section>

  <section id="after">
    <div class="wrap">
      <div class="section-head">
        <h2>After a <span class="hl">rebrand</span></h2>
        <p>The name on the Page is only one of the places people will look.</p>
      </div>
      ${steps(esc, [
        ['Decide about the username', 'It’s the last part of your facebook.com address. Edit it on a computer, under Page setup and Name. The old address may stop working, and somebody else could take it, so leave it alone unless you need to.'],
        ['Tell people', 'Post the old name and the new one together, and pin it. Change the profile picture the same day.'],
        ['Fix the rest', 'Instagram, Google, your website, email signature, invoices and van. A new trading name doesn’t change a limited company’s registered name. You do that at Companies House.'],
      ])}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.boom, SOURCES.username, SOURCES.birdeyeName])}.</p>
    </div>
  </section>

  <section id="close">
    <div class="wrap">
      <div class="section-head">
        <h2>Pause or <span class="hl">delete the Page</span></h2>
        <p>If the business is changing hands or resting for a while, you may not need to delete anything.</p>
      </div>
      ${table(esc, 'Ways to close a Facebook Page', ['Choice', 'What happens', 'Can you undo it?'], [
        ['Deactivate', 'The Page is hidden. Posts, followers and settings are kept', 'Yes, whenever you like'],
        ['Delete', 'It’s hidden at once, then removed for good with its posts, photos, reviews and messages', 'Only until the date Facebook shows you'],
        ['Hand it over', 'Somebody else takes full control', 'Only if they agree'],
      ], ' stacked')}
      <p class="guide-link">To deactivate or delete, you need full control. Switch to the Page and open Settings and privacy, then Settings. Look for Deactivation and deletion, under Privacy and Facebook Page information, or under Access and control.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.reverb, SOURCES.techBriefly])}. Guides give 14 or 30 days to change your mind, so go by the date on your own screen.</p>
    </div>
  </section>

  <section id="next" class="band butter">
    <div class="wrap split">
      <h2>Before you delete</h2>
      <div class="say">
        <p>Download a copy of the Page’s information from the same settings. Stop any adverts, unlink Instagram if you’re keeping it, and cancel anything <a href="${FIND_PATH}">waiting to be posted</a>.</p>
        <p>Closing for good? Leave one last post up for a few weeks first, saying what customers with orders, deposits or vouchers should do. Starting again instead? Here’s <a href="${PAGE_PATH}">how to set up a new Page</a>, and <a href="${ACCESS_PATH}#hand-over">how to hand one over</a>.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Will I lose followers if I change the name?', 'No. Changing the name keeps your followers and your earlier posts, because it’s still the same Page.'],
    ['How often can I change my Facebook Page name?', 'Meta doesn’t publish a number. One guide, checked in December 2026, saw a warning on screen of a 60-day wait before the next change.'],
    ['Will my Page’s web address change with the name?', 'No. The username at the end of the address is separate. You can change it on a computer, in the same part of the settings.'],
    ['Why can’t I find the button to delete my Page?', 'You may still be using Facebook as yourself, so switch to the Page first. You also need full control. If it’s still not there, ask whoever set the Page up whether a business portfolio holds it.'],
  ])}`,
  };
}

export const facebookPages = (esc, paths) => [linkPage(esc, paths), accessPage(esc), namePage(esc)];
