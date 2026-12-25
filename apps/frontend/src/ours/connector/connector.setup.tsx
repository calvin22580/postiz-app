'use client';
// OURS (2026-12-15): show hosted desktop limits before copy or installation.
// OURS (2026-12-14): public and signed-in setup. No workspace data needed.
import { useId, useRef, useState } from 'react';
import clsx from 'clsx';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import {
  canOfferSetup, clients, codexDraftLogin, command, connectionGuidance, desktopBlocked, desktopNotice, draftConsent,
  geminiNotice, manualSteps, readOnlyChoice, shortcut, starterPrompt, validEndpoint,
  type Client, type Setup,
} from './assistant.setup';

const focus = 'focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-2 focus-visible:ring-offset-newBgColor';
const action = 'inline-flex min-h-[42px] items-center justify-center rounded-[9px] px-[16px] py-[8px] text-[15px] font-[600]';
const secondary = clsx(action, focus, 'bg-newBgColorInner border border-newSep hover:underline');
const link = clsx(focus, 'underline underline-offset-4');
const name = brand.name;

function CopyText({ label, value, prompt = false }: { label: string; value: string; prompt?: boolean }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState('');
  const [expanded, setExpanded] = useState(!prompt);
  const id = useId();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setStatus('Copied');
    } catch {
      setExpanded(true);
      setStatus('Copy the selected text using your keyboard or device menu.');
      requestAnimationFrame(() => {
        field.current?.focus();
        field.current?.select();
      });
    }
  };
  return (
    <div className={clsx('flex gap-[10px]', prompt ? 'flex-col' : 'flex-col-reverse sm:flex-row-reverse sm:items-center')}>
      <div className="flex flex-wrap items-center gap-[12px]">
        <button
          type="button"
          onClick={copy}
          className={prompt ? clsx(action, 'bg-btnPrimary text-white focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2') : secondary}
        >
          Copy {label}
        </button>
        {prompt && (
          <button type="button" className={clsx(link, 'min-h-[42px]')} aria-expanded={expanded}
            aria-controls={id} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Hide prompt' : 'Read prompt'}
          </button>
        )}
        <span className="text-[14px]" role="status">{status}</span>
      </div>
      <textarea
        hidden={!expanded}
        id={id}
        ref={field}
        aria-label={label}
        readOnly
        spellCheck={false}
        rows={prompt ? 10 : label === 'command' ? 4 : 2}
        value={value}
        onFocus={(event) => event.currentTarget.select()}
        className={clsx(focus, 'w-full rounded-[8px] bg-newBgColorInner p-[12px] text-[16px] leading-[1.5] [overflow-wrap:anywhere]', !prompt && 'font-mono sm:flex-1 min-w-0 [field-sizing:content] resize-none')}
      />
    </div>
  );
}

function ClientHelp({ client, setup }: { client: Client; setup: Setup }) {
  const add = shortcut(client, setup);
  const cli = command(client, setup.url);
  return (
    <div data-testid={`connector-panel-${client}`} className="flex flex-col gap-[12px]">
      {add && (
        <a href={add.href} target="_blank" rel="noopener noreferrer" className={clsx(secondary, 'self-start')}
          data-testid={client === 'claude' ? 'connector-add-to-claude' : `connector-open-${client}`}>
          {add.text}
        </a>
      )}
      {client === 'claude' && <p>{add && 'Check the pre-filled form, add the connector and choose Connect. '}Free allows one custom connector. On Team or Enterprise, an owner adds it first.</p>}
      {client === 'chatgpt' && <p>Use ChatGPT on the web. On a personal Pro plan, you could add it yourself when we checked in December 2026. Other personal plans are untested. On Business, an admin or owner adds it. On Enterprise or Edu, you need permission to create custom plugins.</p>}
      {client === 'vscode' && <p>Use the desktop app. If your sign-in callback is refused, stop and contact support.</p>}
      {client === 'cursor' && <p>Use a desktop version that accepts Cursor install links. Stop if registration is refused.</p>}
      {canOfferSetup(client, setup.url) && <p>If your app supports it, your assistant can offer to add a missing connection. Check the change and give permission first. You handle sign-in.</p>}
      <details open={client === 'other' || client === 'chatgpt' || (!add && !canOfferSetup(client, setup.url))}>
        <summary className={clsx(link, 'cursor-pointer py-[4px]')}>
          {cli ? 'Show manual commands' : 'Setup steps and server address'}
        </summary>
        <div className="flex flex-col gap-[12px] pt-[8px]">
          <p>{manualSteps[client]}</p>
          {cli ? <CopyText label="command" value={cli} /> : (
            <div data-testid="connector-address"><CopyText label="address" value={setup.url} /></div>
          )}
          {client === 'codex' && (
            <>
              <CopyText label="sign-in command" value="codex mcp login kanosena" />
              <p>Already read-only? You can stay that way. To request draft access when reconnecting, run this instead, then start a fresh session and check /mcp.</p>
              <CopyText label="draft access command" value={codexDraftLogin} />
            </>
          )}
        </div>
      </details>
    </div>
  );
}

