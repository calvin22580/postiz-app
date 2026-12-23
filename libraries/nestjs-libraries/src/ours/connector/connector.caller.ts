// OURS (2026-12-23): which approved connection is making this request. Kept
// apart from upstream's request context (chat/async.storage.ts), whose
// organisation is handed to every tool: the bearer never goes that way.
import { AsyncLocalStorage } from 'node:async_hooks';

export type ConnectorCaller = { connectionId: string; userId: string; token: string };

const als = new AsyncLocalStorage<ConnectorCaller>();

export function runWithCaller<T>(caller: ConnectorCaller, fn: () => Promise<T> | T) {
  return als.run(caller, fn);
}

export function getCaller(): ConnectorCaller | undefined {
  return als.getStore();
}
