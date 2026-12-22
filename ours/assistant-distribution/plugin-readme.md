# Kanosena

> Write one useful social post in plain UK English. Show me the whole post in chat first.

Share only public details. Your assistant and its provider see your answers. You can use ordinary chat with tools off and no Kanosena account. Say **Chat only** to skip setup. For a connection check, ask **Test only. List my connected channels and stop.** This uses an existing connection.

The **kanosena-start** skill helps you write posts and save the drafts you confirm. This private package needs Kanosena connector 2.0.0 at `https://app.kanosena.com/api/connector` for connected use. It runs no local server. Installing a plugin may start sign-in.

## If you want to connect

Use a Kanosena account with AI assistants enabled. Check privately for an existing connection first. Stop on conflicting addresses or requests for client credentials. Sign in yourself. Check the domain, requesting app, return address, account and business. Only accept a local return if you just started connecting from that app on this computer. Keep confirmation prompts on. Never send passwords, keys, codes, tokens or settings to an assistant.

Your assistant may request read and write access together. You choose what this connection gets. Check **Your choice** before you approve.

- For **read-only**, choose **Allow access** with no ticks. The app and its provider can receive team data including unpublished posts, settings, channels, media links and shared business facts. You can read existing drafts. New drafts stay in chat.
- For one draft, tick only **Allow draft saves** if offered. The label adds **and destination lookups** for Discord channel lookups. Leave both optional extras off.
- **Import pictures and videos from public links** (`uploadFromUrlTool`). The source gets a request. Anyone with the link can view the copy. Adjusting it can replace the imported file.
- **Permanently delete waiting drafts** (`deleteWaitingAssistantDraft`). This covers drafts saved for this business by any assistant, including past connections, and their replies. There is no undo. Imported media and shortened links remain.

Each extra needs draft saves and a separate tick. Unticking saves clears both choices. Leave both off unless you want them. The skill imports or deletes only when you ask. If saving bundles import and deletion, choose **Cancel**. A prompt cannot limit permissions. Cancel leaves existing connections unchanged. Closing after approval won’t undo it. If your session, business or permissions change, reload and review them again.

## If you already connected

Earlier draft access needs fresh sign-in and explicit consent. Unchanged read-only access can continue. Reconnecting can add a connection and leave earlier permissions active. Each member manages their own connections.

If approval is uncertain or before reconnecting, open [AI assistants](https://app.kanosena.com/connect-claude) for this business. Under **Connected apps**, compare **Ref** and recorded permissions for entries with the same name. They don’t prove the connection works. Choose **Disconnect** for unwanted entries for this app. If they’re indistinguishable, disconnect all of those. Remove stale connections in the assistant too. Removing them there alone does not revoke access. Other connections, drafts and media remain. The app may retain shared data and work already started may finish.

After approval, start a new session and refresh the tool list. Only `saveDraftsForReview` can save this draft. Never use another Kanosena tool in its place. If it’s missing, sign-in fails, you decline, access is read-only, tools differ from your choices or there’s no suitable connected channel or the account can’t save now, keep the draft in chat with tools off.

## Review one draft

Give permission before a destination lookup. Checks may fetch attachment URLs more than once. Shortening can send eligible URLs and the business ID to a configured service and create redirects that cannot be undone here, even on failure. The starter keeps shortening off. Channel rules can still remove links. Saving can stop a running workflow with the saved post ID. It starts no publishing workflow.

Confirm the exact words, business, account, channel, destination, settings, links, media, local date, time and time zone separately before saving. Confirm again after any change. Each draft is one post without replies. The time is a suggestion. The assistant cannot approve, schedule or publish.

Follow the returned link including its `#draft=` reference. Sign in yourself if needed and reopen it. Check the business. Choose **Open in calendar** or **View day** if that is the only option. Only a verified match is highlighted. A day view alone does not identify the draft. Match the local day, time, channel and preview. Stop if missing, changed or unclear. Select the waiting draft in the ordinary Calendar editor. Check the full text, replies, links, media, account, destination and time. An authorised team member can schedule there separately.

A save can persist after an error. Check Calendar before another request to avoid duplicates. For help, contact support@kanosena.com.
