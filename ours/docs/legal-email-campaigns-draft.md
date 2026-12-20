# Legal wording for email campaigns (EM5): draft, not live

Email campaigns (EM1 to EM3) were built in PR 39, which was closed unmerged on
19/12/2026 with its branch (`claude/project-thread-zgs2ps`) kept. Nothing below
is on the live pages, because the feature is closed and may never ship. If
email campaigns come back,
paste these into the legal components in the same pull request that switches
sending on, then run `node ours/site/build-pages.mjs`.

Facts taken from the PR 39 branch and project notes (25-28/11/2026): contacts,
consent records and confirmation (double opt-in) live in our own tables; emails
go out through Amazon SES in Stockholm (`eu-north-1`), because the AWS account
only allows that region; delivery, bounce and complaint events come back from
AWS; an unsubscribed or removed address stays blocked so it can't be added
back; unsubscribe links carry the organisation and a hash of the address.
Items marked **[CONFIRM]** are not known yet.

## Privacy policy

Section 2, new block after "Information collected automatically":

> **Your email list (if you use email campaigns).** The names and email
> addresses of the people on your list, how and when each person agreed to
> hear from you, whether they confirmed, unsubscribed, or their address
> stopped working, and whether each email was delivered, bounced or reported
> as spam. You are the controller of your list (see section 9).

Section 3, new row: "Send the email campaigns you approve to the people on
your list" / "Contract (for you). For the people on your list, we act for you:
see section 9".

Section 6, new provider row:

| Provider | What they do for us | Where |
|---|---|---|
| Amazon Web Services **[CONFIRM: the contracting entity on the AWS invoice, normally Amazon Web Services EMEA SARL for a UK account]** (Amazon SES) | Sends the email campaigns you approve, and tells us whether each one was delivered, bounced or reported as spam | European Union (Stockholm, Sweden) |

Section 8, new rows:

- "Your email list and its consent records": while your account is open, then
  deleted within 30 days of closing it.
- "Addresses that unsubscribed, bounced or complained": kept as a block list
  for as long as your account is open, so they are never emailed again
  **[CONFIRM: whether the block list keeps the address or only a hash]**.

Section 9, add: "This includes the people on your email list. They can
unsubscribe from any email with one click, and we tell them who you are."

## Terms of service

Section 4 or a new section "Email campaigns":

> You may only email people who have agreed to hear from you, or people whose
> email address you got while they were buying, or asking about buying, from
> you, as long as you gave them a simple way to opt out at that time and in
> every email since, they have not opted out, and you only email them about
> your own similar products or services (the "soft opt-in" in the Privacy and
> Electronic Communications Regulations). Never email anyone who has told you,
> in any way, that they do not want your marketing emails. Do not upload
> bought or borrowed lists. Every email carries your business name and address and an
> unsubscribe link, and we stop emailing anyone who unsubscribes, whose address
> stops working or who reports an email as spam. We may pause sending if
> bounce or complaint rates suggest people did not agree to your emails.

Section 7 (acceptable use), add: "send emails to people who have not agreed to
receive them, unless the soft opt-in described in these terms applies".

Section 10 (processor terms), extend "Kinds of personal data" with "the names
and email addresses on your email list, their consent records and delivery
results", and "Whose data" with "the people on your email list". Before
switching on, email existing customers about the new provider (Amazon SES), as
section 10 promises when a provider is added.

## Public subscribe and confirm pages

A short notice under the sign-up box on each business's public subscribe page:

> {Business name} will email you about their news and offers. {Business name}
> is responsible for your details. {Brand} ({company name}) stores them and
> sends the emails for them. We will send you one email to confirm first. You
> can unsubscribe at any time with the link in every email.
> [Privacy policy]

The confirmation email says the same in one line, with the unsubscribe link.

## Data deletion page

Add email campaigns sent through {Brand} to "Posts that are already
published" (emails already delivered stay in people's inboxes), and the list
and its block list to what is deleted when an account closes.

## Before switching on

1. AWS: move the account to the Paid plan and get SES production access
   (Calvin's go), and record the contracting entity from the invoice.
2. AWS's data processing addendum is part of the AWS Service Terms for every
   account. **[CONFIRM in the AWS console's Artifact that the UK addendum
   (IDTA/UK Addendum) applies to the account.]**
3. Email customers about the new provider (terms section 10).
4. Bump `lastUpdated` in `legal.defaults.json`, update the pinned date in
   `legal.spec.ts` ("uses the defaults…"), and rebuild the site copies.
