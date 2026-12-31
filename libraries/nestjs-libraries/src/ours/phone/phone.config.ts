// OURS (2026-12-27): the settings of our iPhone and Android apps
// (ours/docs/phone-apps.md). Everything is off until OURS_PHONE_APPS is
// "true". Publish the privacy wording about notifications before that.

export const phoneAppsOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_PHONE_APPS === 'true';

// Older versions than this are asked to update before they can be used.
export const oldestPhoneApp = (env: NodeJS.ProcessEnv = process.env) => env.OURS_PHONE_APPS_OLDEST || '1.0.0';

export interface AppleKeys {
  key: string;
  keyId: string;
  teamId: string;
  bundleId: string;
}

// Apple's push service: a .p8 key from the developer account, its id, the
// team's id and the app's own id. Null until all four are set. A key pasted
// into one line keeps its line breaks as \n.
export const appleKeys = (env: NodeJS.ProcessEnv = process.env): AppleKeys | null => {
  const key = (env.OURS_APPLE_PUSH_KEY || '').replace(/\\n/g, '\n').trim();
  const keyId = env.OURS_APPLE_PUSH_KEY_ID || '';
  const teamId = env.OURS_APPLE_TEAM_ID || '';
  const bundleId = env.OURS_IPHONE_APP_ID || '';
  return key && keyId && teamId && bundleId ? { key, keyId, teamId, bundleId } : null;
};

export interface GoogleKeys {
  email: string;
  key: string;
  projectId: string;
}

// Google's push service: the JSON of a service account that may only send
// messages. Null until it is set, and when it can't be read.
export const googleKeys = (env: NodeJS.ProcessEnv = process.env): GoogleKeys | null => {
  try {
    const { client_email: email, private_key: key, project_id: projectId } = JSON.parse(env.OURS_GOOGLE_PUSH_ACCOUNT || '{}');
    return email && key && projectId ? { email, key, projectId } : null;
  } catch {
    return null;
  }
};
