import { APIRequestContext, Page, expect } from '@playwright/test';
import { Client } from 'pg';

export const BACKEND = process.env.E2E_BACKEND_URL || 'http://localhost:3000';

// Reads and changes the local test database directly, for set-up and checks
// the app doesn't show (E2E_DATABASE_URL, default: the local dev database).
const DATABASE_URL =
  process.env.E2E_DATABASE_URL ||
  'postgresql://postiz-local:postiz-local-pwd@localhost:5432/postiz-db-local';

export const query = async <T = any>(sql: string, params: unknown[]) => {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(sql, params)).rows as T[];
  } finally {
    await client.end();
  }
};

// Fresh test account per run (local dev only, never a real person).
// `landing` is where the app goes afterwards: the plan screen with OURS_BILLING_MODE=autumn.
export const signUp = async (page: Page, landing = /\/launches/) => {
  const email = `e2e-${Date.now()}-${Math.round(Math.random() * 1e6)}@example.test`;
  await page.goto('/auth');
  await page.fill('input[placeholder="Email Address"]', email);
  await page.fill('input[placeholder="Password"]', `E2e-${Date.now()}!`);
  await page.fill('input[placeholder="Company"]', 'E2E Test Cafe');
  await page.getByText('Create Account').click();
  await page.waitForURL(landing, { timeout: 120_000 });
  return email;
};

// The add-channel list as the backend serves it to this signed-in user.
export const providerIdentifiers = async (
  page: Page,
  request: APIRequestContext
) => {
  const cookies = await page.context().cookies();
  const auth = cookies.find((c) => c.name === 'auth')?.value;
  expect(auth, 'signed-in auth cookie').toBeTruthy();
  const res = await request.get(`${BACKEND}/integrations`, {
    headers: { auth: auth! },
  });
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  return (body.social as { identifier: string }[]).map((p) => p.identifier);
};

// Milestone 6: UK dates depend on today's date, so tests that count posts
// turn them off; seasonal.spec.ts tests them on their own.
export const setUkDates = async (page: Page, body: { nation?: string; enabled?: boolean }) => {
  const auth = (await page.context().cookies()).find((c) => c.name === 'auth')?.value;
  const res = await page.request.put(`${BACKEND}/ours/seasonal/settings`, {
    headers: { auth: auth!, 'content-type': 'application/json' },
    data: body,
  });
  expect(res.ok()).toBeTruthy();
  return res.json();
};

// A channel of another platform, copied from the organisation's Sandbox
// channel row, so it has every column a connected channel has.
export const addChannel = async (sandboxId: string, providerIdentifier: string, name: string) => {
  const columns = (
    await query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_name = 'Integration'`,
      []
    )
  ).map((c) => c.column_name);
  const set: Record<string, string> = {
    id: `e2e-${providerIdentifier}-${Date.now()}`,
    internalId: String(Date.now()), // a Facebook Page ID is a number
    name,
    providerIdentifier,
  };
  const keys = Object.keys(set);
  const copied = columns.filter((c) => !keys.includes(c));
  await query(
    `insert into "Integration" (${[...keys, ...copied].map((c) => `"${c}"`).join(', ')})
     select ${keys.map((_, i) => `$${i + 2}`).join(', ')}, ${copied.map((c) => `"${c}"`).join(', ')}
     from "Integration" where id = $1`,
    [sandboxId, ...keys.map((k) => set[k])]
  );
  return set.id;
};
