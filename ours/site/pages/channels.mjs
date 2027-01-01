// OURS (2026-12-23): a scheduling guide with a first post for each current public channel. All examples are fictional.
//
// Rules for this file (FORK_RULES.md, product rules):
// - What a platform can do by itself comes from its own pages, or a named and
//   dated source where they don't say, linked under the table and read on
//   CHANNELS_CHECKED, or the guide's own checked date. Say when a page gives no limit.
// - The Facebook and Instagram pages are about connecting them to Kanosena.
//   How to schedule on them belongs to the guide at SCHEDULE_PATH, so the two
//   don't compete for one search.
// - Say when the platform's own tool is enough. The limits in the Kanosena rows
//   come from each channel's provider and its settings screen in the app.
import { BASICS_PATH, SCHEDULE_PATH, faq, sourceList, table } from './basics.mjs';

export const CHANNELS_PATH = '/channels/';
export const channelPath = platform => CHANNELS_PATH + platform.icon + '/';
export const CHANNELS_CHECKED = '27/12/2026';

export const examples = {
  facebook: {
    name: 'Facebook',
    metaTools: true,
    title: 'Facebook post scheduler: connect your Page',
    guideHtml: `Our guide shows <a href="${SCHEDULE_PATH}">how to schedule with Meta’s free tools</a>.`,
    description: 'Connect your Facebook Page to Kanosena and plan its posts beside your other accounts. See what you need, and when Meta’s free tool is enough.',
    heading: 'Connect your <span class="hl">Facebook Page</span> to Kanosena',
    intro: 'You can schedule posts to a business Page without us, as Meta Business Suite does it for free. Kanosena is a paid calendar for planning Facebook alongside your other accounts.',
    needs: 'Use a Facebook account that can publish on your business Page. You can’t post to a personal profile or group here.',
    choose: 'Start with Meta’s free tools if one Page and one Instagram account are all you use. A separate calendar is for seeing your Page beside Bluesky, Tumblr, Discord or your website, with one place to change or cancel a post.',
    options: [
      ['Meta Business Suite', 'Yes, to Facebook Pages and Instagram', 'From 20 minutes to 29 days ahead, most guides say. One says 75 days', 'A Page, with or without Instagram'],
      ['Kanosena', 'Yes, to Pages you manage', 'Words alone, with photos or with one video. Not photos and a video together', 'A Page and other kinds of account'],
    ],
    sources: [
      ['Posts in Meta Business Suite (Meta)', 'https://www.facebook.com/business/help/942827662903020'],
      ['20 minutes to 29 days (Hootsuite, 14/10/2026)', 'https://blog.hootsuite.com/how-to-schedule-facebook-posts/'],
      ['75 days (OneUp, 11/11/2026)', 'https://www.oneupapp.io/blog/schedule-facebook-and-instagram-posts-more-than-29-days-into-future'],
    ],
    questions: [
      ['Do I need Kanosena to schedule Facebook posts?', 'No. Meta Business Suite is free and covers Facebook Pages and Instagram. Kanosena is paid, and helps when you have more than one Page, plan months ahead or post to other kinds of account too.'],
      ['Why can’t I see my Facebook Page when I connect?', 'Check you’re using the Facebook account that manages the Page, and that you chose that Page on Facebook’s own screen. You also need permission to create content on it.'],
      ['Can Kanosena post to a personal profile or a group?', 'No. On Facebook, Kanosena only posts to Pages.'],
      ['Will posts I plan in Kanosena show in Meta Business Suite first?', 'No. They wait in the Kanosena calendar and go to your Page at the time you picked. Until then, change or cancel them in Kanosena.'],
    ],
    business: 'Towpath Cycles',
    photo: 'tools',
    alt: 'Spanners laid out on a workbench',
    post: 'Collecting a repaired bike on Saturday? We’re fitting a new shopfront. Bring your repair slip round to the blue door on the towpath.',
    guide: 'Help customers find the right door',
    steps: [
      ['Pick the shop’s Page', 'Connect Facebook in Kanosena and choose your Page, or each branch’s Page if you have more than one. If one’s missing, check which account you used and whether you can create Page content.'],
      ['Lead with the change', 'Choose Create Post and select your Page. Say who’s affected and when. Give a landmark someone can spot from the street. A regular Page post can be text only.'],
      ['Time the notice', 'Check the collection day and entrance with the shop. Pick a local time before customers set off. Check the Page, then choose Schedule.'],
    ],
    tip: ['Two branches, two Pages?', 'Write the post once and tick both. Then press one Page’s picture above the post, choose Edit content and change the words for that branch, such as its phone number.'],
  },
  instagram: {
    name: 'Instagram',
    metaTools: true,
    title: 'Instagram scheduler: connect your account',
    guideHtml: `Our guide shows <a href="${SCHEDULE_PATH}">how to schedule with Meta’s free tools</a>. For Kanosena, <a href="${BASICS_PATH}link-instagram-to-a-facebook-page/">link Instagram to your Facebook Page</a> first.`,
    description: 'Connect Instagram to Kanosena and plan its posts beside your other accounts. See the account you need, and when Instagram’s own scheduler is enough.',
    heading: 'Connect <span class="hl">Instagram</span> to Kanosena',
    intro: 'You may not need us: the Instagram app can schedule posts itself, up to 30 days ahead from a public account. Kanosena is a paid calendar for when Instagram is one of several accounts you post to.',
    needs: 'You’ll need an Instagram business or creator account linked to a Facebook Page you manage. Bring a picture for your feed post.',
    choose: 'The Instagram app is enough if one Instagram account is all you use, and Meta Business Suite adds your Facebook Page. A separate calendar is for planning Instagram beside Bluesky, Tumblr, Discord or your website.',
    options: [
      ['Instagram app', 'Yes, posts, reels and carousels', 'Public accounts. Up to 25 posts a day and 30 days ahead. Some guides still give the older limit of 75 days', 'Instagram by itself'],
      ['Meta Business Suite', 'Yes, to Instagram and Facebook', 'A business or creator account connected to your Page', 'Instagram and a Facebook Page'],
      ['Kanosena', 'Yes, to business and creator accounts', 'A picture or video every time. Captions up to 2,200 characters', 'Instagram and other kinds of account'],
    ],
    sources: [
      ['Scheduled posts and reels (Instagram)', 'https://help.instagram.com/439971288310029'],
      ['30 days, and Business Suite (Hootsuite, 08/12/2026)', 'https://blog.hootsuite.com/how-to-schedule-instagram-posts/'],
      ['30 days, not the older 75 (Mostly, 26/12/2026)', 'https://mostly.so/blog/how-to-schedule-instagram-posts'],
    ],
    questions: [
      ['Do I need Kanosena to schedule Instagram posts?', 'No. The Instagram app and Meta Business Suite both do it for free. Kanosena is paid, and helps when you plan months ahead or post to other kinds of account too.'],
      ['Do I need a business account to connect Instagram?', 'For Kanosena, yes: a business or creator account linked to a Facebook Page you manage. The Instagram app’s own scheduler only asks for a public account.'],
      ['Will posts I plan in Kanosena show in the Instagram app first?', 'No. They wait in the Kanosena calendar and go to Instagram at the time you picked. Until then, change or cancel them in Kanosena.'],
    ],
    business: 'Kiln Lane Pottery',
    photo: 'mugs',
    alt: 'Stoneware mugs on a shelf',
    post: 'All thrown on the same wheel and glazed on the same day. Which one would you reach for first?',
    guide: 'Start with the picture',
    steps: [
      ['Check the link', 'Connect Instagram through Facebook in Kanosena. Choose the professional account. If it’s missing, check the Page link and your access to that Page.'],
      ['Choose a feed post', 'Choose Create Post, select Instagram and attach your own picture. A caption alone won’t work. Here the question gives people a reason to look closer.'],
      ['Read the pair together', 'Do the mugs in the picture match the words? Check the crop, caption, Instagram account and local time before you choose Schedule.'],
    ],
  },
  bluesky: {
    name: 'Bluesky',
    title: 'Bluesky scheduler: how to schedule Bluesky posts',
    description: 'Can you schedule posts on Bluesky? Not in its own app, which only saves drafts. See how to schedule Bluesky posts safely with an app password.',
    heading: 'How to <span class="hl">schedule Bluesky posts</span>',
    intro: 'Can you schedule posts on Bluesky? Not in the Bluesky app. It saves drafts, but you have to come back and post them yourself. To pick a time in advance you need a separate tool, and Kanosena is one.',
    needs: 'You’ll need your Bluesky handle and an app password you make for Kanosena. Never use your main Bluesky password here.',
    choose: 'Drafts are fine if you’re happy to press the button yourself. If Bluesky is your only account, compare other schedulers too, as Kanosena is paid. Ours is for planning Bluesky beside Facebook, Instagram or your website.',
    options: [
      ['Bluesky app', 'No, it only saves drafts', 'A draft waits until you open the app and post it', 'Posting in the moment'],
      ['Kanosena', 'Yes, at the time you pick', 'Up to 300 characters, with up to 4 pictures or one video', 'Bluesky and other kinds of account'],
    ],
    sources: [
      ['The open request for scheduled posts (Bluesky’s app on GitHub)', 'https://github.com/bluesky-social/social-app/issues/4810'],
      ['Bluesky adds drafts (TechCrunch, 09/02/2026)', 'https://techcrunch.com/2026/02/09/bluesky-finally-adds-drafts/'],
      ['Bluesky only posts in real time (Hootsuite, 01/06/2026)', 'https://blog.hootsuite.com/schedule-bluesky-posts/'],
    ],
    questions: [
      ['Does Bluesky have scheduled posts?', 'No. When we checked, the request for them was still open on the public list for Bluesky’s app. Drafts arrived in February 2026, but a draft doesn’t post itself.'],
      ['Is it safe to connect Bluesky to a scheduler?', 'Never give a tool your main password. Make an app password in Bluesky for that tool alone. You can delete it at any time.'],
      ['Can I schedule a Bluesky thread?', 'Yes, with Kanosena. Add more posts under the first one and they go out as replies, one after another. Each can hold up to 300 characters.'],
    ],
    business: 'Saltmarsh Books',
    photo: 'chambers',
    alt: 'Tall shelves of books beside a window',
    post: 'A reader asked for a book with weather in it. We pulled three off the shelf: one storm, one fog and one very long summer. What would you add to the pile?',
    guide: 'Start a conversation',
    steps: [
      ['Make an app password', 'In Bluesky, go to Settings, Privacy and security, App passwords, and add one. Connect Bluesky in Kanosena with your handle and that password. You can delete it in Bluesky at any time.'],
      ['Keep it short', 'Choose Create Post and select your Bluesky account. A post can hold up to 300 characters. If you add a picture, describe it for people who can’t see it.'],
      ['Be there for the replies', 'A question works best when someone can answer. Pick a local time when you can look in on Bluesky. Check the account, then choose Schedule.'],
    ],
  },
  x: {
    name: 'X',
    title: 'Schedule posts on X (Twitter): free or paid',
    description: 'How to schedule posts on X for free, on its website or in its app, and when a paid calendar helps. With limits, an example post and answers.',
    heading: 'How to <span class="hl">schedule posts on X</span>',
    intro: 'You can do it for free on X itself. Write your post, press the calendar icon and pick a time, up to 18 months ahead. Kanosena is a paid calendar for when X is one of several accounts you post to.',
    needs: 'Use the X account your business posts from. Kanosena includes up to 100 X posts a month, without links for now.',
    choose: 'X’s own scheduler is enough if X is all you use, and it’s the one to use for a post with a link in it. A separate calendar is for planning X beside Facebook, Instagram or your website.',
    options: [
      ['X website', 'Yes, free for every account', 'One post at a time, not whole threads or X’s longer posts', 'X by itself, and posts with links'],
      ['X app', 'Yes, on iPhone since September 2026 and Android since November 2026', 'Up to 18 months ahead. It’s arriving in stages, so you may not see it yet', 'Posting from your phone'],
      ['Kanosena', 'Yes, with replies under the first post', 'Up to 100 posts a month across all your X accounts, and no links. 280 characters on an ordinary X account, with up to 4 pictures or one video', 'X and other kinds of account'],
    ],
    sources: [
      ['Scheduling reaches Android, after iPhone (Digital Trends, November 2026)', 'https://digitaltrends.com/phones/x-scheduled-posts-android-app'],
      ['Scheduling arrives on iPhone (Roboin, 07/09/2026)', 'https://roboin.io/article/en/2026/09/07/x-for-ios-finally-supports-scheduled-post/'],
      ['Free for every account, single posts only (SuperX, 21/12/2026)', 'https://superx.so/blog/schedule-a-post-on-twitter'],
      ['Up to 18 months ahead, no threads (Buffer, 16/12/2026)', 'https://buffer.com/resources/schedule-retweets/'],
      ['Longer posts can’t be scheduled (X)', 'https://help.x.com/en/using-x/types-of-posts'],
      ['Threads in X Pro (Sked Social, 16/10/2026)', 'https://skedsocial.com/blog/schedule-x-twitter-posts'],
    ],
    questions: [
      ['Can you schedule posts on X for free?', 'Yes. The guides we read say it’s free for every account on X’s website, without X Premium. The iPhone and Android apps can do it too, though the feature is reaching people in stages.'],
      ['Why can’t I see the calendar icon in the X app?', 'Update the app first. If it’s still missing, open x.com in your phone’s browser, sign in and schedule the post there.'],
      ['Can I schedule a thread on X?', 'Not with X’s free scheduler, which does one post at a time. X Pro can, but you have to pay X for it. In Kanosena, add your replies under the first post and they go out one after another. Each one counts towards your 100 X posts a month.'],
      ['Can I put a link in an X post from Kanosena?', 'Not yet, because X charges extra for posts with links. That includes a web address without https:// in front. Schedule that post on X itself, or leave the link in your profile.'],
    ],
    business: 'Station Yard Café',
    photo: 'coffee',
    alt: 'Two people with coffees at a table',
    post: 'It’s raining sideways and both window tables are free. Come and sit it out with us. The kettle’s on until five.',
    guide: 'Say one thing, and keep it short',
    steps: [
      ['Check which account you’re using', 'Connect X in Kanosena and sign in on X. If you have more than one X account, make sure it’s the business one before you allow the connection.'],
      ['Keep it short', 'Choose Create Post and select your X account. A post can hold up to 280 characters on an ordinary X account. Leave links out: X charges extra for them, so they aren’t available yet. Each reply you add counts as one of your 100 posts.'],
      ['Post while it’s useful', 'An offer of a dry table is only good while it’s raining. Pick a local time when people can still act on your post. Check the account, then choose Schedule.'],
    ],
  },
  telegram: {
    name: 'Telegram',
    title: 'Schedule Telegram channel posts: free or paid',
    description: 'How to schedule Telegram messages and channel posts for free in Telegram itself, its limits, and when a paid calendar beside your other accounts helps.',
    heading: 'How to <span class="hl">schedule Telegram posts</span>',
    intro: 'Telegram does it for free. Write your post, hold down the send button and choose Schedule Message. Kanosena is a paid calendar for when Telegram is one of several places you post.',
    needs: 'You need to be an admin of the Telegram channel or group. Kanosena posts through its own bot, @KanosenaBot, so your posts in a group appear under the bot’s name.',
    choose: 'Telegram’s own scheduler is enough if Telegram is all you use, and it’s the one to use when a group message should come from you by name. A separate calendar is for planning your channel beside Facebook, Instagram or your website.',
    options: [
      ['Telegram', 'Yes, free in any chat, group or channel you can post in', 'Up to 100 waiting messages in each chat and 365 days ahead, two guides say. Repeating a message needs Telegram Premium', 'Telegram by itself, and messages from you'],
      ['Kanosena', 'Yes, in channels and groups you run', 'Up to 4,096 characters, or 1,024 with a picture or video. Videos under 20 MB. In a group, the bot’s name shows, not yours', 'Telegram and other kinds of account'],
    ],
    sources: [
      ['Scheduled messages (Telegram, 05/09/2019)', 'https://telegram.org/blog/scheduled-reminders-themes'],
      ['Repeating messages need Premium (Telegram’s documentation for developers)', 'https://core.telegram.org/api/scheduled-messages'],
      ['100 messages and 365 days (TechIdea, 12/05/2026)', 'https://www.techidea.net/schedule-telegram-messages/'],
      ['The same limits (Telegram Info)', 'https://limits.tginfo.me/en'],
      ['Who can schedule on a channel (TimeToPost, reviewed 18/10/2026)', 'https://timetopost.co/blog/schedule-telegram-channel-posts/'],
      ['Editing a scheduled post (PostFast, 27/12/2026)', 'https://postfa.st/blog/how-to-schedule-telegram-channel-posts'],
      ['It goes out with your phone off (Fedica, 14/09/2026)', 'https://fedica.com/blog/how-to-schedule-telegram-posts/'],
    ],
    questions: [
      ['How do I schedule a post on a Telegram channel?', 'Open the channel, write the post and hold down the send button. In Telegram’s app for computers, right-click it. Choose Schedule Message and pick a day and time. You need to be an admin who’s allowed to post there.'],
      ['Will a scheduled Telegram message go out if my phone is off?', 'Yes. Telegram keeps the message on its own servers and sends it at the time you picked. Kanosena doesn’t need your phone either.'],
      ['Can I change a scheduled Telegram post?', 'Yes. Open the chat and tap the clock icon to edit it, move it, send it now or delete it.'],
      ['Will posts I plan in Kanosena show in Telegram first?', 'No. They wait in the Kanosena calendar and go to your channel or group at the time you picked. Until then, change or cancel them in Kanosena.'],
    ],
    business: 'Reed Lane Veg',
    photo: 'butchers-and-farm-shops-1',
    alt: 'Wooden crates of carrots, beetroot, radishes and leafy greens',
    post: 'This week’s boxes: rainbow chard, beetroot, two kinds of carrot and a bunch of radishes. Collect yours from the barn on Friday between three and six. If you still have last week’s box, bring it back with you.',
    guide: 'Give regulars the news first',
    steps: [
      ['Add the bot', 'Connect Telegram in Kanosena and choose Channel or Group. Add @KanosenaBot as an admin. In a channel, let it post messages. Check the name letter by letter, as another bot could be a copy. Then press “I added the bot, continue”, copy the whole line Kanosena shows you, starting with /connect, and post it there.'],
      ['Put the news first', 'Choose Create Post and select your channel or group. A post can hold up to 4,096 characters, or 1,024 with a picture or video. Keep a video under 20 MB. People may only see the first line in a notification, so start with what’s new.'],
      ['Pick a time to buzz', 'A Telegram post can make every follower’s phone buzz. Pick a local time when they’d want to hear from you. Check the channel or group, then choose Schedule.'],
    ],
  },
  threads: {
    name: 'Threads',
    checked: '01/01/2027',
    title: 'Schedule Threads posts: free or paid',
    description: 'How to schedule Threads posts for free in Threads itself, what it can’t do, and when a paid calendar beside your other accounts helps.',
    heading: 'How to <span class="hl">schedule Threads posts</span>',
    intro: 'Threads does it for free. Write your post, open the menu with three dots and choose Schedule. Kanosena is a paid calendar for when Threads is one of several places you post.',
    needs: 'You need a Threads profile, and you sign in to it on Threads’ own screen when you connect. Kanosena posts as that profile.',
    choose: 'Threads’ own scheduler is enough if Threads is all you use and you’re happy to add replies yourself once the post is out. A separate calendar is for planning Threads beside Facebook, Instagram or your website, with the replies going out by themselves.',
    options: [
      ['Threads', 'Yes, free for any profile', 'Up to 75 days ahead, one report says, and Meta gives no limit itself. Replies can’t be scheduled', 'Threads by itself'],
      ['Kanosena', 'Yes, to the profile you connect', 'Up to 500 characters a post, with photos or a video. Replies you add go out under the post', 'Threads and other kinds of account'],
    ],
    sources: [
      ['Up to 75 days ahead, no scheduled replies (MacRumors, 24/01/2025)', 'https://www.macrumors.com/2025/01/24/threads-now-lets-you-schedule-posts'],
      ['No published limit, scheduled posts wait in Drafts, one topic tag a post (Sked Social, 26/10/2026)', 'https://skedsocial.com/blog/schedule-threads-posts'],
    ],
    questions: [
      ['How do I schedule a post on Threads?', 'Write the post, tap the menu with three dots and choose Schedule. Pick a day and time, then tap Schedule again. The post waits in your drafts until then.'],
      ['Can I change a scheduled Threads post?', 'Yes. Open your drafts, where scheduled posts wait, and change the words or the time, or delete it.'],
      ['Can I schedule replies under a Threads post?', 'Not in Threads itself, the guides we read say. In Kanosena, add your replies under the first post and they go out one after another, under it.'],
      ['Will posts I plan in Kanosena show in Threads first?', 'No. They wait in the Kanosena calendar and go to your profile at the time you picked. Until then, change or cancel them in Kanosena.'],
    ],
    business: 'Brook End Dog Grooming',
    photo: 'brush',
    alt: 'A spaniel having its ears brushed',
    post: 'Brushing out the ears. On a spaniel, this is where the knots like to hide. Whose dog comes back from a walk wearing half the hedge?',
    guide: 'Start a conversation, not an advert',
    steps: [
      ['Sign in on Threads', 'Connect Threads in Kanosena and sign in on Threads’ own screen. If you have more than one profile, check it’s the business one before you allow the connection.'],
      ['Keep it to one idea', 'Choose Create Post and select your Threads profile. A post can hold up to 500 characters, with photos or a video. Threads shows one topic tag on each post, so leave the row of hashtags out. Add a reply under it if you have more to say.'],
      ['Post when people chat', 'A question works best when people have time to answer. Pick a local time in the evening, check the profile, then choose Schedule.'],
    ],
  },
  discord: {
    name: 'Discord',
    title: 'How to schedule Discord messages on your server',
    description: 'Discord’s plus button can now schedule messages, for accounts that have it. See its limits, and when a Discord message scheduler with a calendar helps.',
    heading: 'How to <span class="hl">schedule Discord messages</span>',
    intro: 'Yes, if your account has the new feature. Since November 2026 the plus button beside the message box can do it, though a guide from that month says it was a beta that only some accounts had. Kanosena is a paid calendar that posts to your server through a bot, next to your other accounts.',
    needs: 'You need permission to manage the server. The Kanosena bot needs to see the text channel and send messages there.',
    choose: 'Use Discord’s own button for the odd message from you. A separate calendar is for planning server news beside your Facebook, Instagram or website posts, so you can see the whole month at once.',
    options: [
      ['Discord', 'Yes, in direct messages and channels', 'Reported as a beta in November 2026, so your account may not have it. The same guide reports a single waiting message on a free account, or 25 with Nitro', 'A message from you'],
      ['Kanosena', 'Yes, in text channels the bot can post in', 'Up to 1,980 characters. The bot’s name shows, not yours', 'Server news and other kinds of account'],
    ],
    sources: [
      ['Patch notes, 09/11/2026 (Discord)', 'https://discord.com/blog/discord-patch-notes-november-9-2026'],
      ['Update, 19/11/2026 (Discord)', 'https://discord.com/blog/discord-update-november-19-2026'],
      ['Beta features (Discord)', 'https://support.discord.com/hc/en-us/articles/42536197426071-Discord-s-Beta-Programs-FAQ'],
      ['The beta, and its limits (Portl, 09/11/2026)', 'https://note.com/nito_dev/n/ne69d0b534124?hl=en'],
    ],
    questions: [
      ['Does Discord have its own message scheduler?', 'Yes, announced in November 2026. Press the plus button you use for attachments and look for the option to schedule. Discord picks who gets its beta features at random, and you can’t ask to be added.'],
      ['How far ahead can I schedule a Discord message?', 'Discord’s own posts about it don’t give a limit. One guide from November 2026 reports about 8 days. Check the latest date it offers you before you rely on it for an event.'],
      ['Do I need a bot to schedule Discord messages?', 'Not for a message you send yourself. Kanosena posts through a bot, so someone who manages the server has to add it and let it send messages in the channel.'],
      ['Can Kanosena schedule a Discord poll or direct message?', 'No. It posts words and pictures to a channel on your server.'],
    ],
    business: 'Dice Cup Café',
    photo: 'evening',
    alt: 'Café windows lit up in the evening',
    subject: '#games-night',
    post: 'Coming on your own this Thursday? Look for the yellow dice by the window. We’ll teach the game from scratch. Reply here if you’d like a seat.',
    guide: 'Invite the right players',
    steps: [
      ['Add the bot', 'Connect Discord in Kanosena. Choose the café’s server on Discord and review the permissions before you authorise the bot.'],
      ['Pick a text channel', 'Choose Create Post, then select the server and text channel. Seeing #games-night in a list doesn’t prove the bot can send there. Check its channel permissions.'],
      ['Check who can reply', 'Make sure newcomers can read and reply there. Check any mentions and pick a local time when someone can answer questions. Then choose Schedule.'],
    ],
  },
  tumblr: {
    name: 'Tumblr',
    title: 'Tumblr queue: how to schedule Tumblr posts',
    description: 'Tumblr has its own queue and can schedule posts for a set time. See how the two differ, the queue’s limit and when a separate calendar helps.',
    heading: '<span class="hl">Tumblr queue</span> or a set time?',
    intro: 'Tumblr can schedule posts itself. Its queue sends them out in turn, or you can give one post an exact time. Kanosena is a paid calendar for planning Tumblr alongside your other accounts.',
    needs: 'Use a Tumblr account that can publish on your chosen blog. You can start with text alone. The title is optional.',
    choose: 'If Tumblr is the only place you post, its own queue may be all you need. A separate calendar is for seeing your blog beside Facebook, Instagram, Bluesky or your website, with one place to change a post.',
    options: [
      ['Tumblr’s queue', 'Yes, one after another', 'Up to 1,000 posts waiting on each blog', 'A steady flow when the exact time doesn’t matter'],
      ['Tumblr’s schedule', 'Yes, at an exact time', 'You set the date and time for each post yourself', 'One post with a date that matters'],
      ['Kanosena', 'Yes, at an exact time', 'Up to 30 pictures and one uploaded video. Title and tags are optional', 'Tumblr and other kinds of account'],
    ],
    sources: [
      ['The queue’s limit (Tumblr’s documentation for developers)', 'https://www.tumblr.com/docs/api'],
      ['Queue or schedule (TimeToPost, 01/12/2026)', 'https://timetopost.co/blog/tumblr-queue-vs-schedule/'],
    ],
    questions: [
      ['What’s the difference between queue and schedule on Tumblr?', 'The queue publishes waiting posts in order, a set number of times a day. Schedule gives one post its own date and time.'],
      ['How many posts can you queue on Tumblr?', 'Up to 1,000 at a time on each blog, according to Tumblr’s documentation.'],
      ['Will my Kanosena posts show in my Tumblr queue?', 'No. They wait in the Kanosena calendar and go straight to your blog at the time you picked.'],
      ['Can I schedule a reblog?', 'Not with Kanosena, which only publishes new posts. Use Tumblr for reblogs.'],
    ],
    business: 'Orchard Press',
    subject: 'A lighter wing',
    post: 'In the first proof the blackbird looked like a pebble. I cut a few white lines into the wing and pulled another print. Now it looks ready to fly.',
    tags: 'linocut, printmaking',
    guide: 'Tell the story behind a print',
    steps: [
      ['Find the studio blog', 'Connect Tumblr in Kanosena and choose the blog you write for. If you also keep a personal blog, check the address as well as the title.'],
      ['Give the post a shape', 'Choose Create Post and select your blog. Try a short Title like “A lighter wing”. Put the story in the body. Leave Title empty if your opening line already does the job.'],
      ['Make it easy to find', 'In Tags, separate topics with commas, as in “linocut, printmaking”. Check the destination blog and local time before you choose Schedule.'],
    ],
  },
  wordpress: {
    name: 'WordPress',
    title: 'How to schedule WordPress posts on your own site',
    description: 'WordPress can schedule posts itself: set a future publish date. See why some miss their time, and when a calendar beside your social posts helps.',
    heading: 'How to <span class="hl">schedule WordPress posts</span>',
    intro: 'WordPress schedules its own posts. Change the publish date to one in the future, then choose Schedule. Kanosena is a paid calendar for planning articles beside your social posts.',
    needs: 'You’ll need your own WordPress site with an https:// address, and a WordPress username that can publish posts.',
    choose: 'If you only want an article to go live later, use WordPress. A separate calendar is for lining up the article with the Facebook, Instagram or Bluesky posts that tell people about it.',
    options: [
      ['WordPress', 'Yes, posts and pages', 'It checks for due posts when someone loads a page, so a quiet site can publish late', 'Your website by itself'],
      ['Kanosena', 'Yes, on your own https:// site', 'Needs a title. Categories, tags and a cover picture are optional', 'Articles and social media posts'],
    ],
    sources: [
      ['Post settings (WordPress)', 'https://wordpress.org/documentation/article/page-post-settings-sidebar/'],
      ['Scheduling posts and pages (WordPress)', 'https://learn.wordpress.org/tutorial/scheduling-posts-and-pages/'],
      ['How WordPress runs scheduled tasks (WordPress)', 'https://developer.wordpress.org/plugins/cron/'],
    ],
    questions: [
      ['How do I schedule a post in WordPress?', 'Open the post’s settings, select the date beside Publish and pick a future day and time. The Publish button changes to Schedule. Press it and confirm.'],
      ['Why did my scheduled WordPress post not publish on time?', 'WordPress looks for due posts when someone loads a page on your site. With no visitors at that moment, the post waits for the next one.'],
      ['Which time zone does WordPress use?', 'The one under Settings, General. Choose London there so your scheduled posts follow UK time.'],
      ['Will a post I plan in Kanosena show in WordPress first?', 'No. It waits in the Kanosena calendar and is sent to your site at the time you picked.'],
    ],
    business: 'Latch & Sill Blinds',
    photo: 'room',
    alt: 'A living room with two tall windows',
    // Placed among the words, so the drawing doesn't show it attached.
    attached: false,
    subject: 'Measure this before you order a blind',
    post: 'For a blind that sits inside the window recess, measure the width at the top, the middle and the bottom. Write down the smallest. Older walls are rarely straight.',
    guide: 'Answer a question customers ask',
    steps: [
      ['Make an application password', 'In WordPress, go to Users, Profile, Application Passwords, and add one. Connect WordPress in Kanosena with your site’s address, your username and that password, not the one you sign in with.'],
      ['Write the article', 'Choose Create Post and select your site. Open the site’s own tab to add a Title and a type, usually Posts. Choose Edit content there to place pictures among the words. Attached pictures aren’t published.'],
      ['Check what goes live', 'The Status setting starts on Publish. Choose Draft if you’d like to finish the article in WordPress. Check the site and local time before you choose Schedule.'],
    ],
  },
  listmonk: {
    name: 'Listmonk',
    title: 'How to schedule a Listmonk campaign',
    description: 'Listmonk can schedule its own campaigns with Send later. See how to change one, and when to plan your newsletter beside your social media posts.',
    heading: 'How to <span class="hl">schedule a Listmonk campaign</span>',
    intro: 'Listmonk schedules its own campaigns. Turn on Send later, set a date and choose Schedule campaign. Kanosena is a paid calendar for planning your newsletter beside your social media posts.',
    needs: 'This one is for businesses that already run their own Listmonk newsletter server. You’ll need its https:// address and an API user.',
    choose: 'If the newsletter is all you send, Listmonk doesn’t need any help from us. A separate calendar is for seeing the email beside the Facebook, Instagram or website posts that go with it.',
    options: [
      ['Listmonk', 'Yes, any draft or paused campaign', 'Set a future date first. To stop it, choose Unschedule', 'Newsletters by themselves'],
      ['Kanosena', 'Yes, on your own https:// server', 'One list for each email. Pictures go among the words, not attached', 'A newsletter and social media posts'],
    ],
    sources: [
      ['Campaigns (Listmonk’s documentation)', 'https://listmonk.app/docs/apis/campaigns/'],
      ['The words on Listmonk’s screens (Listmonk on GitHub)', 'https://github.com/knadh/listmonk/blob/master/i18n/en.json'],
    ],
    questions: [
      ['How do I schedule a campaign in Listmonk?', 'Open the draft, turn on Send later and set a date in the future. Then choose Schedule campaign. It starts by itself at that time.'],
      ['Can I edit a scheduled Listmonk campaign?', 'Yes. Listmonk’s documentation says drafts, paused campaigns and scheduled campaigns can all be edited.'],
      ['Will a campaign I plan in Kanosena show in Listmonk first?', 'No. Kanosena creates it on your server at the time you picked and starts it straight away. Until then, change or cancel it in Kanosena.'],
    ],
    business: 'Fen Street Pottery',
    subject: 'The green mugs are ready',
    post: 'Our winter glaze came out greener than we planned, and we like it. The new mugs go on the shelf on Saturday morning. Come early if you’d like first pick.',
    guide: 'Send news people asked for',
    steps: [
      ['Add an API user', 'In Listmonk, go to Admin, Users, and add a user of type API. Its role needs to read lists and templates, and to read, manage and send campaigns. Connect Listmonk in Kanosena with that username and token.'],
      ['Write the email', 'Choose Create Post and select your server. Open its own tab to add a Subject and a short Preview, and to pick a list and a template. Choose Edit content there to place pictures among the words. Attached pictures aren’t sent.'],
      ['Try it on yourself first', 'You can’t take an email back. Send one to a list with only you on it, and see that it has an unsubscribe link. Then check that everyone on your real list agreed to hear from you, check the local time and choose Schedule.'],
    ],
  },
};

