// OURS: account closure never removes a business while a payment for it is
// open, renewing or unclear, and no payment page opens for a business once
// its closure has begun (pre-launch, 12/12/2026). These run the real account
// routes (UsersController, UsersService), PlanService, PlanRepository and our
// Stripe provider over an in-memory database and a synthetic Stripe client
// that keeps its payment pages and subscriptions in memory: nothing leaves
// the test. Organisations, logout and upstream's own payments are test
// doubles. plan.closure.db.spec.ts runs the race on a real PostgreSQL.
// Each payment page settles only its own record, from a signed Checkout event
// carrying that page's id: never from a subscription appearing (12/12/2026).
// A completed page is tied to the subscription its signed event names, and
// settles with a decision about that subscription, whichever comes first.
// Who owns each business is read from the memberships in that database: a
// business goes with the account unless another owner can still look after
// it (membership enabled, account activated and not deleted), and the last
// check leaves the shared ones in the same step as it closes the rest.
// Right before upstream's cancellation the businesses are checked again and
// held, so no payment page opens for them while upstream cancels. Each
// closure attempt holds them with its own token (two tabs of one account are
// two attempts), checks again before each cancellation call, and lets go of
// or closes with its own hold only; a hold doesn't lapse while a call may run.
import { monthlyPrice, paidSubscription } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe.fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { Logger } from '@nestjs/common';
import { UsersController } from '@gitroom/backend/api/routes/users.controller';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { PAID_PLANS, stripeLookupKey } from '@gitroom/nestjs-libraries/ours/plans/plans.config';

vi.mock('@gitroom/helpers/auth/auth.service', () => ({ AuthService: {} }));
vi.mock('@gitroom/nestjs-libraries/services/exception.filter', () => ({ HttpForbiddenException: Error }));
// the provider PlanService picks is ours, over the synthetic Stripe client
const provider = vi.hoisted(() => ({ stripe: null as unknown }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/plan.payment', async (original) => {
  const { StripePaymentProvider } = await import('@gitroom/nestjs-libraries/ours/plans/plan.stripe');
  return {
    ...(await original<typeof import('@gitroom/nestjs-libraries/ours/plans/plan.payment')>()),
    paymentProviderFor: (mode: string) => (mode === 'stripe' ? new StripePaymentProvider(provider.stripe as Stripe) : null),
  };
});

type Row = Record<string, any>;
type Tables = {
  oursPlanSubscription: Row[];
  oursBillingSubscription: Row[];
  oursCheckoutReservation: Row[];
  // upstream's memberships, each with the parts of its user the check reads
  userOrganization: Row[];
  // what a person is asked to look at
  oursBillingReview: Row[];
  // the local copy of Autumn's plans
  oursAutumnCustomer: Row[];
};

// Made-up Checkout Session ids shaped like Stripe's test ones
// (cs_test_a1 and 56 letters and digits), and what we keep of one.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const sessionId = (seed: string | number) =>
  `cs_test_a1${[...createHash('sha512').update(`fictional checkout ${seed}`).digest()]
    .slice(0, 56)
    .map((b) => ALPHABET[b % ALPHABET.length])
    .join('')}`;
const digest = (id: string) => createHash('sha256').update(id).digest('hex');

const same = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : (a ?? null) === (b ?? null);
const test = (value: any, want: any): boolean => {
  if (want && typeof want === 'object' && !(want instanceof Date)) {
    if ('not' in want) return !same(value, want.not);
    if ('gt' in want) return value > want.gt;
    if ('lte' in want) return value !== null && value !== undefined && value <= want.lte;
    if ('in' in want) return want.in.some((w: unknown) => same(value, w));
  }
  return same(value, want);
};
const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, want]) =>
    key === 'OR'
      ? (want as Row[]).some((w) => matches(row, w))
      : key === 'NOT'
        ? Array.isArray(want)
          ? want.every((w) => !matches(row, w))
          : !matches(row, want as Row)
        : test(row[key], want)
  );
const pick = (row: Row | undefined, select?: Row) =>
  !row ? null : select ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k]])) : { ...row };
const write = (row: Row, data: Row = {}) => {
  for (const [key, value] of Object.entries(data)) {
    row[key] =
      value && typeof value === 'object' && !(value instanceof Date)
        ? 'increment' in value
          ? row[key] + value.increment
          : row[key] - value.decrement
        : value;
  }
  row.updatedAt = new Date();
  return row;
};
const UNIQUE: Record<keyof Tables, string[]> = {
  oursPlanSubscription: ['organizationId'],
  oursBillingSubscription: ['paymentProvider', 'externalId'],
  oursCheckoutReservation: ['paymentProvider', 'sessionDigest'],
  userOrganization: ['userId', 'organizationId'],
  oursBillingReview: ['paymentProvider', 'kind', 'reference'],
  oursAutumnCustomer: ['organizationId'],
};
const DEFAULTS: Record<keyof Tables, () => Row> = {
  oursPlanSubscription: () => ({
    paymentProvider: 'none',
    externalId: null,
    trialEndsAt: null,
    startedAt: new Date(),
    billingRevision: 0,
    closedAt: null,
    closingBy: null,
    closingUntil: null,
  }),
  oursBillingSubscription: () => ({
    terminal: false,
    endedAt: null,
    liveRevision: 0,
    endedRevision: null,
    latestEndedAt: null,
    decided: false,
  }),
  oursCheckoutReservation: () => ({ sessionDigest: null, outcome: null, externalId: null, settledAt: null }),
  userOrganization: () => ({ role: 'USER', disabled: false, user: { activated: true, deletedAt: null } }),
  oursBillingReview: () => ({ resolvedAt: null, resolution: null }),
  oursAutumnCustomer: () => ({ state: 'ready', status: 'none', planId: null }),
};
// as in PostgreSQL, rows that leave part of a unique key empty never clash
const clash = (name: keyof Tables, rows: Row[], row: Row) =>
  rows.some((r) => r !== row && r.id !== row.id && UNIQUE[name].every((k) => row[k] != null && same(r[k], row[k])));
const unique = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

// An in-memory database with the parts of Prisma these use. Like row locks
// on one organisation's plan row, but over the whole store: one transaction
// or write at a time, and the next waits. A transaction works on its own
// copy, committed when it finishes and dropped when it fails, so reads
// outside it only see what was committed. onCall runs before a call with
// its arguments (to pause it, or record it); failNext makes the next call
// to one method fail.
const memoryDb = () => {
  let committed: Tables = {
    oursPlanSubscription: [],
    oursBillingSubscription: [],
    oursCheckoutReservation: [],
    userOrganization: [],
    oursBillingReview: [],
    oursAutumnCustomer: [],
  };
  let queue: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(run: () => Promise<T>): Promise<T> => {
    const turn = queue.then(run);
    queue = turn.catch(() => undefined);
    return turn;
  };
  const watchers: Array<(call: string, args: Row) => unknown> = [];
  const failures: string[] = [];
  const before = async (call: string, args: Row) => {
    for (const watch of [...watchers]) await watch(call, args);
    if (failures[0] === call) {
      failures.shift();
      throw new Error(`${call} failed`);
    }
  };
  const models = (tables: () => Tables, writing: <T>(run: () => Promise<T>) => Promise<T>) => {
    const model = (name: keyof Tables) => {
      const rows = () => tables()[name];
      const insert = (data: Row) => {
        const row = { id: randomUUID(), ...DEFAULTS[name](), createdAt: new Date(), ...data, updatedAt: new Date() };
        if (clash(name, rows(), row)) throw unique();
        rows().push(row);
        return row;
      };
      const read = (method: string) => async (args: Row) => {
        await before(`${name}.${method}`, args);
        const found = rows().filter((r) => matches(r, args.where || {}));
        if (method === 'count') return args.take === undefined ? found.length : Math.min(found.length, args.take);
        return method === 'findMany' ? found.map((r) => pick(r, args.select)) : pick(found[0], args.select);
      };
      const change = (method: string, run: (args: Row) => unknown) => (args: Row) =>
        writing(async () => {
          await before(`${name}.${method}`, args);
          return run(args);
        });
      return {
        findUnique: read('findUnique'),
        findFirst: read('findFirst'),
        findMany: read('findMany'),
        count: read('count'),
        create: change('create', ({ data, select }) => pick(insert(data), select)),
        upsert: change('upsert', ({ where, create, update, select }) => {
          const found = rows().find((r) => matches(r, where));
          return pick(found ? write(found, update) : insert(create), select);
        }),
        update: change('update', ({ where, data, select }) => {
          const found = rows().find((r) => matches(r, where));
          if (!found) throw Object.assign(new Error('Record to update not found.'), { code: 'P2025' });
          return pick(write(found, data), select);
        }),
        updateMany: change('updateMany', ({ where, data }) => {
          const found = rows().filter((r) => matches(r, where));
          if (found.some((r) => clash(name, rows(), write({ ...r }, data)))) throw unique();
          found.forEach((r) => write(r, data));
          return { count: found.length };
        }),
        deleteMany: change('deleteMany', ({ where }) => {
          const kept = rows().filter((r) => !matches(r, where || {}));
          const count = rows().length - kept.length;
          rows().splice(0, rows().length, ...kept);
          return { count };
        }),
        createMany: change('createMany', ({ data, skipDuplicates }) => {
          let count = 0;
          for (const d of data as Row[]) {
            if (clash(name, rows(), d)) {
              if (!skipDuplicates) throw unique();
              continue;
            }
            insert(d);
            count++;
          }
          return { count };
        }),
      };
    };
    return {
      organization: { count: async ({ where }: Row) => Number(where.id === 'sole') },
      oursPlanSubscription: model('oursPlanSubscription'),
      oursBillingSubscription: model('oursBillingSubscription'),
      oursCheckoutReservation: model('oursCheckoutReservation'),
      userOrganization: model('userOrganization'),
      oursBillingReview: model('oursBillingReview'),
      oursAutumnCustomer: model('oursAutumnCustomer'),
      // the channel pictures listed as they close (plan.closure.db.spec.ts)
      integration: { findMany: async () => [] as Row[] },
      oursFileRemoval: { createMany: async () => ({ count: 0 }) },
    };
  };
  const db = {
    ...models(() => committed, exclusive),
    // the plan screen's usage and fair-use lookups
    oursUsageCounter: { findMany: async () => [] as Row[] },
    oursAiUsage: { aggregate: async () => ({ _sum: { costUsd: null as number | null } }) },
    $transaction: <T>(run: (tx: unknown) => Promise<T>) =>
      exclusive(async () => {
        await before('$transaction', {});
        const work = structuredClone(committed);
        const out = await run(models(() => work, (inside) => inside()));
        committed = work;
        return out;
      }),
  };
  return {
    db,
    onCall: (watch: (call: string, args: Row) => unknown) => watchers.push(watch),
    failNext: (call: string) => failures.push(call),
    plan: (orgId: string) => committed.oursPlanSubscription.find((r) => r.organizationId === orgId),
    billing: (orgId: string) => committed.oursBillingSubscription.filter((r) => r.organizationId === orgId),
    reviews: (orgId: string) => committed.oursBillingReview.filter((r) => r.organizationId === orgId),
    // the organisation's payment page records, and how many still hold closure
    checkouts: (orgId: string) => committed.oursCheckoutReservation.filter((r) => r.organizationId === orgId),
    open: (orgId: string) =>
      committed.oursCheckoutReservation.filter((r) => r.organizationId === orgId && r.settledAt === null).length,
    // who is in the business, and as what
    members: (orgId: string) => committed.userOrganization.filter((r) => r.organizationId === orgId),
    memberships: (userId: string) => committed.userOrganization.filter((r) => r.userId === userId),
    // a membership, once: user is what the check reads of the account
    seedMember: (organizationId: string, userId: string, role: string, over: Row = {}) => {
      if (!committed.userOrganization.some((r) => r.organizationId === organizationId && r.userId === userId)) {
        committed.userOrganization.push({ id: randomUUID(), ...DEFAULTS.userOrganization(), organizationId, userId, role, ...over });
      }
    },
    leave: (organizationId: string, userId: string) => {
      committed.userOrganization = committed.userOrganization.filter(
        (r) => !(r.organizationId === organizationId && r.userId === userId)
      );
    },
    snapshot: () => structuredClone(committed),
    seedAutumn: (row: Row) =>
      committed.oursAutumnCustomer.push({ id: randomUUID(), ...DEFAULTS.oursAutumnCustomer(), ...row }),
    autumn: (organizationId: string) => committed.oursAutumnCustomer.find((r) => r.organizationId === organizationId),
    seedPlan: (row: Row) =>
      committed.oursPlanSubscription.push({ id: randomUUID(), ...DEFAULTS.oursPlanSubscription(), ...row }),
    seedBilling: (row: Row) =>
      committed.oursBillingSubscription.push({ id: randomUUID(), ...DEFAULTS.oursBillingSubscription(), observedAt: new Date(0), ...row }),
    seedCheckout: (row: Row) =>
      committed.oursCheckoutReservation.push({
        id: randomUUID(),
        ...DEFAULTS.oursCheckoutReservation(),
        paymentProvider: 'stripe',
        createdAt: new Date(0),
        updatedAt: new Date(0),
        ...row,
      }),
  };
};
type MemoryDb = ReturnType<typeof memoryDb>;

