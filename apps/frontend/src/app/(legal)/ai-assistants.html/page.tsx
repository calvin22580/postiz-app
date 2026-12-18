// OURS (2026-12-14): public installation guide, using the same top-level
// .html convention as About. Never fetch a private connector overview here.
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { ConnectorSetup } from '@gitroom/frontend/ours/connector/connector.setup';
import { publicSetup } from '@gitroom/frontend/ours/connector/public.setup';
import { legalFacts, legalPaths } from '@gitroom/frontend/ours/legal/legal';

export const dynamic = 'force-dynamic';
const unavailable = 'Assistant setup is unavailable. Contact support for help.';

export function generateMetadata() {
  if (!publicSetup()) {
    return {
      title: `AI assistants | ${brand.name}`,
      description: unavailable,
    };
  }
  return {
    title: `Connect your AI assistant | ${brand.name}`,
    description: 'Set up your assistant, prepare social drafts and review each post in your calendar.',
  };
}

export default function Page() {
  const setup = publicSetup();
  const contact = legalFacts().contactEmail;
  return (
    <main className="bg-newBgColorInner min-h-screen px-[16px] py-[40px] mobile:py-[24px] [&_a:focus-visible]:ring-2">
      <div className="max-w-[820px] mx-auto flex flex-col gap-[24px]">
        <div className="flex flex-wrap justify-between items-center gap-[12px]">
          <a href={legalPaths.about} className="k-display text-[20px]">{brand.name}</a>
          {setup && <a href="/connect-claude" className="underline underline-offset-4">Open AI assistants</a>}
        </div>
        <header className="flex flex-col gap-[10px]">
          <h1 className="text-[28px] leading-tight font-[600]">
            {setup ? 'Draft posts with your AI assistant' : 'AI assistants'}
          </h1>
          {setup ? (
            <p>
              Your assistant writes the words in chat. {brand.name} saves drafts for review.
              You’ll need a {brand.name} account, a connected channel and an active plan or trial to save.
              Your assistant’s own access and usage limits apply.
            </p>
          ) : <p>{unavailable}</p>}
        </header>
        {setup && (
          <>
            <ConnectorSetup setup={setup} />
            <section className="flex flex-col gap-[8px]">
              <h2 className="text-[18px] font-[600]">Review before scheduling</h2>
              <p>
                Follow the review link to AI assistants. Previews are partial. Choose “Open in calendar”
                and select the matching draft. Check every word, reply, link, attachment, account and local
                time. Choose a future time and schedule in the editor only when you’re happy with it.
              </p>
              <p>To revoke access, use Disconnect under Connected apps. Check any remaining drafts separately.</p>
              <a href="/ai-assistants.txt" className="underline underline-offset-4">Plain text setup for other MCP apps</a>
            </section>
          </>
        )}
        <footer className="flex flex-wrap gap-[18px] text-[14px] underline underline-offset-4 [overflow-wrap:anywhere]">
          <a href={legalPaths.privacy}>Privacy</a>
          <a href={legalPaths.terms}>Terms</a>
          {contact && <a href={`mailto:${contact}`}>{contact}</a>}
        </footer>
      </div>
    </main>
  );
}
