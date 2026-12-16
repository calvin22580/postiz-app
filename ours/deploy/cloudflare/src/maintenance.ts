// OURS (2026-12-16): app-2 is the single point of container admission.
// Only a separately provisioned settlement authority can allow a transition.
// Never accept a caller's assertion that the previous generation is safe.
const KEY = 'maintenance-v1';
const ADMISSION_MS = 5000;
const HASH = /^[0-9a-f]{64}$/;
const DIGEST = /@sha256:([0-9a-f]{64})$/;

type Target = { image: string; fingerprint: string };
type Boot = Target & { id: string; launchEpoch: string };
type Pair = { candidateSha256: string; fallbackSha256: string };
type State = {
  epoch: string;
  mode: 'held' | 'starting' | 'serving';
  boot?: Boot;
  pair?: Pair;
  claimEpoch?: string;
};

type Claim = {
  action: 'launch' | 'retire';
  pair: Pair;
  boot?: Boot;
  evidenceSha256: string;
};

export type Readiness = 'waiting' | 'ready' | 'failed';

export interface SettlementAuthority {
  // Read-only live verification of this exact boot against the launch journal.
  confirm(challenge: string): Promise<string | null>;
  claim(challenge: string): Promise<{
    challenge: string;
    expires: number;
    evidenceSha256: string;
    candidateSha256: string;
    fallbackSha256: string;
    dispatch: 'fenced';
    attempts: number;
    reconciled: number;
    ambiguous: number;
  } | null>;
}

function isHash(value: unknown) {
  return typeof value === 'string' && HASH.test(value);
}

function held({ boot, pair, claimEpoch }: Pick<State, 'boot' | 'pair' | 'claimEpoch'> = {}): State {
  return { mode: 'held', epoch: crypto.randomUUID(), boot, pair, claimEpoch };
}

export class Maintenance {
  constructor(
    private ctx: DurableObjectState,
    private target: () => Promise<Target>,
    private start: (boot: Boot) => Promise<void>,
    private readiness: (boot: Boot, signal: AbortSignal, serving: boolean) => Promise<Readiness>,
    private binding: () => SettlementAuthority | undefined,
  ) {}

  private async save(state: State) {
    this.ctx.storage.kv.put(KEY, state);
    await this.ctx.storage.sync();
    return state;
  }

  // A missing record is first contact ONLY with an empty journal. In
  // particular don't rotate past an interrupted, previously split write.
  private read(): State {
    const kv = this.ctx.storage.kv;
    const stored = kv.get<State>(KEY);
    if (stored !== undefined && (!stored || typeof stored.epoch !== 'string' || !stored.epoch ||
        !['held', 'starting', 'serving'].includes(stored.mode) ||
        kv.get('claim/' + stored.epoch) !== undefined)) {
      throw new Error('Unknown or already spent maintenance record');
    }
    if (stored === undefined || (stored.mode === 'held' && stored.boot === undefined &&
        stored.pair === undefined && stored.claimEpoch === undefined)) {
      if ([...kv.list({ prefix: 'claim/', limit: 1 })].length) throw Error('Orphan maintenance claim');
      if (stored) return stored;
      const initial = held();
      kv.put(KEY, initial);
      return initial;
    }

    const { pair, boot, claimEpoch, mode } = stored;
    const claim = typeof claimEpoch === 'string' && claimEpoch && kv.get<Claim>('claim/' + claimEpoch);
    if (!claim || !isHash(claim.evidenceSha256) || !pair ||
        !isHash(pair.candidateSha256) || !isHash(pair.fallbackSha256) ||
        pair.candidateSha256 === pair.fallbackSha256 ||
        pair.candidateSha256 !== claim.pair?.candidateSha256 ||
        pair.fallbackSha256 !== claim.pair.fallbackSha256 ||
        JSON.stringify(boot) !== JSON.stringify(claim.boot) ||
        (claim.action === 'launch' ? boot?.launchEpoch !== claimEpoch :
          claim.action !== 'retire' || mode !== 'held')) {
      throw new Error('Incomplete maintenance claim');
    }
    if (boot !== undefined && (!boot || typeof boot.id !== 'string' || !boot.id ||
        typeof boot.launchEpoch !== 'string' || !boot.launchEpoch || !isHash(boot.fingerprint) ||
        typeof boot.image !== 'string' ||
        ![pair.candidateSha256, pair.fallbackSha256].includes(DIGEST.exec(boot.image)?.[1] ?? ''))) {
      throw new Error('Invalid managed boot');
    }
    return stored;
  }