const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function channelPage(platform, esc, accountsPath, more, available) {
  const { icon } = platform;
  const example = examples[icon];
  if (!example) throw new Error('Missing first post guide for ' + icon);
  const { name, title, description, heading, intro, needs, choose, options, sources, questions, business, photo, alt, subject, post, tags, guide, guideHtml, steps, tip, metaTools, attached = true, checked = CHANNELS_CHECKED } = example;
  const others = available.filter(other => other !== platform);
  const mark = (of, size) => `<img src="/platforms/large/${of}.png" width="${size}" height="${size}" loading="lazy" alt="">`;
  // One drawing of the app for each step, with this page's example in it.
  const drawings = [
    `<div class="connect">${[platform, ...others.slice(0, 2)].map((p, i) => `<p>${mark(p.icon, 32)}<span>${esc(examples[p.icon].name)}</span><b${i ? '' : ' class="on"'}>${i ? 'Connect' : 'Connected'}</b></p>`).join('')}</div>`,
    `<div class="compose"><p>${mark(icon, 24)}<b>${esc(business)}</b></p>${photo && attached ? `<img src="/photos/${photo}.webp" width="840" height="600" loading="lazy" alt="">` : ''}<p>${esc(post)}</p></div>`,
    `<div class="pick"><p><b>February 2027</b></p><div>${DAY.map((day, i) => `<span${i === 2 ? ' class="on"' : ''}><small>${day}</small>${i + 1}</span>`).join('')}</div><p><span class="time">12:00</span><b class="go">Schedule</b></p></div>`,
  ];
  return {
    path: channelPath(platform),
    name,
    parents: [['Connected accounts', accountsPath]],
    title: title + ' | Kanosena',
    description,
    heroContent: `<h1>${heading}</h1>
      <p class="lede">${esc(intro)}</p>
      <div class="ctas">
        <a class="btn btn-butter" href="/?example=${icon}#try">Plan this post in the demo</a>
        <a href="#steps">How to connect</a>
      </div>
      <p class="small">Checked on ${checked}. We make Kanosena.</p>`,
    panel: `<figure class="single post-example">
        <figcaption><img src="/platforms/large/${icon}.png" width="40" height="40" alt=""><span><b>${esc(business)}</b>Fictional example</span></figcaption>${photo ? `
        <img class="post-art" src="/photos/${photo}.webp" width="840" height="600" alt="${esc(alt)}">` : ''}
        <blockquote>${subject ? `
          <strong>${esc(subject)}</strong>` : ''}
          <p>${esc(post)}</p>${tags ? `
          <small>Tags · ${esc(tags)}</small>` : ''}
        </blockquote>
      </figure>`,
    body: `<section id="options">
    <div class="wrap">
      <div class="section-head">
        <h2>Do you need <span class="hl">a separate calendar?</span></h2>
        <p>${esc(choose)}${guideHtml ? ' ' + guideHtml : ''}</p>
      </div>
      ${table(esc, `Ways to schedule on ${name}`, ['Where', 'Can it schedule?', 'Limits to know', 'Best for'], options, ' stacked')}
      <p class="fine">Checked on ${checked}. Sources: ${sourceList(esc, sources)}.</p>
    </div>
  </section>

  <section id="steps">
    <div class="wrap">
      <div class="section-head">
        <h2>${esc(guide)}</h2>
        <p>${esc(needs)} New to Kanosena? <a href="/#pricing">${more}</a>. Already have an account? <a href="https://app.kanosena.com/auth/login">Log in to Kanosena</a> and open Calendar. Look for ${esc(name)} under <b>Add Channel</b>. <a href="${accountsPath}#${icon}">See what we access</a>.</p>
      </div>
      <ol class="ideas drawn" role="list">
        ${steps.map(([label, text], i) => `<li><h3>${esc(label)}</h3><p>${esc(text)}</p><div aria-hidden="true">${drawings[i]}</div></li>`).join('\n        ')}
      </ol>${tip ? `
      <p class="guide-link"><b>${esc(tip[0])}</b> ${esc(tip[1])}</p>` : ''}
      <p class="fine">Simplified drawings of Kanosena, with a made-up business.</p>
    </div>
  </section>

  <section id="draft" class="band butter">
    <div class="wrap split">
      <h2>Before you schedule</h2>
      <div class="say">
        <p>Check the details, account and time zone before you confirm. You can edit or cancel before the post goes out.</p>
        <p><a href="/?example=${icon}#try">Try moving the example to another day</a> in the simulated calendar. No sign-in needed and nothing gets posted.</p>${metaTools ? `
        <p>With Kanosena you can plan months ahead, repeat a post every week and send one post to two Pages with different words on each.</p>` : ''}
      </div>
    </div>
  </section>

  ${faq(esc, questions)}

  <section id="others">
    <div class="wrap">
      <h2>Other accounts you can connect</h2>
      <ul class="logos plain">${others.map(p => `<li><a href="${channelPath(p)}">${mark(p.icon, 56)}<span>${esc(examples[p.icon].name)}</span></a></li>`).join('')}</ul>
    </div>
  </section>`,
  };
}
