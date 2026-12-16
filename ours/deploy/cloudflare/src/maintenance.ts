// OURS (2026-12-16): app-2 is the single point of container admission.
// Only a separately provisioned settlement authority can allow a transition.
// Never accept a caller's assertion that the previous generation is safe.
const KEY = 'maintenance-v1';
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

function held({ boot, pair }: Pick<State, 'boot' | 'pair'> = {}): State {
  return { mode: 'held', epoch: crypto.randomUUID(), boot, pair };
}

export class Maintenance {
  constructor(
    private ctx: DurableObjectState,
    private target: () => Promise<Target>,
    private start: (boot: Boot) => Promise<void>,
    private readiness: (boot: Boot) => Promise<Readiness>,
    private binding: () => SettlementAuthority | undefined,
  ) {}

  private async save(state: State) {
    await this.ctx.storage.put(KEY, state);
    await this.ctx.storage.sync();
    return state;
  }

  // Missing state includes first contact with an uninstrumented running
  // container. Even its absence says nothing about accepted provider calls.
  private async read() {
    const stored = await this.ctx.storage.get<State>(KEY);
    if (!stored) return this.save(held());
    if (!stored.epoch || !['held', 'starting', 'serving'].includes(stored.mode)) {
      throw new Error('Unknown maintenance record');
    }
    return stored;
  }

  hold() {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.save(held(await this.read()));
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

  // Never queue a hold behind external RPC or application probes. Re-check
  // the epoch and identity before initiating forwarding in the critical section.
  async admit(forward?: () => void) {
    const before = await this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.read();
      if (state.mode === 'held') return;
      const identity = await this.identity(state);
      if (identity === 'failed') await this.save(held(state));
      else if (identity === 'ready') return state;
    });
    if (!before) return false;

    const challenge = JSON.stringify({
      scope: 'tidepost-app/app-2/v1', epoch: before.epoch, boot: before.boot,
      pair: before.pair, nonce: crypto.randomUUID(),
    });
    let result: Readiness = 'failed';
    try {
      const [ready, confirmation] = await Promise.all([
        this.readiness(before.boot!), this.authority()?.confirm(challenge),
      ]);
      if (confirmation === challenge) result = ready;
    } catch {
      // Unavailable authority or indeterminate probe. Never reuse an approval.
    }

    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.read();
      if (state.epoch !== before.epoch || state.mode === 'held') return false;
      const identity = await this.identity(state);
      if (identity === 'failed' || result === 'failed' ||
          (before.mode === 'serving' && result !== 'ready')) {
        await this.save(held(state));
        return false;
      }
      if (identity !== 'ready' || result !== 'ready') return false;
      if (state.mode === 'starting') await this.save({ ...state, mode: 'serving' });
      if (!this.ctx.container!.running) {
        await this.save(held(state));
        return false;
      }
      forward?.();
      return true;
    });
  }

  // Repeated on ticks, including after a DO restart. No shell or user input.
  // Only touch an identified managed boot. The legacy image keeps running.
  drain() {
    return this.ctx.blockConcurrencyWhile(() => this.requestDrain());
  }

  private async requestDrain() {
    const state = await this.read();
    const container = this.ctx.container!;
    if (state.mode !== 'held' || !state.boot || !container.running) return;
    const info = await container.inspect();
    if (info?.labels.boot !== state.boot.id || info.image !== state.boot.image) return;
    const command = await container.exec(['touch', '/run/kanosena-hold']);
    if (await command.exitCode !== 0) throw new Error('Worker hold not delivered');
  }

  private async snapshot() {
    const state = await this.read();
    const container = this.ctx.container!;
    const target = await this.target();
    const info = container.running ? await container.inspect() : null;
    if (container.running !== !!info) throw new Error('Uncertain container identity');
    let local = 'absent';
    if (info) {
      local = 'unmanaged';
      if (state.mode === 'starting') {
        local = 'starting';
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
          .every(value => typeof value === 'string' && HASH.test(value)) ||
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
      await this.ctx.storage.put('claim/' + before.epoch, {
        action: before.action, pair, evidenceSha256: receipt.evidenceSha256,
      });
      const next = await this.save(held({ boot, pair }));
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