  hold() {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.save(held(this.read()));
      await this.requestDrain();
      return state.epoch;
    });
  }

  private authority() {
    const service = this.binding();
    if (typeof service?.claim === 'function' && typeof service.confirm === 'function') return service;
  }

  private async identity({ boot, pair, mode }: State): Promise<Readiness> {
    const container = this.ctx.container!;
    if (!boot?.id || !boot.launchEpoch || !pair || !this.authority() || !container.running) return 'failed';
    const target = await this.target();
    const digest = DIGEST.exec(target.image)?.[1];
    if (!digest || ![pair.candidateSha256, pair.fallbackSha256].includes(digest) ||
        boot.image !== target.image || boot.fingerprint !== target.fingerprint) return 'failed';

    const info = await container.inspect();
    if (!container.running || !info) return 'failed';
    if (info.labels.boot && info.labels.boot !== boot.id) return 'failed';
    if (mode === 'starting' && !info.image) return 'waiting';
    return info.labels.boot === boot.id && info.image === boot.image ? 'ready' : 'failed';
  }

  // One budget from entry, including both lock waits. No external I/O
  // under the admission lock. A timer alone cannot invalidate a callback
  // already queued or a result delivered before a delayed timer fires.
  async admit(forward?: () => void): Promise<boolean> {
    const deadline = Date.now() + ADMISSION_MS;
    const controller = new AbortController();
    const expired = () => controller.signal.aborted || Date.now() >= deadline;
    let before: State | undefined;
    let confirming = false;
    const fail = async () => {
      if (!before || before.mode === 'held') return;
      const epoch = before.epoch;
      await this.ctx.blockConcurrencyWhile(async () => {
        const current = this.read();
        if (current.epoch === epoch && current.mode !== 'held') this.ctx.storage.kv.put(KEY, held(current));
      });
    };

    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<false>(resolve => {
      timer = setTimeout(() => {
        controller.abort();
        // Slow startup alone isn't failure. Losing live authority is.
        if (confirming || before?.mode === 'serving') this.ctx.waitUntil(fail());
        resolve(false);
      }, ADMISSION_MS);
    });

    const attempt = async () => {
      before = await this.ctx.blockConcurrencyWhile(async () => expired() ? undefined : this.read());
      if (!before || before.mode === 'held') return false;
      const serving = before.mode === 'serving';
      const initial = await this.identity(before);
      if (initial === 'failed' || (serving && expired())) throw Error('Lost identity');
      if (initial !== 'ready' || expired()) return false;

      const challenge = JSON.stringify({
        scope: 'tidepost-app/app-2/v1', epoch: before.epoch, boot: before.boot,
        pair: before.pair, nonce: crypto.randomUUID(),
      });
      confirming = true;
      // Reject on either known failure, even if the peer never settles.
      const [result] = await Promise.all([
        this.readiness(before.boot!, controller.signal, serving).then(value => {
          if (value === 'failed' || (serving && value !== 'ready')) throw Error('Lost readiness');
          return value;
        }),
        this.authority()!.confirm(challenge).then(echo => {
          if (echo !== challenge || expired()) throw Error('Missing live confirmation');
          confirming = false;
        }),
      ]);
      if (expired()) {
        if (serving) throw Error('Stale readiness');
        return false;
      }
      const identity = await this.identity(before);
      if (identity === 'failed') throw Error('Lost identity');
      if (identity !== 'ready' || result !== 'ready') return false;

      const epoch = before.epoch;
      return this.ctx.blockConcurrencyWhile(async () => {
        const state = this.read();
        if (state.epoch !== epoch || state.mode === 'held') return false;
        if (!this.authority() || !this.ctx.container!.running || (serving && expired())) {
          this.ctx.storage.kv.put(KEY, held(state));
          return false;
        }
        if (expired()) return false;
        // SQLite KV is synchronous. No await between promotion and dispatch.
        // The DO output gate holds outgoing I/O until the write commits.
        if (state.mode === 'starting') this.ctx.storage.kv.put(KEY, { ...state, mode: 'serving' });
        if (expired()) {
          this.ctx.storage.kv.put(KEY, held(state));
          return false;
        }
        forward?.();
        return true;
      });
    };

    try {
      return await Promise.race([attempt().catch(async () => {
        if (!controller.signal.aborted) await fail();
        return false;
      }), timeout]);
    } finally {
      clearTimeout(timer!);
      controller.abort();
    }
  }

  // Repeated on ticks, including after a DO restart. No shell or user input.
  // Only touch an identified managed boot. The legacy image keeps running.
  drain() {
    return this.ctx.blockConcurrencyWhile(() => this.requestDrain());
  }

  private async requestDrain() {
    const state = this.read();
    const container = this.ctx.container!;
    if (state.mode !== 'held' || !state.boot || !container.running) return;
    const info = await container.inspect();
    if (info?.labels.boot !== state.boot.id || info.image !== state.boot.image) return;
    const command = await container.exec(['touch', '/run/kanosena-hold']);
    if (await command.exitCode !== 0) throw new Error('Worker hold not delivered');
  }

  private async snapshot() {
    const state = this.read();
    const container = this.ctx.container!;
    const target = await this.target();
    const info = container.running ? await container.inspect() : null;
    if (container.running !== !!info) throw new Error('Uncertain container identity');
    let local = 'absent';
    if (info) {
      local = 'unmanaged';
      if (state.mode === 'starting') {
        local = 'starting';
      } else if (!state.boot && info.labels.boot) {
        throw new Error('Missing managed boot record');
      } else if (state.boot) {
        if (info.labels.boot !== state.boot.id || info.image !== state.boot.image) {
          throw new Error('Unexpected running container');
        }
        const test = await container.exec(['test', '-f', '/run/kanosena-stopped']);
        local = await test.exitCode === 0 ? 'sdk-stopped' : 'unconfirmed';
      }
    }
    return {
      scope: 'tidepost-app/app-2/v1',
      epoch: state.epoch,
      mode: state.mode,
      pair: state.pair ?? null,
      prior: state.boot ?? null,
      baselineFingerprint: state.boot ? null : (await this.ctx.storage.get<string>('fingerprint')) ?? null,
      running: info?.image ?? null,
      local,
      target,
      action: info ? 'retire' : 'launch',
    };
  }

  async status() {
    const snapshot = await this.ctx.blockConcurrencyWhile(() => this.snapshot());
    return { ...snapshot, challenge: JSON.stringify(snapshot) };
  }

  async advance(challenge: string) {
    const before = await this.status();
    const digest = DIGEST.exec(before.target.image)?.[1];
    const authority = this.authority();
    if (!authority || !digest || before.challenge !== challenge ||
        before.mode !== 'held' || before.local === 'unconfirmed') {
      throw new Error('Transition blocked');
    }
    // The authority owns the external fence, complete inventory, immutable
    // evidence and reviewed release pair. A hold may supersede a slow claim.
    const receipt = await authority.claim(challenge);
    if (!receipt || !Number.isSafeInteger(receipt.expires) || receipt.expires <= Date.now() ||
        receipt.expires > Date.now() + 60_000 ||
        receipt.challenge !== challenge || receipt.dispatch !== 'fenced' ||
        !Number.isSafeInteger(receipt.attempts) || receipt.attempts < 0 ||
        receipt.attempts !== receipt.reconciled || receipt.ambiguous !== 0 ||
        ![receipt.evidenceSha256, receipt.candidateSha256, receipt.fallbackSha256]
          .every(isHash) ||
        receipt.candidateSha256 === receipt.fallbackSha256 ||
        (before.pair && (before.pair.candidateSha256 !== receipt.candidateSha256 ||
          before.pair.fallbackSha256 !== receipt.fallbackSha256)) ||
        ![receipt.candidateSha256, receipt.fallbackSha256].includes(digest)) {
      throw new Error('Missing settlement or compatible release pair');
    }

    return this.ctx.blockConcurrencyWhile(async () => {
      if (JSON.stringify(await this.snapshot()) !== challenge) {
        throw new Error('Maintenance state changed');
      }
      // Spend the epoch durably BEFORE the effect. Lost replies, crashes
      // and partial starts cannot turn into a second automatic attempt.
      const launch = before.action === 'launch';
      const boot = launch
        ? { ...before.target, id: crypto.randomUUID(), launchEpoch: before.epoch }
        : before.prior ?? undefined;
      const pair = {
        candidateSha256: receipt.candidateSha256, fallbackSha256: receipt.fallbackSha256,
      };
      const next = held({ boot, pair, claimEpoch: before.epoch });
      const storage = this.ctx.storage;
      // app-2 uses SQLite storage. transactionSync rolls both KV writes
      // back on exception. Await durability before touching the container.
      storage.transactionSync(() => {
        storage.kv.put<Claim>('claim/' + before.epoch, {
          action: launch ? 'launch' : 'retire', pair, boot, evidenceSha256: receipt.evidenceSha256,
        });
        storage.kv.put(KEY, next);
      });
      await storage.sync();
      const container = this.ctx.container!;
      const now = Date.now();
      if (!this.authority() || receipt.expires <= now || container.running === launch) {
        throw new Error('Expired claim or changed container');
      }
      if (!launch) {
        await container.destroy();
      } else {
        // An interrupted start or timeout installation stays held. Only a
        // completed launch can be promoted by a later admission check.
        await this.start(boot!);
        await this.save({ ...next, mode: 'starting' });
      }
      return next.epoch;
    });
  }
}
