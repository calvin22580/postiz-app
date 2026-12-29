'use client';
// OURS: the pieces of a campaign the owner copies out: the adverts, the email
// and the signs. Each says where it goes and how to put it there. Nothing
// here publishes, sends or spends anything.
import { FC, ReactNode } from 'react';
import Link from 'next/link';
import { CopyButton } from '@gitroom/frontend/ours/blog/blog.card';
import type { Campaign } from '@gitroom/frontend/ours/campaigns/campaigns.hooks';
import { smallPrint } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';

const Piece: FC<{ id: string; title: string; about: string; steps?: ReactNode[]; children: ReactNode }> = ({ id, title, about, steps, children }) => (
  <section
    className="flex flex-col gap-[16px] rounded-[18px] border border-newBorder bg-newBgColor p-[20px] mobile:p-[16px]"
    data-testid={id}
  >
    <div className="flex flex-col gap-[4px]">
      <h2 className="text-[18px] font-[600]">{title}</h2>
      <p className="text-[14px] leading-[1.6] text-textItemBlur">{about}</p>
    </div>
    {children}
    {steps && (
      <details className="border-t border-newBorder pt-[12px] text-[14px] leading-[1.6]">
        <summary className="cursor-pointer font-[600]">How to use it</summary>
        <ol className="mt-[8px] flex list-decimal flex-col gap-[6px] ps-[20px]">
          {steps.map((step, i) => <li key={i}>{step}</li>)}
        </ol>
      </details>
    )}
  </section>
);

// `name`: what its button copies, for people who can't see what is beside it
const Line: FC<{ label?: string; name?: string; text: string; copy: string }> = ({ label, name = label, text, copy }) => (
  <div className="flex items-start justify-between gap-[12px] border-t border-newBorder py-[10px] first:border-t-0">
    <div className="flex min-w-0 flex-col gap-[2px]">
      {label && <span className="text-[13px] text-textItemBlur">{label}</span>}
      <span className="whitespace-pre-wrap text-[15px] leading-[1.6] [overflow-wrap:anywhere]">{text}</span>
    </div>
    <span className="shrink-0"><CopyButton label="Copy" name={name} text={text} testId={copy} /></span>
  </div>
);

const Lines: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <div className="flex flex-col">
    <h3 className="text-[14px] font-[600]">{title}</h3>
    {children}
  </div>
);

const LeftOut: FC = () => (
  <p className="text-[14px] leading-[1.6]">
    We left this one out, because of something you hadn’t told us, an advertising rule or the place’s own limits.
  </p>
);

const LinkLine: FC<{ link: string | null; copy: string }> = ({ link, copy }) =>
  link && <Line label="Web address to use" text={link} copy={copy} />;

const LABELLED = 'The web address has a label on the end, so your website’s statistics can show who came from here.';

const COUNTED = (
  <>
    The web address is one of ours. It sends people straight to your page, and we count the clicks in{' '}
    <Link href="/what-this-brought-you" className="underline">What this brought you</Link>.
  </>
);

export const GooglePiece: FC<{ campaign: Campaign }> = ({ campaign: { pieces, links, brief, advertDays: { from, until } } }) => {
  const ad = pieces?.google;
  // checkCampaign puts the small print first
  const pinned = !!smallPrint(brief);
  const site = links.google ? new URL(links.google).hostname.replace(/^www\./, '') : null;
  return (
    <Piece
      id="campaign-google"
      title="Google advert"
      about="For people already searching for what you do. Google mixes these lines to suit each search."
      steps={ad ? [
        'In Google Ads, start a Search campaign and choose a responsive search ad.',
        'Copy in the headlines and descriptions. Three headlines and two descriptions are enough to start, and more give Google more to choose from.',
        links.google
          ? 'Copy in the web address.'
          : 'Google asks for a web address too. Use the page on your website that fits best, or your home page.',
        ...(pinned ? [<>Pin “{ad.descriptions[0]}” to Description position 1, so it always shows. Advertising rules ask for that.</>] : []),
        `Set a daily budget you’re happy with, ${from ? `a start date of ${from}` : 'today as the start date'}${until ? ` and an end date of ${until}, so it stops by itself` : ''}, then publish it.`,
        ...(links.google ? [LABELLED] : []),
      ] : undefined}
    >
      {!ad ? <LeftOut /> : (
        <>
          <div className="flex flex-col gap-[4px] rounded-[12px] border border-newBorder bg-newBgColorInner p-[14px]" role="group" aria-label="How it could look">
            <span className="text-[12px] text-textItemBlur"><strong>Sponsored</strong>{site && ` · ${[site, ...ad.paths].join('/')}`}</span>
            <span className="text-[17px] leading-[1.35] text-btnText">{ad.headlines.slice(0, 2).join(' | ')}</span>
            <span className="text-[14px] leading-[1.5]">{ad.descriptions.slice(0, 2).join(' ')}</span>
          </div>
          <Lines title={`Headlines (${ad.headlines.length})`}>
            {ad.headlines.map((h, i) => <Line key={h} name={`headline ${i + 1}`} text={h} copy={`campaign-copy-google-headline-${i}`} />)}
          </Lines>
          <Lines title="Descriptions">
            {ad.descriptions.map((d, i) => (
              <Line key={i} label={pinned && i === 0 ? 'Pin this one to Description position 1' : undefined} name={`description ${i + 1}`} text={d} copy={`campaign-copy-google-description-${i}`} />
            ))}
          </Lines>
          {(ad.paths.length > 0 || links.google) && (
            <Lines title="Web address">
              {ad.paths.length > 0 && <Line label="Display path" text={ad.paths.join('/')} copy="campaign-copy-google-path" />}
              <LinkLine link={links.google} copy="campaign-copy-google-link" />
            </Lines>
          )}
        </>
      )}
    </Piece>
  );
};

