// OURS (2026-12-16): app-2 is the single point of container admission.
// Only a separately provisioned settlement authority can allow a transition.
// Never accept a caller's assertion that the previous generation is safe.
const KEY = 'maintenance-v1';
const HASH = /^[0-9a-f]{64}$/;
const DIGEST = /@sha256:([0-9a-f]{64})$/;

type Boot = { id: string; image: string; fingerprint: string };
type State = { epoch: string; mode: 'held' | 'serving'; boot?: Boot };

export interface SettlementAuthority {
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

function held(boot?: Boot): State {
  return { mode: 'held', epoch: crypto.randomUUID(), boot };
}

export class Maintenance {
  constructor(
    private ctx: DurableObjectState,
    private target: () => Promise<Omit<Boot, 'id'>>,
    private start: (boot: Boot) => void,
    private authority?: SettlementAuthority,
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
    if (!stored.epoch || (stored.mode !== 'held' && stored.mode !== 'serving')) {
      throw new Error('Unknown maintenance record');
    }
    return stored;
  }

  hold() {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.save(held((await this.read()).boot));
      await this.requestDrain();
      return state.epoch;
    });
  }

  // Initiate forwarding inside the same short critical section as the
  // admission check. Do not wait for the app or a streaming response here.
  admit(forward?: () => void) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.read();
      if (state.mode !== 'serving') return false;
      const container = this.ctx.container!;
      const target = await this.target();
      const info = container.running ? await container.inspect() : null;
      if (!state.boot || state.boot.image !== target.image ||
          state.boot.fingerprint !== target.fingerprint ||
          info?.labels.boot !== state.boot.id || info.image !== target.image ||
          !container.running) {
        await this.save(held(state.boot));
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
      if (state.boot) {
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
    if (!this.authority || !digest || before.challenge !== challenge ||
        before.mode !== 'held' || before.local === 'unconfirmed') {
      throw new Error('Transition blocked');
    }
    // The authority owns the external fence, complete inventory, immutable
    // evidence and reviewed release pair. A hold may supersede a slow claim.
    const receipt = await this.authority.claim(challenge);
    if (!receipt || !Number.isSafeInteger(receipt.expires) || receipt.expires <= Date.now() ||
        receipt.expires > Date.now() + 60_000 ||
        receipt.challenge !== challenge || receipt.dispatch !== 'fenced' ||
        !Number.isSafeInteger(receipt.attempts) || receipt.attempts < 0 ||
        receipt.attempts !== receipt.reconciled || receipt.ambiguous !== 0 ||
        ![receipt.evidenceSha256, receipt.candidateSha256, receipt.fallbackSha256]
          .every(value => typeof value === 'string' && HASH.test(value)) ||
        receipt.candidateSha256 === receipt.fallbackSha256 ||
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
      const boot = launch ? { ...before.target, id: crypto.randomUUID() } : before.prior ?? undefined;
      await this.ctx.storage.put('claim/' + before.epoch, {
        action: before.action, evidenceSha256: receipt.evidenceSha256,
      });
      const next = await this.save(held(boot));
      const container = this.ctx.container!;
      const now = Date.now();
      if (receipt.expires <= now || container.running === launch) {
        throw new Error('Expired claim or changed container');
      }
      if (!launch) {
        await container.destroy();
      } else {
        this.start(boot!);
        await this.save({ ...next, mode: 'serving' });
      }
      return next.epoch;
    });
  }
}