const WEBHOOK_SECRET = 'whsec_closure_test';
const starter = PAID_PLANS[0];
const signer = new Stripe('sk_test_x');

// A Stripe client with only the calls our provider makes. It keeps the
// payment pages it opened (each with its own made-up Checkout Session id) and
// the subscriptions paying for one makes. Webhook signatures are checked by
// Stripe's own library, offline.
const syntheticStripe = () => {
  const subscriptions = new Map<string, Row>();
  const pages: Row[] = [];
  const calls = {
    checkout: vi.fn(async (params: Row) => {
      const id = sessionId(pages.length + 1);
      pages.push({ ...params, id });
      return { id, url: `https://checkout.stripe.test/${pages.length}` };
    }),
    portal: vi.fn(async (_params: Row) => ({ url: 'https://billing.stripe.test/portal' })),
  };
  const client = {
    webhooks: signer.webhooks,
    prices: {
      list: async ({ lookup_keys }: { lookup_keys: string[] }) => ({
        data: PAID_PLANS.filter((p) => stripeLookupKey(p.key) === lookup_keys[0]).map((p) => monthlyPrice(p)),
      }),
    },
    customers: {
      search: async () => ({ data: [] as Row[] }),
      create: async () => ({ id: 'cus_1' }),
      retrieve: async (id: string) => ({ id, livemode: false, metadata: { organizationId: 'sole' } }),
    },
    subscriptions: {
      list: async () => ({
        has_more: false,
        data: [...subscriptions.values()].filter((s) => ['active', 'trialing', 'past_due'].includes(s.status)),
      }),
      retrieve: async (id: string) => {
        const found = subscriptions.get(id);
        if (!found) throw Object.assign(new Error('No such subscription'), { code: 'resource_missing' });
        return structuredClone(found);
      },
    },
    checkout: { sessions: { create: calls.checkout } },
    billingPortal: { sessions: { create: calls.portal } },
  };
  // a subscription on Stripe, for the organisation and plan in metadata
  const add = (id: string, metadata: Row, change: Row = {}) => {
    subscriptions.set(id, {
      ...paidSubscription({ id, metadata }, PAID_PLANS.find((p) => p.key === metadata.plan)),
      billing_cycle_anchor: Math.floor(Date.now() / 1000),
      ...change,
    });
    return id;
  };
  // the owner pays on an open page: Stripe makes the subscription
  const pay = (page: number, id = `sub_${page + 1}`) => add(id, pages[page].metadata);
  const set = (id: string, change: Row) => Object.assign(subscriptions.get(id)!, change);
  // what a Checkout event says about one of the pages
  const session = (page: number, over: Row) => ({
    object: 'checkout.session',
    id: pages[page].id,
    mode: 'subscription',
    client_reference_id: pages[page].client_reference_id,
    metadata: pages[page].metadata,
    ...over,
  });
  const completed = (page: number, subscription: string, over: Row = {}) =>
    session(page, { status: 'complete', payment_status: 'paid', subscription, ...over });
  const expired = (page: number, over: Row = {}) =>
    session(page, { status: 'expired', payment_status: 'unpaid', subscription: null, ...over });
  return { client, calls, pages, add, pay, set, completed, expired };
};
type SyntheticStripe = ReturnType<typeof syntheticStripe>;

// a signed Stripe event, delivered to our webhook (secret: sign with another
// secret, as a forged event would be)
const deliver = (plans: PlanService, type: string, object: Row, secret = WEBHOOK_SECRET) => {
  const payload = JSON.stringify({ id: `evt_${randomUUID()}`, object: 'event', type, data: { object } });
  const header = signer.webhooks.generateTestHeaderString({ payload, secret });
  return plans.paymentWebhook('stripe', Buffer.from(payload), header);
};
const OK = { ok: true, retry: false };
const RETRY = { ok: false, retry: true };

const owner = { role: 'SUPERADMIN', user: { id: 'owner' } };
const otherOwner = { role: 'SUPERADMIN', user: { id: 'other' } };
const member = { role: 'USER', user: { id: 'member' } };
const org = (id: string, role = 'SUPERADMIN') => ({ id, users: [{ role, disabled: false }] });

// The account routes and plan screen for one owner (userId), over a
// database. A second call over the same database is the same app after a
// restart, or another owner's. memberships: the businesses the owner is in,
// and as what; "shared" also has another owner who can look after it.
const appOver = (store: MemoryDb, memberships = [org('sole')], userId = 'owner') => {
  for (const { id, users: [{ role }] } of memberships) {
    store.seedMember(id, userId, role);
    if (id === 'shared') store.seedMember(id, userId === 'other' ? 'owner' : 'other', 'SUPERADMIN');
  }
  const model = { model: store.db } as never;
  const plansRepo = new PlanRepository(model, model, model, model);
  const plans = new PlanService(plansRepo, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);
  const organisations = {
    // upstream's read of the user's businesses, from the same memberships
    getOrgsByUserId: vi.fn(async () =>
      store.memberships(userId).map((m) => ({ id: m.organizationId, users: [{ role: m.role, disabled: m.disabled }] }))
    ),
    getTeam: vi.fn(async (id: string) => ({ users: id === 'shared' ? [owner, otherOwner] : [owner, member] })),
    deleteTeamMember: vi.fn(),
    deleteOrganization: vi.fn(),
  };
  const users = { deleteAccount: vi.fn() };
  const integrations = { deleteIntegrationsForAccount: vi.fn() };
  const payments = { cancelAllSubscriptions: vi.fn() };
  const service = new UsersService(users as never, organisations as never, integrations as never, plansRepo, null as never);
  const controller = new UsersController(null as never, payments as never, null as never, null as never, service, null as never);
  const logout = vi.spyOn(controller, 'logout').mockImplementation(() => undefined);
  const user = { id: userId } as never;
  const preview = () => controller.getDeleteAccountInfo(user);
  const remove = (path = '/user/delete-account') =>
    controller.deleteAccount(user, { method: 'POST', path, org: { id: 'current' }, cookies: {}, headers: {} } as never, {} as never);
  // the owner picks a plan on Plan and usage
  const choose = (orgId = 'sole', plan = starter.key) => plans.changePlan(orgId, plan, true, 'owner@bakery.test');
  const removed = (orgId = 'sole') => {
    expect(organisations.deleteOrganization).toHaveBeenCalledWith(orgId);
    expect(users.deleteAccount).toHaveBeenCalledWith(userId);
  };
  const unchanged = () => {
    expect(organisations.deleteTeamMember).not.toHaveBeenCalled();
    expect(organisations.deleteOrganization).not.toHaveBeenCalled();
    expect(integrations.deleteIntegrationsForAccount).not.toHaveBeenCalled();
    expect(users.deleteAccount).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
  };
  return { plans, repo: plansRepo, organisations, users, integrations, payments, preview, remove, choose, removed, unchanged };
};

const blocked = { response: { statusCode: 409, deletionBlocked: 'subscription' } };
const pending = { response: { statusCode: 409, deletionBlocked: 'pending' } };
const unavailable = { response: { statusCode: 503, deletionBlocked: 'unverified' } };
const inactiveOwner = { response: { statusCode: 409, deletionBlocked: 'owner' } };
const notCancelled = { status: 400, message: expect.stringContaining('Could not cancel your subscription') };
const unheld: { closingBy: null; closingUntil: null } = { closingBy: null, closingUntil: null };
const closing = { status: 409, message: expect.stringContaining('This business is being closed') };

const day = 86_400_000;
// the tests' clock (tables below are built before it is set)
const NOW = new Date('2030-02-01T10:00:00Z');
type Plan = { plan: string; paymentProvider: string; externalId: string | null; trialEndsAt: Date | null };
const stripePlan: Plan = { plan: 'growth', paymentProvider: 'stripe', externalId: 'sub_example', trialEndsAt: null };
const ended: Plan = { ...stripePlan, plan: 'trial', trialEndsAt: new Date(0) };
const trial: Plan = { ...ended, paymentProvider: 'none', externalId: null };
const record = (over: Row = {}) => ({
  organizationId: 'sole',
  paymentProvider: 'stripe',
  externalId: 'sub_example',
  state: 'ended',
  terminal: true,
  ...over,
});

let logs: { log: ReturnType<typeof vi.spyOn>; warn: ReturnType<typeof vi.spyOn>; error: ReturnType<typeof vi.spyOn> };
let stripe: SyntheticStripe;

