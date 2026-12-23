'use client';

import { createContext, FC, ReactNode, useContext, useEffect } from 'react';
interface VariableContextInterface {
  stripeClient: string;
  billingEnabled: boolean;
  isChatBase: boolean;
  isGeneral: boolean;
  genericOauth: boolean;
  oauthLogoUrl: string;
  oauthDisplayName: string;
  mcpUrl?: string;
  cloudflareUrl: string;
  mainUrl: string;
  frontEndUrl: string;
  plontoKey: string;
  storageProvider: 'local' | 'cloudflare';
  backendUrl: string;
  environment: string;
  discordUrl: string;
  uploadDirectory: string;
  facebookPixel: string;
  xPixel: string;
  xPixelEvents: string;
  linkedinPixel: string;
  linkedinPixelEvents: string;
  telegramBotName: string;
  neynarClientId: string;
  appleClientId: string;
  googleLoginHidden?: boolean; // OURS (2026-12-12): our hosted app leaves Google sign-in out until it is switched on (yes/no only)
  registrationClosed?: boolean; // OURS (2026-12-12): sign-up is closed (DISABLE_REGISTRATION)
  publicTrials?: boolean; // OURS (2026-12-12): self-service public trial sign-up is on (yes/no only)
  aiHelper?: boolean; // OURS (2026-12-21): upstream's OpenAI helpers can answer (OPENAI_API_KEY is set; yes/no only)
  teamInvites?: boolean; // OURS (2026-12-23): inviting people into a business is on (OURS_TEAM_INVITES; yes/no only)
  handsOffMonth?: boolean; // OURS (2026-12-23): the hands-off month is on (OURS_MONTH; yes/no only)
  isSecured: boolean;
  disableImageCompression: boolean;
  disableXAnalytics: boolean;
  language: string;
  dub: boolean;
  mediaProcessing: boolean;
  automations?: boolean;
  sentryDsn: string;
  extensionId: string;
  googleAdsId?: string;
  googleAdsTrialTracking?: string;
  recaptchaSiteKey?: string;
}
const VariableContext = createContext({
  stripeClient: '',
  billingEnabled: false,
  isGeneral: true,
  genericOauth: false,
  isChatBase: false,
  oauthLogoUrl: '',
  googleAdsId: '',
  googleAdsTrialTracking: '',
  oauthDisplayName: '',
  mcpUrl: '',
  cloudflareUrl: '',
  mainUrl: '',
  frontEndUrl: '',
  storageProvider: 'local',
  plontoKey: '',
  backendUrl: '',
  discordUrl: '',
  uploadDirectory: '',
  isSecured: false,
  telegramBotName: '',
  facebookPixel: '',
  xPixel: '',
  xPixelEvents: '',
  linkedinPixel: '',
  linkedinPixelEvents: '',
  neynarClientId: '',
  appleClientId: '',
  disableImageCompression: false,
  disableXAnalytics: false,
  language: '',
  dub: false,
  mediaProcessing: false,
  automations: false,
  sentryDsn: '',
  extensionId: '',
  recaptchaSiteKey: '',
} as VariableContextInterface);
export const VariableContextComponent: FC<
  VariableContextInterface & {
    children: ReactNode;
  }
> = (props) => {
  const { children, ...otherProps } = props;
  useEffect(() => {
    if (typeof window !== 'undefined') {
      // @ts-ignore
      window.vars = otherProps;
    }
  }, []);
  return (
    <VariableContext.Provider value={otherProps}>
      {children}
    </VariableContext.Provider>
  );
};
export const useVariables = () => {
  return useContext(VariableContext);
};
export const loadVars = () => {
  // @ts-ignore
  return window.vars as VariableContextInterface;
};
