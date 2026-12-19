// OURS (2026-12-14): server-only public settings. Reuse the connector's
// canonical addresses. No sessions, workspace lookups or requests.
import {
  claudeInstallLink, connectorOn, connectorProfileOn, connectorUrl,
} from '@gitroom/nestjs-libraries/ours/connector/connector.config';
import { validEndpoint } from './assistant.setup';

export function publicSetup() {
  const url = connectorUrl();
  if (!connectorOn() || !validEndpoint(url)) return null;
  return { url, installLink: claudeInstallLink(), profileShared: connectorProfileOn() };
}