// The provider's id for a payment page is only ever kept as a digest, and
// never logged or answered by our API (Stripe's own page link aside).
const keptPrivate = (store: MemoryDb, answers: unknown[], ...ids: string[]) => {
  const kept = JSON.stringify(store.snapshot());
  const logged = JSON.stringify([logs.log.mock.calls, logs.warn.mock.calls, logs.error.mock.calls]);
  const answered = JSON.stringify(answers);
  for (const id of ids) {
    expect(kept).not.toContain(id);
    expect(logged).not.toContain(id);
    expect(answered).not.toContain(id);
  }
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  logs = {
    log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
    warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  };
  stripe = syntheticStripe();
  provider.stripe = stripe.client;
  Object.assign(process.env, {
    OURS_BILLING_MODE: 'stripe',
    OURS_STRIPE_SECRET_KEY: 'sk_test_x',
    OURS_STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete process.env.OURS_BILLING_MODE;
  delete process.env.OURS_STRIPE_SECRET_KEY;
  delete process.env.OURS_STRIPE_WEBHOOK_SECRET;
});

describe('account closure billing check', () => {
  it('checks all owned organisations before even the first cancellation, independent of URL and current org', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'free', ...trial });
    store.seedPlan({ organizationId: 'paid', ...stripePlan });
    const read: string[] = [];
    store.onCall((call, args) => call === 'oursPlanSubscription.findUnique' && read.push(args.where.organizationId));
    const { payments, remove, unchanged } = appOver(store, [org('current', 'ADMIN'), org('free'), org('shared'), org('paid')]);
    await expect(remove('/api/USER/DELETE-ACCOUNT/')).rejects.toMatchObject(blocked);
    // the shared one too, though only the other two would go
    expect(read).toEqual(['free', 'shared', 'paid']);
    expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    unchanged();
  });

  it('leaves co-owned organisations and ordinary memberships alone, even if subscribed', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'shared', ...stripePlan });
    store.seedPlan({ organizationId: 'current', ...stripePlan, externalId: 'sub_other' });
    const { organisations, users, payments, remove } = appOver(store, [org('shared'), org('current', 'USER')]);
    await remove();
    expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    expect(organisations.deleteOrganization).not.toHaveBeenCalled();
    // the owner left the shared one in the closure step; upstream removes the ordinary membership
    expect(store.members('shared').map((m) => m.userId)).toEqual(['other']);
    expect(organisations.deleteTeamMember.mock.calls).toEqual([['current', 'owner']]);
    expect(users.deleteAccount).toHaveBeenCalledWith('owner');
    // their billing stays with the other owner, and they can still pay
    expect(store.plan('shared')).toMatchObject({ closedAt: null });
    expect(store.plan('current')).toMatchObject({ closedAt: null });
  });

  it.each([
    ['no plan row', null, []],
    ['plain trial', { ...trial, trialEndsAt: new Date(NOW.getTime() + day) }, []],
    ['expired trial', trial, []],
    ['simulated payment', { ...trial, plan: 'pro', paymentProvider: 'test' }, []],
    ['manual allowance', { ...trial, plan: 'starter' }, []],
    ['manual provider', { ...trial, plan: 'growth', paymentProvider: 'manual' }, []],
    ['a cancelled plan, on record as over for good', ended, [record()]],
    ['a first payment that expired unpaid', trial, [record({ externalId: 'sub_never_paid' })]],
  ])('allows %s, changing nothing until the final step', async (_, row, records) => {
    const store = memoryDb();
    if (row) store.seedPlan({ organizationId: 'sole', ...row });
    records.forEach(store.seedBilling);
    const { preview, remove, removed } = appOver(store);
    const before = store.snapshot();
    await expect(preview()).resolves.toEqual({ closesBusiness: true, hasSubscription: false, hasAdditionalMembers: true });
    expect(store.snapshot()).toEqual(before);
    await remove();
    removed();
    // closed in the same step as the last check; nothing else about the plan changed
    expect(store.plan('sole')).toMatchObject({ ...(row || { plan: 'trial', paymentProvider: 'none' }), closedAt: new Date() });
  });

  it.each([
    ['an active plan', stripePlan, [], blocked],
    ['an unknown paid plan with no ID', { ...stripePlan, plan: 'legacy', externalId: null }, [], blocked],
    ['a paused subscription', ended, [record({ terminal: false })], blocked],
    ['an unpaid subscription', ended, [record({ terminal: false })], blocked],
    ['a second subscription still live', ended, [record(), record({ externalId: 'sub_2', state: 'live', terminal: false })], blocked],
    ['a live subscription the plan isn’t on yet', trial, [record({ externalId: 'sub_new', state: 'live', terminal: false })], blocked],
    ['an ended plan from before billing was recorded', ended, [], unavailable],
    ['an ended plan whose record isn’t final', ended, [record({ externalId: 'sub_other' })], unavailable],
    ['unconfirmed end', { ...ended, trialEndsAt: null }, [record()], unavailable],
    ['future end', { ...ended, trialEndsAt: new Date(NOW.getTime() + day) }, [record()], unavailable],
    ['invalid end', { ...ended, trialEndsAt: new Date(NaN) }, [record()], unavailable],
    ['ambiguous provider', { ...stripePlan, paymentProvider: 'none' }, [], unavailable],
    ['unknown provider', { ...trial, paymentProvider: 'unknown' }, [], unavailable],
  ])('stops both the preview and a direct POST for %s', async (_, row, records, error) => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...row });
    records.forEach(store.seedBilling);
    const { payments, preview, remove, unchanged } = appOver(store);
    const before = store.snapshot();
    await expect(preview()).rejects.toMatchObject(error);
    await expect(remove()).rejects.toMatchObject(error);
    expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    unchanged();
    expect(store.snapshot()).toEqual(before);
  });

  it('stops both the preview and a direct POST while a payment page is open, tied to its page or not', async () => {
    const settled = [
      { sessionDigest: digest(sessionId('paid')), outcome: 'completed', externalId: 'sub_paid', settledAt: new Date(0) },
      { sessionDigest: digest(sessionId('expired')), outcome: 'expired', settledAt: new Date(0) },
    ];
    for (const page of [{ sessionDigest: digest(sessionId('open')) }, { sessionDigest: null }, null]) {
      const store = memoryDb();
      store.seedPlan({ organizationId: 'sole', ...trial });
      // pages with their outcome on record don't count, nor another business's
      [...settled, ...(page ? [page] : [])].forEach((p) => store.seedCheckout({ organizationId: 'sole', ...p }));
      store.seedCheckout({ organizationId: 'elsewhere', sessionDigest: digest(sessionId('elsewhere')) });
      const { payments, preview, remove, removed, unchanged } = appOver(store);
      const before = store.snapshot();
      if (!page) {
        await expect(preview()).resolves.toMatchObject({ hasSubscription: false });
        await remove();
        removed();
        continue;
      }
      await expect(preview()).rejects.toMatchObject(pending);
      await expect(remove()).rejects.toMatchObject(pending);
      expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
      unchanged();
      expect(store.snapshot()).toEqual(before);
    }
  });

  it('refuses before cancellation if ownership or any plan cannot be checked', async () => {
    const store = memoryDb();
    const { organisations, payments, remove, unchanged } = appOver(store, [org('a'), org('b')]);
    organisations.getOrgsByUserId.mockRejectedValueOnce(new Error('read failed'));
    await expect(remove()).rejects.toMatchObject(unavailable);
    // upstream's read still says owner, but the memberships no longer do:
    // gone altogether, or no longer an owner
    organisations.getOrgsByUserId.mockResolvedValueOnce([org('a'), org('b'), org('gone')]);
    await expect(remove()).rejects.toMatchObject(unavailable);
    store.members('b')[0].role = 'ADMIN';
    organisations.getOrgsByUserId.mockResolvedValueOnce([org('a'), org('b')]);
    await expect(remove()).rejects.toMatchObject(unavailable);
    store.members('b')[0].role = 'SUPERADMIN';
    store.failNext('userOrganization.findMany');
    await expect(remove()).rejects.toMatchObject(unavailable);
    store.failNext('oursBillingSubscription.findMany');
    await expect(remove()).rejects.toMatchObject(unavailable);
    expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    unchanged();
  });

  it('ignores a stale successful preview', async () => {
    const store = memoryDb();
    const { payments, preview, remove, unchanged } = appOver(store);
    await preview();
    store.seedPlan({ organizationId: 'sole', ...stripePlan });
    await expect(remove()).rejects.toMatchObject(blocked);
    expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    unchanged();
  });

  it('rechecks after upstream billing, before removing any memberships or data', async () => {
    const store = memoryDb();
    const { plans, payments, remove, unchanged } = appOver(store, [org('current', 'USER'), org('sole')]);
    // a subscription Stripe confirms while upstream cancels its own billing
    stripe.add('sub_late', { organizationId: 'sole', plan: starter.key });
    payments.cancelAllSubscriptions.mockImplementation(async () => {
      expect(await deliver(plans, 'customer.subscription.created', { object: 'subscription', id: 'sub_late' })).toEqual(OK);
    });
    await expect(remove()).rejects.toMatchObject(blocked);
    unchanged();
    expect(store.plan('sole')).toMatchObject({ plan: starter.key, closedAt: null, ...unheld });
  });

  it('closes nothing and removes nothing if the final step fails', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...trial });
    let checks = 0;
    store.onCall((call) => {
      // the final step is the fourth check: after the preview, the one that
      // holds the business and the one right before upstream's cancellation
      if (call === '$transaction' && ++checks === 4) throw new Error('database gone');
    });
    const { payments, remove, unchanged } = appOver(store);
    await expect(remove()).rejects.toMatchObject(unavailable);
    expect(payments.cancelAllSubscriptions.mock.calls).toEqual([['sole']]);
    unchanged();
    // and the business takes payments again
    expect(store.plan('sole')).toMatchObject({ closedAt: null, ...unheld });
    expect(store.checkouts('sole')).toEqual([]);
  });

  it('checks newly sole-owned organisations when deletion recalculates ownership', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'shared', ...stripePlan });
    const { payments, remove, unchanged } = appOver(store, [org('shared')]);
    // the other owner leaves between the preview and the check before upstream's cancellation
    let checks = 0;
    store.onCall((call) => call === '$transaction' && ++checks === 2 && store.leave('shared', 'other'));
    await expect(remove()).rejects.toMatchObject(blocked);
    expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    unchanged();
    expect(store.members('shared').map((m) => m.userId)).toEqual(['owner']);
  });

  it('refuses when the businesses that would go aren’t the ones upstream cancelled for, then goes on a retry', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'shared', ...trial });
    const app = appOver(store, [org('shared')]);
    // the other owner leaves while upstream cancels: after the check before
    // it, and before the last one
    let checks = 0;
    store.onCall((call) => call === '$transaction' && ++checks === 3 && store.leave('shared', 'other'));
    // nothing about billing stops it, but upstream never cancelled for this business
    await expect(app.remove()).rejects.toMatchObject(unavailable);
    expect(app.payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    app.unchanged();
    expect(store.plan('shared')).toMatchObject({ closedAt: null });
    // trying again checks it from the start, cancels upstream's billing for it, then closes it
    await app.remove();
    expect(app.payments.cancelAllSubscriptions.mock.calls).toEqual([['shared']]);
    app.removed('shared');
    expect(store.plan('shared')).toMatchObject({ closedAt: new Date() });
  });

  it('closes all of the owner’s businesses or none of them', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'a', ...trial });
    store.seedPlan({ organizationId: 'b', ...trial });
    const app = appOver(store, [org('a'), org('b'), org('shared')]);
    // while upstream cancels its own billing: no payment page opens for b in
    // another tab, but Stripe confirms a subscription for it made elsewhere.
    // The final step sees it.
    app.payments.cancelAllSubscriptions.mockImplementation(async (id: string) => {
      if (id !== 'b') return;
      await expect(app.choose('b')).rejects.toMatchObject(closing);
      expect(stripe.calls.portal).not.toHaveBeenCalled();
      stripe.add('sub_b', { organizationId: 'b', plan: starter.key });
      expect(await deliver(app.plans, 'customer.subscription.created', { object: 'subscription', id: 'sub_b' })).toEqual(OK);
    });
    await expect(app.remove()).rejects.toMatchObject(blocked);
    app.unchanged();
    expect(stripe.calls.checkout).not.toHaveBeenCalled();
    expect([store.plan('a'), store.plan('b')]).toEqual([
      expect.objectContaining({ closedAt: null, ...unheld }),
      expect.objectContaining({ closedAt: null, ...unheld }),
    ]);
    // nor left the business it shares
    expect(store.members('shared').map((m) => m.userId)).toEqual(['owner', 'other']);
    // Business a has no subscription. The single customer fixture would otherwise return b's.
    vi.spyOn(stripe.client.subscriptions, 'list').mockResolvedValueOnce({ data: [], has_more: false });
    await expect(app.choose('a')).resolves.toMatchObject({ redirect: expect.any(String) });
  });

  it('holds the businesses that go while upstream cancels, and lets go when its cancellation fails', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...trial });
    const app = appOver(store);
    app.payments.cancelAllSubscriptions.mockImplementationOnce(async () => {
      // held for this attempt (its own token, not the account's id), and
      // with no time to lapse while upstream's call runs
      expect(store.plan('sole')).toMatchObject({ closingBy: expect.any(String), closingUntil: null });
      expect(store.plan('sole')!.closingBy).not.toBe('owner');
      // another tab: no payment page opens, and no plan is set by hand (test mode)
      await expect(app.choose()).rejects.toMatchObject(closing);
      expect(await app.repo.setPlan('sole', starter.key, 'test')).toBe(false);
      throw new Error('upstream billing unavailable');
    });
    await expect(app.remove()).rejects.toMatchObject(notCancelled);
    app.unchanged();
    expect(stripe.calls.checkout).not.toHaveBeenCalled();
    expect(store.checkouts('sole')).toEqual([]);
    expect(store.plan('sole')).toMatchObject({ plan: 'trial', closedAt: null, ...unheld });
    // let go: the business takes payments again
    await expect(app.choose()).resolves.toMatchObject({ redirect: expect.any(String) });
  });

  it('refuses while another account’s closure holds a business, until that hold lapses', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...trial, closingBy: 'former', closingUntil: new Date(NOW.getTime() + 5 * 60_000) });
    const app = appOver(store);
    await expect(app.remove()).rejects.toMatchObject(unavailable);
    expect(app.payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    app.unchanged();
    // the hold is left as it was, and still refuses a payment page
    expect(store.plan('sole')).toMatchObject({ closingBy: 'former', closedAt: null });
    await expect(app.choose()).rejects.toMatchObject(closing);
    // a closure that stopped before any cancellation call holds a business for ten minutes at most
    vi.setSystemTime(new Date(NOW.getTime() + 5 * 60_000));
    await app.remove();
    app.removed();
    expect(store.plan('sole')).toMatchObject({ closedAt: new Date(), ...unheld });
  });

  it('lets a second tab of the same account neither cancel nor let go while the first one’s call runs, however long', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...trial });
    const first = appOver(store);
    const second = appOver(store);
    const running = gate();
    const answer = gate();
    first.payments.cancelAllSubscriptions.mockImplementationOnce(async () => {
      running.open();
      await answer.opened;
    });
    // were it to cancel, the second tab's call would fail and let go
    second.payments.cancelAllSubscriptions.mockRejectedValue(new Error('upstream billing unavailable'));
    const closure = first.remove();
    await running.opened;
    const held = store.plan('sole')!.closingBy;
    // long after a hold would lapse: the first call may still be running
    vi.setSystemTime(new Date(NOW.getTime() + 60 * 60_000));
    await expect(second.preview()).rejects.toMatchObject(unavailable);
    await expect(second.remove()).rejects.toMatchObject(unavailable);
    expect(second.payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    second.unchanged();
    // still the first tab's hold: no payment page opens, no plan is set by hand
    expect(store.plan('sole')).toMatchObject({ closingBy: held, closingUntil: null, closedAt: null });
    await expect(second.choose()).rejects.toMatchObject(closing);
    expect(await second.repo.setPlan('sole', starter.key, 'test')).toBe(false);
    answer.open();
    await closure;
    first.removed();
    expect(store.plan('sole')).toMatchObject({ closedAt: new Date(), ...unheld });
    expect(stripe.calls.checkout).not.toHaveBeenCalled();
  });

  it('refuses a second tab of the same account that checked before the first one held, leaving the first one’s hold', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...trial });
    const first = appOver(store);
    const second = appOver(store);
    // the second tab's preview passes, then it waits before its own hold
    const previewed = gate();
    const go = gate();
    const read = second.organisations.getOrgsByUserId.getMockImplementation()!;
    let reads = 0;
    second.organisations.getOrgsByUserId.mockImplementation(async () => {
      if (++reads === 2) {
        previewed.open();
        await go.opened;
      }
      return read();
    });
    second.payments.cancelAllSubscriptions.mockRejectedValue(new Error('upstream billing unavailable'));
    const running = gate();
    const answer = gate();
    first.payments.cancelAllSubscriptions.mockImplementationOnce(async () => {
      running.open();
      await answer.opened;
    });
    const late = second.remove();
    late.catch(() => undefined);
    await previewed.opened;
    const closure = first.remove();
    await running.opened;
    const held = store.plan('sole')!.closingBy;
    go.open();
    await expect(late).rejects.toMatchObject(unavailable);
    expect(second.payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    second.unchanged();
    expect(store.plan('sole')).toMatchObject({ closingBy: held, closingUntil: null, closedAt: null });
    await expect(second.choose()).rejects.toMatchObject(closing);
    answer.open();
    await closure;
    first.removed();
    expect(first.payments.cancelAllSubscriptions.mock.calls).toEqual([['sole']]);
  });

  it('stops an attempt whose hold lapsed before its first cancellation, without touching the hold that replaced it', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...trial });
    const first = appOver(store);
    const second = appOver(store);
    const running = gate();
    const answer = gate();
    second.payments.cancelAllSubscriptions.mockImplementationOnce(async () => {
      running.open();
      await answer.opened;
    });
    let lapsed: string | null = null;
    let replaced: Promise<unknown> | undefined;
    const read = first.organisations.getOrgsByUserId.getMockImplementation()!;
    let reads = 0;
    first.organisations.getOrgsByUserId.mockImplementation(async () => {
      // the first tab stalls after taking its hold until it lapses, and a
      // second tab of the same account starts cancelling meanwhile
      if (++reads === 3) {
        lapsed = store.plan('sole')!.closingBy;
        vi.setSystemTime(new Date(NOW.getTime() + 11 * 60_000));
        replaced = second.remove();
        await running.opened;
      }
      return read();
    });
    await expect(first.remove()).rejects.toMatchObject(unavailable);
    expect(first.payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    first.unchanged();
    // the second tab's hold is still in place, and still holds the business
    expect(lapsed).toEqual(expect.any(String));
    expect(store.plan('sole')!.closingBy).toEqual(expect.any(String));
    expect(store.plan('sole')!.closingBy).not.toBe(lapsed);
    expect(store.plan('sole')).toMatchObject({ closingUntil: null, closedAt: null });
    await expect(first.choose()).rejects.toMatchObject(closing);
    answer.open();
    await replaced;
    second.removed();
    expect(second.payments.cancelAllSubscriptions.mock.calls).toEqual([['sole']]);
  });

  it.each([
    ['fails', true, notCancelled],
    ['answers', false, unavailable],
  ])(
    'never lets a cancellation call that outlived its hold, and then %s, let go of or close with a newer attempt’s hold',
    async (_, fails, refused) => {
      const store = memoryDb();
      store.seedPlan({ organizationId: 'sole', ...trial });
      const stale = appOver(store);
      const current = appOver(store);
      const staleRunning = gate();
      const staleAnswer = gate();
      stale.payments.cancelAllSubscriptions.mockImplementationOnce(async () => {
        staleRunning.open();
        await staleAnswer.opened;
        if (fails) throw new Error('upstream billing unavailable');
      });
      const running = gate();
      const answer = gate();
      current.payments.cancelAllSubscriptions.mockImplementationOnce(async () => {
        running.open();
        await answer.opened;
      });
      const first = stale.remove();
      first.catch(() => undefined);
      await staleRunning.opened;
      // a person let go of the first attempt's hold (ours/README.md), though its call was still running
      Object.assign(store.plan('sole')!, unheld);
      const second = current.remove();
      await running.opened;
      const held = store.plan('sole')!.closingBy;
      staleAnswer.open();
      await expect(first).rejects.toMatchObject(refused);
      stale.unchanged();
      expect(store.plan('sole')).toMatchObject({ closingBy: held, closingUntil: null, closedAt: null });
      await expect(stale.choose()).rejects.toMatchObject(closing);
      answer.open();
      await second;
      current.removed();
      expect(store.plan('sole')).toMatchObject({ closedAt: new Date(), ...unheld });
    }
  );

  it('checks again before each further cancellation, and cancels nothing more once something changed', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'a', ...trial });
    store.seedPlan({ organizationId: 'b', ...trial });
    const app = appOver(store, [org('a'), org('b')]);
    app.payments.cancelAllSubscriptions.mockImplementation(async (id: string) => {
      // while upstream cancels for a, b gets another owner who hasn't activated yet
      if (id === 'a') store.seedMember('b', 'invited', 'SUPERADMIN', { user: { activated: false, deletedAt: null } });
    });
    await expect(app.remove()).rejects.toMatchObject(inactiveOwner);
    expect(app.payments.cancelAllSubscriptions.mock.calls).toEqual([['a']]);
    app.unchanged();
    // this attempt let go: both take payments again
    expect([store.plan('a'), store.plan('b')]).toEqual([
      expect.objectContaining({ closedAt: null, ...unheld }),
      expect.objectContaining({ closedAt: null, ...unheld }),
    ]);
  });

  it.each([
    ['whose membership is disabled', { disabled: true }],
    ['whose account is deleted', { user: { activated: true, deletedAt: new Date(0) } }],
  ])('counts no other owner %s, nor an ordinary member', async (_, over) => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'shared', ...stripePlan });
    store.seedMember('shared', 'other', 'SUPERADMIN', over);
    store.seedMember('shared', 'member', 'USER');
    const app = appOver(store, [org('shared')]);
    await expect(app.preview()).rejects.toMatchObject(blocked);
    await expect(app.remove()).rejects.toMatchObject(blocked);
    expect(app.payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    app.unchanged();
    expect(store.members('shared').map((m) => m.userId)).toEqual(['other', 'member', 'owner']);

    // with nothing to pay, the business goes with the account
    Object.assign(store.plan('shared')!, trial);
    await app.remove();
    expect(app.payments.cancelAllSubscriptions.mock.calls).toEqual([['shared']]);
    app.removed('shared');
    expect(store.plan('shared')).toMatchObject({ closedAt: new Date() });
  });

  it('refuses before any cancellation while another owner hasn’t activated their account, and leaves them the business once they have', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'shared', ...trial });
    store.seedMember('shared', 'other', 'SUPERADMIN', { user: { activated: false, deletedAt: null } });
    const app = appOver(store, [org('shared')]);
    // activating while upstream cancels would leave them a cancelled
    // business; the preview says so too, so checking again is honest
    await expect(app.preview()).rejects.toMatchObject(inactiveOwner);
    await expect(app.remove()).rejects.toMatchObject(inactiveOwner);
    expect(app.payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    app.unchanged();
    expect(store.plan('shared')).toMatchObject({ closedAt: null, ...unheld });
    // they finish signing up: the business stays with them, and the owner leaves it
    store.members('shared').find((m) => m.userId === 'other')!.user.activated = true;
    await app.remove();
    expect(app.payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    expect(app.organisations.deleteOrganization).not.toHaveBeenCalled();
    expect(app.users.deleteAccount).toHaveBeenCalledWith('owner');
    expect(store.members('shared').map((m) => m.userId)).toEqual(['other']);
    expect(store.plan('shared')).toMatchObject({ closedAt: null, ...unheld });
  });

  it('still checks a business the owner owns through a disabled membership', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...stripePlan });
    store.seedMember('sole', 'owner', 'SUPERADMIN', { disabled: true });
    const app = appOver(store);
    await expect(app.preview()).rejects.toMatchObject(blocked);
    await expect(app.remove()).rejects.toMatchObject(blocked);
    app.unchanged();
  });

  it('lets the first of two owners leave, then checks the business for the last one', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'shared', ...stripePlan });
    const first = appOver(store, [org('shared')]);
    const last = appOver(store, [org('shared')], 'other');
    await first.remove();
    expect(first.organisations.deleteOrganization).not.toHaveBeenCalled();
    expect(first.users.deleteAccount).toHaveBeenCalledWith('owner');
    expect(store.members('shared').map((m) => m.userId)).toEqual(['other']);
    await expect(last.preview()).rejects.toMatchObject(blocked);
    await expect(last.remove()).rejects.toMatchObject(blocked);
    last.unchanged();
    expect(store.plan('shared')).toMatchObject({ closedAt: null });
  });

  it('never lets two owners closing their accounts at once each leave the business to the other', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'shared', ...trial });
    const apps = { owner: appOver(store, [org('shared')]), other: appOver(store, [org('shared')], 'other') };
    // both see the other owner, in the preview and right before upstream's
    // cancellation, before either takes the last step
    const bothChecked = gate();
    let waiting = 0;
    for (const app of Object.values(apps)) {
      const read = app.organisations.getOrgsByUserId.getMockImplementation()!;
      let reads = 0;
      app.organisations.getOrgsByUserId.mockImplementation(async () => {
        if (++reads === 3) {
          if (++waiting === 2) bothChecked.open();
          await bothChecked.opened;
        }
        return read();
      });
    }
    const results = await Promise.allSettled([apps.owner.remove(), apps.other.remove()]);
    // one leaves; the other is now its last owner, which upstream's
    // cancellation didn't run for, so they're asked to try again
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const [left, stayed] = results[0].status === 'fulfilled' ? ['owner', 'other'] : ['other', 'owner'];
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: unavailable });
    expect(store.members('shared').map((m) => m.userId)).toEqual([stayed]);
    const last = apps[stayed as keyof typeof apps];
    last.unchanged();
    expect(apps[left as keyof typeof apps].organisations.deleteOrganization).not.toHaveBeenCalled();
    expect(store.plan('shared')).toMatchObject({ closedAt: null });
    // trying again, it goes with their account
    await last.remove();
    expect(last.payments.cancelAllSubscriptions.mock.calls).toEqual([['shared']]);
    last.removed('shared');
  });

  it.each([
    ['who hasn’t activated their account yet', false],
    ['who has activated their account', true],
  ])('finishes the job when removal failed after the last check, even if another owner %s appeared since', async (_, activated) => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...trial });
    const app = appOver(store);
    app.organisations.deleteOrganization.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(app.remove()).rejects.toThrow('storage unavailable');
    expect(app.users.deleteAccount).not.toHaveBeenCalled();
    expect(store.plan('sole')).toMatchObject({ closedAt: new Date(), ...unheld });
    // another owner joins: the business is already closed
    store.seedMember('sole', 'late', 'SUPERADMIN', { user: { activated, deletedAt: null } });
    await expect(app.preview()).resolves.toMatchObject({ hasSubscription: false });
    await app.remove();
    expect(app.payments.cancelAllSubscriptions.mock.calls).toEqual([['sole'], ['sole']]);
    app.removed();
  });
});