export const MetaPiece: FC<{ campaign: Campaign }> = ({ campaign: { pieces, links, advertDays: { from, until } } }) => {
  const ad = pieces?.meta;
  return (
    <Piece
      id="campaign-meta"
      title="Facebook and Instagram advert"
      about="For people nearby who haven’t heard of you yet. Best next to one of your own photos."
      steps={ad ? [
        'In Meta Ads Manager, create an ad and pick your Page.',
        ...(links.meta ? [] : ['You didn’t give us a web page, so choose calls or messages as the conversion location.']),
        'Add one of your own photos of the real thing. A square or upright one fills more of the screen.',
        'Copy in the words. You can add all the versions, and Meta shows the one people like best.',
        `Choose the area you serve, a daily budget you’re happy with, and run it from ${from || 'today'}${until ? ` to ${until}, so it stops by itself` : ''}.`,
        ...(links.meta ? [LABELLED] : []),
      ] : undefined}
    >
      {!ad ? <LeftOut /> : (
        <div className="flex flex-col">
          {ad.texts.map((text, i) => (
            <Line key={text} label={ad.texts.length > 1 ? `Main words, version ${i + 1}` : 'Main words'} text={text} copy={`campaign-copy-meta-text-${i}`} />
          ))}
          <Line label="Headline" text={ad.headline} copy="campaign-copy-meta-headline" />
          {ad.description && <Line label="Description" text={ad.description} copy="campaign-copy-meta-description" />}
          <LinkLine link={links.meta} copy="campaign-copy-meta-link" />
        </div>
      )}
    </Piece>
  );
};

export const EmailPiece: FC<{ campaign: Campaign }> = ({ campaign: { pieces, links, emailCounted } }) => {
  const email = pieces?.email;
  return (
    <Piece
      id="campaign-email"
      title="Email to your customers"
      about="For people who already know you."
      steps={email ? [
        'Copy it into the service you send your emails with.',
        'Send it only to people who agreed to hear from you, or who bought from you and were given the chance to say no.',
        'Say who it’s from, and give a way to stop getting them. The law asks for both.',
        ...(links.email ? [emailCounted ? COUNTED : LABELLED] : []),
      ] : undefined}
    >
      {!email ? <LeftOut /> : (
        <div className="flex flex-col">
          <Line label="Subject" text={email.subject} copy="campaign-copy-email-subject" />
          {email.preview && <Line label="Preview line" text={email.preview} copy="campaign-copy-email-preview" />}
          <Line label="Email" text={email.body} copy="campaign-copy-email-body" />
          {email.button && links.email && <Line label="Button" text={email.button} copy="campaign-copy-email-button" />}
          <LinkLine link={links.email} copy="campaign-copy-email-link" />
        </div>
      )}
    </Piece>
  );
};

export const WebsitePiece: FC<{ campaign: Campaign }> = ({ campaign: { pieces } }) => {
  const site = pieces?.website;
  const sign = pieces?.window;
  return (
    <Piece id="campaign-website" title="Website and window" about="For the top of your home page, and a sign for the window, the counter or the van.">
      {!site && !sign && <LeftOut />}
      {site && (
        <Lines title="Home page">
          <Line label="Heading" text={site.headline} copy="campaign-copy-website-headline" />
          <Line label="Words" text={site.text} copy="campaign-copy-website-text" />
        </Lines>
      )}
      {sign && (
        <Lines title="Sign">
          <Line name="the sign" text={[sign.headline, sign.line, sign.smallPrint].filter(Boolean).join('\n')} copy="campaign-copy-window" />
        </Lines>
      )}
    </Piece>
  );
};