export function ConnectorSetup({ setup }: { setup: Setup }) {
  const [client, setClient] = useState<Client>('claude');
  const blocked = desktopBlocked(client, setup.url);
  const notice = desktopNotice(setup.url);
  const optionLabel = (key: Client) => desktopBlocked(key, setup.url) ? `${clients[key]} (chat only)` : clients[key];
  const group = useId();
  const options = Object.keys(clients) as Client[];
  if (!validEndpoint(setup.url)) {
    return <p role="alert">A secure connector address is unavailable. Ask your administrator to check the setup.</p>;
  }
  return (
    <section id="setup" data-testid="connector-connect" className="flex flex-col gap-[18px] rounded-[14px] border border-newBorder bg-newBgColor p-[24px] mobile:p-[16px] text-[15px] leading-[1.55] [overflow-wrap:anywhere]">
      <label className="flex flex-col gap-[8px] font-[600] sm:hidden">
        Choose your assistant
        <select className={clsx(focus, 'w-full min-h-[46px] bg-newBgColorInner rounded-[8px] border border-newSep px-[12px] text-[16px]')}
          value={client} onChange={(event) => setClient(event.target.value as Client)}>
          {options.map((key) => <option key={key} value={key}>{optionLabel(key)}</option>)}
        </select>
      </label>
      <fieldset className="hidden sm:block min-w-0">
        <legend className="text-[18px] font-[600] mb-[12px]">Choose your assistant</legend>
        <div className="grid grid-cols-4 gap-[8px]">
          {options.map((key) => (
            <label key={key} className="cursor-pointer">
              <input className="sr-only peer" type="radio" name={group} value={key} checked={key === client}
                onChange={() => setClient(key)} data-testid={`connector-app-${key}`} />
              <span className="flex justify-center min-h-[42px] items-center gap-[6px] rounded-full border border-newSep px-[6px] text-center text-balance leading-tight text-[14px] peer-focus-visible:ring-2 peer-focus-visible:ring-current peer-focus-visible:ring-offset-2 peer-checked:border-btnPrimary peer-checked:bg-newBgColorInner peer-checked:font-[600]">
                {key === client && <span aria-hidden="true" className="shrink-0 w-[9px] h-[9px] rounded-full bg-btnPrimary" />}
                {optionLabel(key)}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-[10px]" key={client}>
        <h2 className="text-[18px] font-[600]">{blocked ? 'Draft in chat only' : 'Start with one post'}</h2>
        {notice && (blocked || client === 'other') && <p>{notice}</p>}
        {client === 'gemini' && <p>{geminiNotice}</p>}
        <p>
          Paste this once into {client === 'other' ? 'your assistant' : clients[client]}. Share your goal and a few public facts for a post you can copy. Your assistant’s provider receives what you share in chat. Leave out private customer details.
          {blocked ? ' Skip setup. Never share credentials in chat or change callbacks.' : ` You can draft in chat without a ${name} account. Connecting is optional.`}
        </p>
        {!blocked && (
          <p>
            If “Allow access” bundles saving, import and deletion, choose <strong>Cancel</strong> and keep the draft in chat.
            Never approve a bundle to check whether saving is available.
          </p>
        )}
        <noscript><a className={link} href="/ai-assistants.txt">Open the plain text prompt to copy it</a></noscript>
        <CopyText label="prompt" value={starterPrompt(client, setup)} prompt />
      </div>
      {!blocked && (
        <>
          <div className="flex flex-col gap-[12px] border-t border-newSep pt-[16px]">
            <h3 className="font-[600]">Want to save a draft for review?</h3>
            <p>
              Saving needs {name} connector 2.0.0. Check existing connections first. Sign in to {name} yourself. Check the app, return address, account and business.
              Never share passwords, codes, tokens or keys in chat. If sign-in fails or your app doesn’t list <strong>saveDraftsForReview</strong>, keep the post in chat.
              Never use a scheduling tool instead.
            </p>
            <h3 className="font-[600]">Choose what to share</h3>
            <p>
              Your app may request read and write access together. {readOnlyChoice}
              {' '}For one draft, tick only “Allow draft saves” if offered.
            </p>
            <ul className="flex flex-col gap-[8px] list-disc ps-[20px] text-[14px] leading-[1.6]" data-testid="connector-what-it-can-do">
              <li>
                <strong>Read-only access</strong> can share unpublished posts, settings, channels and media links with the app and its provider.{' '}
                {setup.profileShared
                  ? <>This includes your shared <a className={link} href="/business-profile">business profile</a>, contact details, sources and writing preferences.</>
                  : 'Profile sharing is off. Supply only the facts you want to use.'}
              </li>
              <li>
                <strong>Draft access adds saves</strong> and supported destination lookups. Media checks can fetch links.
                Shortening can send links and your business ID to another service.{' '}
                {setup.scheduling
                  ? 'It can’t approve, schedule or publish unless you also tick scheduling.'
                  : 'This connection can’t approve, schedule or publish.'}
              </li>
              <li>
                <strong>Leave extras off.</strong> On connector 2.0.0, importing public media copies and permanently deleting any assistant’s waiting drafts
                and replies for this business each need a separate tick. Imports contact the source. Anyone with the new link can view the copy.
                Adjusting it can replace the file.
              </li>
            </ul>
            <p>
              A prompt can’t limit access. If saving includes uploads and deletion or you’re unsure, choose Cancel and draft in chat with tools off.
            </p>
            <p>
              Before saving, confirm the exact text, business, account, channel, destination, channel settings, links, media, local date, time and time zone.
              Check again after any change or in a new chat.
            </p>
            <h3 className="font-[600]">Already connected?</h3>
            <p className="text-[14px] leading-[1.6]">
              {draftConsent} Your choice applies only to this connection. Cancel leaves existing connections unchanged. {connectionGuidance}
            </p>
            <ClientHelp key={client} client={client} setup={setup} />
          </div>
          <details className="border-t border-newSep pt-[12px]">
            <summary className={clsx(focus, 'cursor-pointer py-[6px] font-[600]')}>Missing tools or drafts?</summary>
            <ul className="mt-[8px] flex flex-col gap-[8px] list-disc ps-[20px]">
              <li>Moving to connector 2.0.0? For draft access, review the separate choices yourself. After approval, start a fresh session and check the tools match your choices.</li>
              <li>Wrong business? Cancel. Disconnect any unwanted entries in that business before switching workspace in {name}.</li>
              <li>If sign-in fails or your app asks for credentials, stop setup. Never change callbacks or use a relay. Give your assistant the facts for a complete draft in chat.</li>
              {setup.profileShared && <li>Missing facts? Check your <a className={link} href="/business-profile">business profile</a> or give your assistant just the facts needed for this draft.</li>}
              <li>Saving needs a connected channel, draft access and an active plan or trial. Check your <a className={link} href="/launches">calendar</a> and <a className={link} href="/plan">plan</a>.</li>
              <li>If the result of a save is unclear, check your calendar before trying again. Choose “Open in calendar” to review the full draft in the editor.</li>
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