describe('a subscription the plan moves off', () => {
  const legacy = PAID_PLANS[1];
  it.each([
    ['a paid plan', { plan: legacy.key, trialEndsAt: null }, { state: 'live' }],
    ['a plan that ended on it', { plan: 'trial', trialEndsAt: new Date(NOW.getTime() - day) }, { state: 'ended', endedAt: new Date(NOW.getTime() - day) }],
  ])('keeps one from before records were kept, on %s, until Stripe says it is over', async (_, row, kept) => {
    const store = memoryDb();
    // on record nowhere: the plan row is all we know of it
    store.seedPlan({ organizationId: 'sole', ...row, paymentProvider: 'stripe', externalId: 'sub_legacy' });
    stripe.add('sub_legacy', { organizationId: 'sole', plan: legacy.key });
    const app = appOver(store);
    // a new subscription replaces it
    stripe.add('sub_new', { organizationId: 'sole', plan: starter.key });
    expect(await deliver(app.plans, 'customer.subscription.created', { object: 'subscription', id: 'sub_new' })).toEqual(OK);
    expect(store.plan('sole')).toMatchObject({ plan: starter.key, externalId: 'sub_new' });
    expect(store.billing('sole')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ externalId: 'sub_legacy', terminal: false, ...kept }),
        expect.objectContaining({ externalId: 'sub_new', state: 'live' }),
      ])
    );
    // the new one is cancelled for good; the old one may still renew
    stripe.set('sub_new', { status: 'canceled', ended_at: Math.floor(Date.now() / 1000) - 60 });
    expect(await deliver(app.plans, 'customer.subscription.deleted', { object: 'subscription', id: 'sub_new' })).toEqual(OK);
    expect(store.plan('sole')).toMatchObject({ plan: 'trial', externalId: 'sub_new' });
    await expect(app.preview()).rejects.toMatchObject(blocked);
    await expect(app.remove()).rejects.toMatchObject(blocked);
    app.unchanged();
    // Stripe confirms the old one is over too
    stripe.set('sub_legacy', { status: 'canceled', ended_at: Math.floor(Date.now() / 1000) - 30 });
    expect(await deliver(app.plans, 'customer.subscription.deleted', { object: 'subscription', id: 'sub_legacy' })).toEqual(OK);
    expect(store.billing('sole')).toContainEqual(expect.objectContaining({ externalId: 'sub_legacy', state: 'ended', terminal: true }));
    await app.remove();
    app.removed();
  });

  it('leaves a record of the old one as it was, and keeps none for a manual plan', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...stripePlan, externalId: 'sub_legacy' });
    const confirmed = { organizationId: 'sole', paymentProvider: 'stripe', externalId: 'sub_legacy', state: 'ended', terminal: true, endedAt: new Date(0) };
    store.seedBilling(confirmed);
    store.seedPlan({ organizationId: 'manual', ...trial, plan: 'growth', paymentProvider: 'manual', externalId: 'inv_1' });
    const app = appOver(store, [org('sole'), org('manual')]);
    for (const [orgId, id] of [['sole', 'sub_new'], ['manual', 'sub_manual']] as const) {
      stripe.add(id, { organizationId: orgId, plan: starter.key });
      expect(await deliver(app.plans, 'customer.subscription.created', { object: 'subscription', id })).toEqual(OK);
      expect(store.plan(orgId)).toMatchObject({ externalId: id });
    }
    expect(store.billing('sole')).toEqual([expect.objectContaining(confirmed), expect.objectContaining({ externalId: 'sub_new' })]);
    expect(store.billing('manual')).toEqual([expect.objectContaining({ externalId: 'sub_manual' })]);
  });

  it('keeps the plan on the old one when that is on record for another business, and flags it', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...stripePlan, externalId: 'sub_legacy' });
    const elsewhere = { organizationId: 'elsewhere', paymentProvider: 'stripe', externalId: 'sub_legacy', state: 'ended', terminal: true };
    store.seedBilling(elsewhere);
    const app = appOver(store);
    stripe.add('sub_new', { organizationId: 'sole', plan: starter.key });
    expect(await deliver(app.plans, 'customer.subscription.created', { object: 'subscription', id: 'sub_new' })).toEqual(OK);
    expect(logs.error).toHaveBeenCalledWith(
      expect.stringContaining('org=sole: the plan is on stripe sub_legacy, on record for another organisation')
    );
    expect(store.plan('sole')).toMatchObject({ plan: stripePlan.plan, externalId: 'sub_legacy' });
    // the new one is on record for this business, and the other's record is untouched
    expect(store.billing('sole')).toEqual([expect.objectContaining({ externalId: 'sub_new', state: 'live', terminal: false })]);
    expect(store.billing('elsewhere')).toEqual([expect.objectContaining(elsewhere)]);
    // OURS (2026-12-18): someone may be paying for sub_new, so it is kept for a person
    expect(store.reviews('sole')).toEqual([expect.objectContaining({
      externalId: 'sub_new', kind: 'unapplied', reference: 'sub_new', reason: 'held', resolvedAt: null,
    })]);
    await expect(app.remove()).rejects.toMatchObject(blocked);
    app.unchanged();
  });
});

describe('a payment page and account closure for the same business', () => {
  it('waits for an open payment page, then the subscription, then its cancellation', async () => {
    const store = memoryDb();
    const app = appOver(store);
    const answer = await app.choose();
    expect(answer).toMatchObject({ redirect: 'https://checkout.stripe.test/1' });
    // recorded before the page, and tied to its own id before the link came back
    const page = stripe.pages[0].id;
    expect(store.plan('sole')).toMatchObject({ plan: 'trial' });
    expect(store.checkouts('sole')).toEqual([
      expect.objectContaining({ paymentProvider: 'stripe', sessionDigest: digest(page), settledAt: null }),
    ]);
    await expect(app.preview()).rejects.toMatchObject(pending);
    await expect(app.remove()).rejects.toMatchObject(pending);

    // the owner pays: Stripe says this page completed, so it is done
    const sub = stripe.pay(0);
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(OK);
    expect(store.plan('sole')).toMatchObject({ plan: starter.key });
    expect(store.checkouts('sole')).toEqual([
      expect.objectContaining({ outcome: 'completed', externalId: sub, settledAt: new Date() }),
    ]);
    expect(store.open('sole')).toBe(0);
    await expect(app.remove()).rejects.toMatchObject(blocked);

    // renewals and repeats change nothing about the page
    expect(await deliver(app.plans, 'customer.subscription.updated', { object: 'subscription', id: sub })).toEqual(OK);
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(OK);
    await expect(app.remove()).rejects.toMatchObject(blocked);
    keptPrivate(store, [answer], page);

    // paused, then cancelled for good on Stripe's page
    stripe.set(sub, { status: 'paused' });
    expect(await deliver(app.plans, 'customer.subscription.updated', { object: 'subscription', id: sub })).toEqual(OK);
    await expect(app.remove()).rejects.toMatchObject(blocked);
    vi.setSystemTime(new Date('2030-02-01T11:00:00Z'));
    stripe.set(sub, { status: 'canceled', ended_at: Math.floor(Date.now() / 1000) });
    expect(await deliver(app.plans, 'customer.subscription.deleted', { object: 'subscription', id: sub })).toEqual(OK);
    vi.setSystemTime(new Date('2030-02-01T11:00:01Z'));
    await expect(app.preview()).resolves.toMatchObject({ hasSubscription: false });
    await app.remove();
    app.removed();
    expect(store.plan('sole')).toMatchObject({ plan: 'trial', paymentProvider: 'stripe', closedAt: new Date() });
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('never treats a page left open as safe, however long ago, until a person checks', async () => {
    const store = memoryDb();
    const app = appOver(store);
    await app.choose();
    vi.setSystemTime(new Date('2030-03-01T10:00:00Z'));
    // a restart forgets nothing
    const restarted = appOver(store);
    await expect(restarted.preview()).rejects.toMatchObject(pending);
    await expect(restarted.remove()).rejects.toMatchObject(pending);
    restarted.unchanged();
    expect(restarted.payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    // ours/README.md: support checks Stripe, then settles the record by hand
    Object.assign(store.checkouts('sole')[0], { settledAt: new Date(), outcome: 'checked' });
    await restarted.remove();
    restarted.removed();
  });

  it('opens no payment page once closure has taken the business', async () => {
    const store = memoryDb();
    const app = appOver(store);
    await app.remove();
    app.removed();
    // another tab, signed in before the account went
    await expect(app.choose()).rejects.toMatchObject(closing);
    expect(stripe.calls.checkout).not.toHaveBeenCalled();
    // nor is a plan set by hand (test mode)
    expect(await app.repo.setPlan('sole', starter.key, 'test')).toBe(false);
    expect(store.plan('sole')).toMatchObject({ plan: 'trial', closedAt: new Date() });
    expect(store.checkouts('sole')).toEqual([]);
  });

  it('makes a payment page wait while closure holds the business, then refuses it', async () => {
    const store = memoryDb();
    store.seedPlan({ organizationId: 'sole', ...trial });
    const app = appOver(store);
    const holding = gate();
    const release = gate();
    store.onCall(async (call, args) => {
      if (call === 'oursPlanSubscription.updateMany' && args.data.closedAt) {
        holding.open();
        await release.opened;
      }
    });
    const closure = app.remove();
    await holding.opened;
    let opened = false;
    const page = app.choose().finally(() => (opened = true));
    page.catch(() => undefined);
    await new Promise((r) => setTimeout(r, 50));
    expect(opened).toBe(false);
    release.open();
    await closure;
    app.removed();
    await expect(page).rejects.toMatchObject(closing);
    expect(stripe.calls.checkout).not.toHaveBeenCalled();
    expect(store.checkouts('sole')).toEqual([]);
  });

  it('refuses closure while a page recorded a moment ago is still opening', async () => {
    const store = memoryDb();
    const app = appOver(store);
    const opening = gate();
    const release = gate();
    const id = sessionId('slow page');
    stripe.calls.checkout.mockImplementationOnce(async (params: Row) => {
      opening.open();
      await release.opened;
      stripe.pages.push({ ...params, id });
      return { id, url: 'https://checkout.stripe.test/1' };
    });
    const page = app.choose();
    await opening.opened;
    // recorded, though not yet tied to a page
    expect(store.checkouts('sole')).toEqual([expect.objectContaining({ sessionDigest: null, settledAt: null })]);
    await expect(app.remove()).rejects.toMatchObject(pending);
    app.unchanged();
    release.open();
    expect(await page).toMatchObject({ redirect: 'https://checkout.stripe.test/1' });
    expect(store.plan('sole')).toMatchObject({ closedAt: null });
    expect(store.checkouts('sole')).toEqual([expect.objectContaining({ sessionDigest: digest(id), settledAt: null })]);
  });

  it('keeps waiting for a page when its subscription’s events come first, until the page itself completes', async () => {
    const store = memoryDb();
    const app = appOver(store);
    await app.choose();
    const sub = stripe.pay(0);
    // Stripe's subscription events arrive before checkout.session.completed
    expect(await deliver(app.plans, 'customer.subscription.created', { object: 'subscription', id: sub })).toEqual(OK);
    expect(store.plan('sole')).toMatchObject({ plan: starter.key });
    expect(store.open('sole')).toBe(1);
    // and it's cancelled for good before the page's own event comes
    stripe.set(sub, { status: 'canceled', ended_at: Math.floor(Date.now() / 1000) - 60 });
    expect(await deliver(app.plans, 'customer.subscription.deleted', { object: 'subscription', id: sub })).toEqual(OK);
    expect(store.billing('sole')).toEqual([expect.objectContaining({ externalId: sub, state: 'ended', terminal: true })]);
    // a subscription appearing (and ending) settles no page
    expect(store.open('sole')).toBe(1);
    await expect(app.remove()).rejects.toMatchObject(pending);

    // the page's own event, late: it completed with that subscription, now on record
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(OK);
    expect(store.checkouts('sole')).toEqual([expect.objectContaining({ outcome: 'completed', externalId: sub })]);
    expect(store.plan('sole')).toMatchObject({ plan: 'trial', paymentProvider: 'stripe', externalId: sub });
    await app.remove();
    app.removed();
  });

  it('clears only the page that completed when two are open', async () => {
    const store = memoryDb();
    const app = appOver(store);
    await app.choose();
    await app.choose();
    const [first, second] = stripe.pages.map((p) => p.id);
    expect(store.checkouts('sole').map((c) => c.sessionDigest)).toEqual([digest(first), digest(second)]);
    // the owner pays on the second tab
    const sub = stripe.pay(1);
    expect(await deliver(app.plans, 'customer.subscription.created', { object: 'subscription', id: sub })).toEqual(OK);
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(1, sub))).toEqual(OK);
    expect(store.checkouts('sole')).toEqual([
      expect.objectContaining({ sessionDigest: digest(first), settledAt: null }),
      expect.objectContaining({ sessionDigest: digest(second), outcome: 'completed', externalId: sub }),
    ]);
    // the subscription ends for good: the first page could still be paid
    stripe.set(sub, { status: 'canceled', ended_at: Math.floor(Date.now() / 1000) - 60 });
    expect(await deliver(app.plans, 'customer.subscription.deleted', { object: 'subscription', id: sub })).toEqual(OK);
    await expect(app.remove()).rejects.toMatchObject(pending);
    // Stripe expires the first page unpaid: nothing is left to wait for
    expect(await deliver(app.plans, 'checkout.session.expired', stripe.expired(0))).toEqual(OK);
    expect(store.checkouts('sole')[0]).toMatchObject({ outcome: 'expired', externalId: null, settledAt: new Date() });
    await app.remove();
    app.removed();
    keptPrivate(store, [], first, second);
  });

  it('never lets an older subscription’s first event clear a new page (including one from before records were kept)', async () => {
    for (const status of ['canceled', 'incomplete_expired'] as const) {
      const store = memoryDb();
      // an older subscription Stripe has for the business, never seen by us
      const old = stripe.add(`sub_old_${status}`, { organizationId: 'sole', plan: starter.key }, {
        status,
        ended_at: Math.floor(NOW.getTime() / 1000) - 30 * 86_400,
      });
      const app = appOver(store);
      // the owner, on a trial, opens a new page
      await app.choose();
      // the first event ever about the old subscription
      expect(await deliver(app.plans, 'customer.subscription.deleted', { object: 'subscription', id: old })).toEqual(OK);
      expect(store.billing('sole')).toEqual([expect.objectContaining({ externalId: old, terminal: true })]);
      // and a completed page from back then that we have no record of
      const earlier = { object: 'checkout.session', id: sessionId(`old ${status}`), client_reference_id: 'sole', mode: 'subscription' };
      expect(await deliver(app.plans, 'checkout.session.completed', { ...earlier, status: 'complete', subscription: old })).toEqual(OK);
      expect(await deliver(app.plans, 'checkout.session.expired', { ...earlier, id: sessionId(`old ${status} 2`), status: 'expired' })).toEqual(OK);
      expect(store.open('sole')).toBe(1);
      await expect(app.preview()).rejects.toMatchObject(pending);
      await expect(app.remove()).rejects.toMatchObject(pending);
      app.unchanged();
      // only the new page's own outcome settles it
      expect(await deliver(app.plans, 'checkout.session.expired', stripe.expired(stripe.pages.length - 1))).toEqual(OK);
      await app.remove();
      app.removed();
    }
  });

  it('counts a page only once it is about to open', async () => {
    const store = memoryDb();
    const app = appOver(store);
    // switching between plans happens on Stripe's portal: no new subscription
    stripe.pages.push({ metadata: { organizationId: 'sole', plan: starter.key } });
    const sub = stripe.pay(0, 'sub_live');
    expect(await deliver(app.plans, 'customer.subscription.created', { object: 'subscription', id: sub })).toEqual(OK);
    expect(await app.choose('sole', PAID_PLANS[1].key)).toMatchObject({ redirect: 'https://billing.stripe.test/portal' });
    expect(stripe.calls.checkout).not.toHaveBeenCalled();
    expect(store.checkouts('sole')).toEqual([]);

    // a price that doesn't match fails before any page
    const other = memoryDb();
    const fresh = appOver(other);
    vi.spyOn(stripe.client.prices, 'list').mockResolvedValueOnce({ data: [] });
    await expect(fresh.choose()).rejects.toMatchObject({ status: 502 });
    expect(other.checkouts('sole')).toEqual([]);
    await fresh.remove();
    fresh.removed();
  });

  it('keeps waiting for a page that failed to open, since it may exist, whatever other pages do', async () => {
    const store = memoryDb();
    const app = appOver(store);
    stripe.calls.checkout.mockRejectedValueOnce(new Error('timed out'));
    await expect(app.choose()).rejects.toMatchObject({ status: 502 });
    expect(store.checkouts('sole')).toEqual([expect.objectContaining({ sessionDigest: null, settledAt: null })]);
    await expect(app.remove()).rejects.toMatchObject(pending);

    // a later page is paid, and its subscription cancelled for good
    await app.choose();
    const sub = stripe.pay(0);
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(OK);
    stripe.set(sub, { status: 'canceled', ended_at: Math.floor(Date.now() / 1000) - 60 });
    expect(await deliver(app.plans, 'customer.subscription.deleted', { object: 'subscription', id: sub })).toEqual(OK);
    // another is left to expire
    await app.choose();
    expect(await deliver(app.plans, 'checkout.session.expired', stripe.expired(1))).toEqual(OK);
    // only the page that failed to open is left, and no event can match it
    expect(store.checkouts('sole').filter((c) => c.settledAt === null)).toEqual([
      expect.objectContaining({ sessionDigest: null }),
    ]);
    await expect(app.remove()).rejects.toMatchObject(pending);
    app.unchanged();
  });

  it('gives out no link when the page can’t be tied to its record, and keeps waiting for it', async () => {
    const store = memoryDb();
    const app = appOver(store);
    // the record is made and Stripe makes the page, then tying them fails
    store.failNext('oursCheckoutReservation.updateMany');
    const answer = await app.choose().catch((e) => e);
    expect(answer).toMatchObject({ status: 502 });
    expect(JSON.stringify(answer)).not.toContain('checkout.stripe.test');
    expect(stripe.pages).toHaveLength(1);
    expect(store.checkouts('sole')).toEqual([expect.objectContaining({ sessionDigest: null, settledAt: null })]);
    // Stripe expires the page nobody was sent to: nothing matches it, so a person checks
    expect(await deliver(app.plans, 'checkout.session.expired', stripe.expired(0))).toEqual(OK);
    expect(store.open('sole')).toBe(1);
    await expect(app.remove()).rejects.toMatchObject(pending);
    keptPrivate(store, [answer], stripe.pages[0].id);
  });

  it('rolls back a failed delivery and settles the page once when Stripe retries', async () => {
    const store = memoryDb();
    const app = appOver(store);
    await app.choose();
    await app.choose();
    const sub = stripe.pay(0);
    const event = stripe.completed(0, sub);
    // tying the page to its subscription fails: nothing is kept, and Stripe is asked to retry
    store.failNext('oursCheckoutReservation.updateMany');
    expect(await deliver(app.plans, 'checkout.session.completed', event)).toEqual(RETRY);
    expect(store.checkouts('sole')[0]).toMatchObject({ externalId: null, settledAt: null });
    expect(store.billing('sole')).toEqual([]);
    expect(store.open('sole')).toBe(2);
    // applying the decision fails: the page stays tied to its subscription, waiting
    store.failNext('oursBillingSubscription.createMany');
    expect(await deliver(app.plans, 'checkout.session.completed', event)).toEqual(RETRY);
    expect(store.checkouts('sole')[0]).toMatchObject({ externalId: sub, settledAt: null });
    expect(store.billing('sole')).toEqual([]);
    expect(store.plan('sole')).toMatchObject({ plan: 'trial' });
    expect(store.open('sole')).toBe(2);
    // settling the page fails with the decision: neither is kept, and Stripe retries
    store.failNext('oursCheckoutReservation.updateMany');
    expect(await deliver(app.plans, 'checkout.session.completed', event)).toEqual(RETRY);
    expect(store.billing('sole')).toEqual([]);
    expect(store.plan('sole')).toMatchObject({ plan: 'trial' });
    expect(store.open('sole')).toBe(2);
    // the retries, after a restart: that page settles once, and no other
    for (let i = 1; i <= 3; i++) {
      vi.setSystemTime(new Date(NOW.getTime() + i * 60_000));
      expect(await deliver(appOver(store).plans, 'checkout.session.completed', event)).toEqual(OK);
    }
    expect(store.checkouts('sole')).toEqual([
      expect.objectContaining({
        sessionDigest: digest(stripe.pages[0].id),
        outcome: 'completed',
        externalId: sub,
        settledAt: new Date(NOW.getTime() + 60_000),
      }),
      expect.objectContaining({ sessionDigest: digest(stripe.pages[1].id), settledAt: null }),
    ]);
  });

  it('settles a page once however often, or however many at once, its event is delivered', async () => {
    const store = memoryDb();
    const app = appOver(store);
    await app.choose();
    await app.choose();
    const sub = stripe.pay(0);
    const paid = stripe.completed(0, sub);
    const unpaid = stripe.expired(1);
    const copies = await Promise.all([
      ...[1, 2, 3].map(() => deliver(appOver(store).plans, 'checkout.session.completed', paid)),
      ...[1, 2, 3].map(() => deliver(appOver(store).plans, 'checkout.session.expired', unpaid)),
    ]);
    expect(copies).toEqual(Array(6).fill(OK));
    const settled = store.checkouts('sole').map((c) => ({ ...c }));
    expect(settled).toEqual([
      expect.objectContaining({ outcome: 'completed', externalId: sub, settledAt: NOW }),
      expect.objectContaining({ outcome: 'expired', externalId: null, settledAt: NOW }),
    ]);
    // a day later, again: nothing moves
    vi.setSystemTime(new Date(NOW.getTime() + day));
    expect(await deliver(app.plans, 'checkout.session.completed', paid)).toEqual(OK);
    expect(await deliver(app.plans, 'checkout.session.expired', unpaid)).toEqual(OK);
    expect(store.checkouts('sole')).toEqual(settled);
    // one for each page settling (copies that came before the decision waited for it)
    const settling = logs.log.mock.calls.filter(([m]: unknown[]) => String(m).includes('payment page') && !String(m).includes('waiting'));
    expect(settling).toHaveLength(2);
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('never settles a page from an event about another business, or a subscription on record for one', async () => {
    const store = memoryDb();
    const app = appOver(store, [org('sole'), org('other')]);
    await app.choose('sole');
    await app.choose('other');
    // sole's page completes, but its subscription names the other business
    const sub = stripe.pay(0);
    stripe.set(sub, { metadata: { organizationId: 'other', plan: starter.key } });
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(OK);
    expect(store.billing('other')).toEqual([expect.objectContaining({ externalId: sub })]);
    // sole's page is tied to it, but no decision about it is applied for sole
    expect(store.checkouts('sole')).toEqual([expect.objectContaining({ externalId: sub, settledAt: null })]);
    expect(logs.log).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`^org=sole payment page \\S+ completed with stripe ${sub}, waiting for a decision about it$`))
    );
    // each page's id, said to be for the other business
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub, { client_reference_id: 'other' }))).toEqual(OK);
    expect(await deliver(app.plans, 'checkout.session.expired', stripe.expired(1, { client_reference_id: 'sole' }))).toEqual(OK);
    expect([store.open('sole'), store.open('other')]).toEqual([1, 1]);
    // the other business's page expires: only it settles
    expect(await deliver(app.plans, 'checkout.session.expired', stripe.expired(1))).toEqual(OK);
    expect([store.open('sole'), store.open('other')]).toEqual([1, 0]);
    await expect(app.remove()).rejects.toMatchObject({ response: { statusCode: 409 } });
    app.unchanged();
    keptPrivate(store, [], ...stripe.pages.map((p) => p.id));
  });

  it('settles nothing from a Checkout event it can’t trust or read, and still settles the real one', async () => {
    const store = memoryDb();
    const app = appOver(store);
    await app.choose();
    const sub = stripe.pay(0);
    // signed with another secret: refused
    expect(await deliver(app.plans, 'checkout.session.expired', stripe.expired(0), 'whsec_someone_else')).toEqual({
      ok: false,
      retry: false,
    });
    // not what Stripe sends about a page that completed or expired
    for (const [type, object] of [
      ['checkout.session.expired', stripe.expired(0, { status: 'open' })],
      ['checkout.session.expired', stripe.expired(0, { client_reference_id: null })],
      ['checkout.session.completed', stripe.completed(0, sub, { status: 'open' })],
      ['checkout.session.completed', stripe.completed(0, sub, { client_reference_id: null })],
      ['checkout.session.completed', stripe.completed(0, sub, { id: undefined })],
    ] as const) {
      expect(await deliver(app.plans, type, object)).toEqual(OK);
    }
    expect(store.open('sole')).toBe(1);
    expect(store.checkouts('sole')[0]).toMatchObject({ externalId: null });
    // Signed malformed pages named a real paid subscription. The page still cannot settle until a signed match.
    expect(store.billing('sole')).toEqual([expect.objectContaining({ externalId: sub, decided: true, state: 'live' })]);
    vi.spyOn(stripe.client.subscriptions, 'retrieve').mockRejectedValueOnce(new Error('Stripe unavailable'));
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(RETRY);
    expect(store.open('sole')).toBe(0);
    await expect(app.remove()).rejects.toMatchObject(blocked);
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(OK);
    expect(store.open('sole')).toBe(0);
  });

  it('keeps an undecided first payment pending if the initial read fails and replays once', async () => {
    const store = memoryDb();
    const app = appOver(store);
    await app.choose();
    const sub = stripe.pay(0);
    vi.spyOn(stripe.client.subscriptions, 'retrieve').mockRejectedValueOnce(new Error('Fictional outage'));
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(RETRY);
    expect(store.open('sole')).toBe(1);
    expect(store.billing('sole')).toEqual([]);
    await expect(app.remove()).rejects.toMatchObject(pending);
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(OK);
    expect(store.open('sole')).toBe(0);
    await expect(app.remove()).rejects.toMatchObject(blocked);
  });

  const ourPrice = (id: string) => ({ items: paidSubscription({ id }).items });
  const notOurPrice = { items: { data: [{ id: 'si_page', price: { lookup_key: 'price_not_ours' } }] } };
  const over = (status: string) => ({ status, ended_at: Math.floor(NOW.getTime() / 1000) });
  it.each([
    ['an incomplete first payment', { status: 'incomplete' }, 'goes through', { status: 'active' }, 'customer.subscription.updated', false],
    ['an incomplete first payment', { status: 'incomplete' }, 'expires', over('incomplete_expired'), 'customer.subscription.deleted', true],
    ['a price that isn’t ours', notOurPrice, 'is put right', ourPrice, 'customer.subscription.updated', false],
    ['a price that isn’t ours', notOurPrice, 'is cancelled', over('canceled'), 'customer.subscription.deleted', true],
  ])(
    'settles a completed page first read with %s once its subscription %s, across a restart, and no other page',
    async (_, first, _then, decided, type, closes) => {
      const store = memoryDb();
      const app = appOver(store);
      await app.choose();
      await app.choose();
      const sub = stripe.pay(0);
      stripe.set(sub, first);
      // the page's signed completion comes first: nothing is decided yet
      expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(OK);
      expect(store.billing('sole')).toEqual([]);
      expect(store.checkouts('sole')).toEqual([
        expect.objectContaining({ externalId: sub, settledAt: null }),
        expect.objectContaining({ externalId: null, settledAt: null }),
      ]);
      await expect(app.remove()).rejects.toMatchObject(pending);
      // a repeat after a restart waits too
      const restarted = appOver(store);
      expect(await deliver(restarted.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(OK);
      expect(store.open('sole')).toBe(2);
      // Stripe decides: the page that completed with it settles, and only that one
      stripe.set(sub, typeof decided === 'function' ? decided(sub) : decided);
      expect(await deliver(restarted.plans, type, { object: 'subscription', id: sub })).toEqual(OK);
      expect(store.checkouts('sole')).toEqual([
        expect.objectContaining({ externalId: sub, outcome: 'completed', settledAt: NOW }),
        expect.objectContaining({ externalId: null, settledAt: null }),
      ]);
      expect(store.open('sole')).toBe(1);
      await expect(restarted.remove()).rejects.toMatchObject(closes ? pending : blocked);
      // the other page expires unpaid
      expect(await deliver(restarted.plans, 'checkout.session.expired', stripe.expired(1))).toEqual(OK);
      expect(store.open('sole')).toBe(0);
      if (closes) {
        await restarted.remove();
        restarted.removed();
      } else {
        expect(store.plan('sole')).toMatchObject({ plan: starter.key, externalId: sub });
        await expect(restarted.remove()).rejects.toMatchObject(blocked);
        restarted.unchanged();
      }
      keptPrivate(store, [], ...stripe.pages.map((p) => p.id));
    }
  );

  it('settles a completed page whose own event resumes after Stripe decided about its subscription', async () => {
    const store = memoryDb();
    const app = appOver(store);
    await app.choose();
    const sub = stripe.pay(0);
    // the page's signed completion is slow to reach its record
    const reached = gate();
    const resume = gate();
    const settle = PlanRepository.prototype.settleCheckout;
    vi.spyOn(PlanRepository.prototype, 'settleCheckout').mockImplementationOnce(async function (
      this: PlanRepository,
      ...args: Parameters<PlanRepository['settleCheckout']>
    ) {
      reached.open();
      await resume.opened;
      return settle.apply(this, args);
    });
    const completion = deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub));
    await reached.opened;
    // meanwhile Stripe's decision about the subscription is applied
    expect(await deliver(app.plans, 'customer.subscription.created', { object: 'subscription', id: sub })).toEqual(OK);
    expect(store.plan('sole')).toMatchObject({ plan: starter.key, externalId: sub });
    expect(store.open('sole')).toBe(1);
    resume.open();
    expect(await completion).toEqual(OK);
    expect(store.checkouts('sole')).toEqual([expect.objectContaining({ externalId: sub, outcome: 'completed', settledAt: NOW })]);
    expect(logs.log).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^org=sole payment page \\S+ completed with stripe ${sub}$`)));
  });

  it('settles a completed page with neither a read that was never applied, another subscription, nor a second completion', async () => {
    const store = memoryDb();
    const app = appOver(store);
    await app.choose();
    const sub = stripe.pay(0);
    stripe.set(sub, { status: 'incomplete' });
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(OK);
    // a paid-up read of it, kept for the business but never applied (PlanRepository.billingRevision)
    await app.repo.billingRevision('sole', {
      paymentProvider: 'stripe',
      update: { state: 'live', orgId: 'sole', externalId: sub, planKey: starter.key },
      observedAt: new Date(),
    });
    expect(store.billing('sole')).toEqual([expect.objectContaining({ externalId: sub, state: 'live', decided: false })]);
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, sub))).toEqual(OK);
    expect(store.open('sole')).toBe(1);
    // another subscription for the business is decided: not the page's
    const other = stripe.add('sub_elsewhere', { organizationId: 'sole', plan: starter.key });
    expect(await deliver(app.plans, 'customer.subscription.created', { object: 'subscription', id: other })).toEqual(OK);
    expect(store.plan('sole')).toMatchObject({ plan: starter.key, externalId: other });
    expect(store.open('sole')).toBe(1);
    // the same page, said to have completed with that one: its record stays tied to the first
    expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(0, other))).toEqual(OK);
    expect(logs.warn).toHaveBeenCalledWith(
      expect.stringContaining(`completed with stripe ${other}, but its record says otherwise: left open`)
    );
    expect(store.checkouts('sole')).toEqual([expect.objectContaining({ externalId: sub, settledAt: null })]);
    // Stripe decides about the page's own subscription
    stripe.set(sub, over('incomplete_expired'));
    expect(await deliver(app.plans, 'customer.subscription.deleted', { object: 'subscription', id: sub })).toEqual(OK);
    expect(store.checkouts('sole')).toEqual([
      expect.objectContaining({ externalId: sub, outcome: 'completed', settledAt: NOW }),
    ]);
    keptPrivate(store, [], stripe.pages[0].id);
  });

  it('gives a closed business no plan when a payment for it is confirmed late, and flags it for a refund', async () => {
    const store = memoryDb();
    const app = appOver(store);
    // a page support settled by hand (ours/README.md) before the owner closed the account
    await app.choose();
    Object.assign(store.checkouts('sole')[0], { settledAt: new Date(), outcome: 'checked' });
    // and a page opened before pages were recorded: nothing waits for it
    stripe.pages.push({
      id: sessionId('before records'),
      client_reference_id: 'sole',
      metadata: { organizationId: 'sole', plan: starter.key },
    });
    await app.remove();
    app.removed();
    for (const page of [0, 1]) {
      const sub = stripe.pay(page);
      expect(await deliver(app.plans, 'checkout.session.completed', stripe.completed(page, sub))).toEqual(OK);
      expect(logs.error).toHaveBeenCalledWith(expect.stringContaining(`org=sole was closed, but stripe ${sub} is live`));
      // a renewal doesn't give it one either
      expect(await deliver(app.plans, 'customer.subscription.updated', { object: 'subscription', id: sub })).toEqual(OK);
      // the record is kept for that person, and the business stays without a plan
      expect(store.billing('sole')).toContainEqual(expect.objectContaining({ externalId: sub, state: 'live' }));
      expect(store.plan('sole')).toMatchObject({ plan: 'trial', paymentProvider: 'none', externalId: null, closedAt: NOW });
      stripe.set(sub, { status: 'canceled', ended_at: Math.floor(Date.now() / 1000) });
    }
    // the page support settled is left as they left it
    expect(store.checkouts('sole')).toEqual([expect.objectContaining({ outcome: 'checked', externalId: null })]);
    // OURS (2026-12-18): each payment for the closed business is kept for a person, once
    expect(store.reviews('sole')).toEqual([0, 1].map(() => expect.objectContaining({ kind: 'unapplied', reason: 'closed' })));
  });
});

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { open, opened };
}

// OURS (2026-12-21): a business billed by Autumn (step 8). A paid plan or an
// unpaid renewal stops closure, as a Stripe subscription does; a free trial
// is set to end in Autumn, while the closure holds the business and before
// any of upstream's cancellations, so a card saved in the trial is never
// charged once the account has gone. Autumn is read again before the
// businesses close. Autumn not answering refuses.
describe('account closure and Autumn', () => {
  const api = 'https://api.useautumn.com/v1/';
  const answer = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
  const sub = (over: Row = {}) => ({
    plan_id: 'standard', status: 'active', add_on: false, scope: 'customer', past_due: false, canceled_at: null,
    trial_ends_at: NOW.getTime() + 5 * day, started_at: NOW.getTime() - day, current_period_end: NOW.getTime() + 5 * day, ...over,
  });
  const customer = (id: string, subscriptions: Row[]) => ({
    id, env: 'sandbox', currency: 'gbp', subscriptions, balances: {}, trials_used: [],
  });
  const trialing = (id = 'sole') => customer(id, [sub()]);
  const ending = (id = 'sole') => customer(id, [sub({ canceled_at: NOW.getTime() })]);
  const paid = (id = 'sole') => customer(id, [sub({ trial_ends_at: null })]);
  let autumnCalls: { method: string; body: Row }[];
  // Autumn as each business stands: customers.get answers it, billing.update
  // ends a trial
  let state: Record<string, Row>;
  let down = false;

  beforeEach(() => {
    process.env.OURS_BILLING_MODE = 'autumn';
    process.env.AUTUMN_SECRET_KEY = 'am_sk_test_x';
    autumnCalls = [];
    state = {};
    down = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: Row) => {
      const call = { method: String(url).slice(api.length), body: JSON.parse(String(options.body)) };
      autumnCalls.push(call);
      if (down) throw new Error('Autumn is down');
      if (call.method === 'billing.update') {
        state[call.body.customer_id] = ending(call.body.customer_id);
        return answer({ customer_id: call.body.customer_id });
      }
      return answer(state[call.body.customer_id]);
    }));
  });
  afterEach(() => {
    delete process.env.AUTUMN_SECRET_KEY;
    vi.unstubAllGlobals();
  });
  const methods = () => autumnCalls.map((c) => c.method);

  it('ends a free trial in Autumn before upstream cancels, checks again, then closes', async () => {
    const store = memoryDb();
    store.seedAutumn({ organizationId: 'sole', status: 'trialing', planId: 'standard' });
    state.sole = trialing();
    const { payments, remove, removed } = appOver(store);
    payments.cancelAllSubscriptions.mockImplementation(async () => {
      expect(methods()).toEqual(['customers.get', 'billing.update', 'customers.get']);
    });
    await remove();
    expect(autumnCalls[1].body).toEqual({ customer_id: 'sole', plan_id: 'standard', cancel_action: 'cancel_end_of_cycle' });
    expect(methods()).toEqual(['customers.get', 'billing.update', 'customers.get', 'customers.get']);
    removed();
    expect(store.plan('sole')).toMatchObject({ closedAt: NOW, ...unheld });
  });

  it('reads every business before ending any trial, and ends each one', async () => {
    const store = memoryDb();
    for (const id of ['a', 'b']) store.seedAutumn({ organizationId: id, status: 'trialing', planId: 'standard' });
    state.a = trialing('a');
    state.b = paid('b');
    const { payments, remove, unchanged } = appOver(store, [org('a'), org('b')]);
    await expect(remove()).rejects.toMatchObject(blocked);
    expect(methods()).toEqual(['customers.get', 'customers.get']);
    expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    unchanged();
    state.b = trialing('b');
    autumnCalls = [];
    const again = appOver(store, [org('a'), org('b')]);
    await again.remove();
    expect(autumnCalls.filter((c) => c.method === 'billing.update').map((c) => c.body.customer_id)).toEqual(['a', 'b']);
  });

  it('refuses a paid plan or an unpaid renewal in the preview, without asking Autumn, in any mode', async () => {
    for (const [mode, status] of [['autumn', 'active'], ['autumn', 'past_due'], ['stripe', 'active']]) {
      process.env.OURS_BILLING_MODE = mode;
      const store = memoryDb();
      store.seedAutumn({ organizationId: 'sole', status, planId: 'standard' });
      const { payments, preview, remove, unchanged } = appOver(store);
      await expect(preview()).rejects.toMatchObject(blocked);
      await expect(remove()).rejects.toMatchObject(blocked);
      expect(autumnCalls).toEqual([]);
      expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
      unchanged();
    }
  });

  it('asks Autumn nothing outside autumn mode, and never leaves a trial behind that would charge', async () => {
    process.env.OURS_BILLING_MODE = 'stripe';
    const store = memoryDb();
    store.seedAutumn({ organizationId: 'sole', status: 'canceling', planId: 'standard' });
    const { remove, removed } = appOver(store);
    await remove();
    removed();
    // OURS (2026-12-22): it can't be ended from here, and pays when it ends
    const running = memoryDb();
    running.seedAutumn({ organizationId: 'sole', status: 'trialing', planId: 'standard' });
    const held = appOver(running);
    await expect(held.remove()).rejects.toMatchObject({ status: 503 });
    held.unchanged();
    expect(autumnCalls).toEqual([]);
  });

  it('refuses a plan paid for, or unpaid, since the copy was saved, and lets the business go again', async () => {
    for (const fresh of [paid(), customer('sole', [sub({ past_due: true })])]) {
      const store = memoryDb();
      store.seedAutumn({ organizationId: 'sole', status: 'trialing', planId: 'standard' });
      state.sole = fresh;
      autumnCalls = [];
      const { payments, remove, unchanged } = appOver(store);
      await expect(remove()).rejects.toMatchObject(blocked);
      expect(methods()).toEqual(['customers.get']);
      expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
      unchanged();
      expect(store.plan('sole')).toMatchObject({ closedAt: null, ...unheld });
    }
  });

  it('refuses a plan started while upstream cancelled, before anything closes', async () => {
    const store = memoryDb();
    store.seedAutumn({ organizationId: 'sole', status: 'none' });
    state.sole = customer('sole', []);
    const { payments, remove, unchanged } = appOver(store);
    payments.cancelAllSubscriptions.mockImplementation(async () => {
      state.sole = paid();
    });
    await expect(remove()).rejects.toMatchObject(blocked);
    unchanged();
    expect(store.plan('sole')).toMatchObject({ closedAt: null, ...unheld });
  });

  it('refuses something it can’t explain, Autumn not answering, or a trial that doesn’t end', async () => {
    const cases: Array<() => void> = [
      () => { state.sole = customer('sole', [sub(), sub({ plan_id: 'extra-seats', add_on: true })]); },
      () => { down = true; },
    ];
    for (const arrange of cases) {
      const store = memoryDb();
      store.seedAutumn({ organizationId: 'sole', status: 'trialing', planId: 'standard' });
      state.sole = trialing();
      down = false;
      arrange();
      const { payments, remove, unchanged } = appOver(store);
      await expect(remove()).rejects.toMatchObject(unavailable);
      expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
      unchanged();
      expect(store.plan('sole')).toMatchObject({ closedAt: null, ...unheld });
    }
    // Autumn takes the call but the trial carries on
    down = false;
    const store = memoryDb();
    store.seedAutumn({ organizationId: 'sole', status: 'trialing', planId: 'standard' });
    state.sole = trialing();
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: Row) => {
      const body = JSON.parse(String(options.body));
      return answer(String(url).endsWith('billing.update') ? { customer_id: body.customer_id } : trialing());
    }));
    const { payments, remove, unchanged } = appOver(store);
    await expect(remove()).rejects.toMatchObject(unavailable);
    expect(payments.cancelAllSubscriptions).not.toHaveBeenCalled();
    unchanged();
  });

  it('waits while the plan screen is starting or keeping a plan, then goes once that is over', async () => {
    const store = memoryDb();
    store.seedAutumn({ organizationId: 'sole', status: 'none', changingUntil: new Date(NOW.getTime() + 60_000) });
    state.sole = customer('sole', []);
    const { preview, remove, unchanged, removed } = appOver(store);
    await expect(preview()).rejects.toMatchObject(pending);
    await expect(remove()).rejects.toMatchObject(pending);
    expect(autumnCalls).toEqual([]);
    unchanged();
    vi.setSystemTime(new Date(NOW.getTime() + 60_000));
    await remove();
    removed();
  });

  it('only reads a business with no plan there or one set to end, and asks nothing for one being set up', async () => {
    for (const [row, fresh] of [[{ status: 'none' }, customer('sole', [])], [{ status: 'canceling' }, ending()]] as const) {
      const store = memoryDb();
      store.seedAutumn({ organizationId: 'sole', ...row });
      state.sole = fresh;
      autumnCalls = [];
      const { remove, removed } = appOver(store);
      await remove();
      removed();
      // before upstream cancels, and before the business closes
      expect(methods()).toEqual(['customers.get', 'customers.get']);
    }
    const store = memoryDb();
    store.seedAutumn({ organizationId: 'sole', state: 'pending' });
    autumnCalls = [];
    const { remove, removed } = appOver(store);
    await remove();
    removed();
    expect(autumnCalls).toEqual([]);
    // set aside with its business, so no later read brings it back
    expect(store.autumn('sole')).toMatchObject({ state: 'closed' });
  });
});
