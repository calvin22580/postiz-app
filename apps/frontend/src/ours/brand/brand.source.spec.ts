import { afterEach, describe, expect, it, vi } from 'vitest';
import { brand, sourceAt } from './brand';

const repository = 'https://github.com/calvin22580/postiz-app';
const commit = '6d9cc5705a1b2c3d4e5f60718293a4b5c6d7e8f9';

describe('"Source code" link', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('opens the repository when no commit was recorded (local dev)', () => {
    expect(brand.sourceCodeUrl).toBe(repository);
    expect(sourceAt(repository)).toBe(repository);
    expect(sourceAt(repository, '')).toBe(repository);
  });

  it('opens the exact commit a deploy recorded', () => {
    expect(sourceAt(repository, commit)).toBe(`${repository}/tree/${commit}`);
    expect(sourceAt(`${repository}/`, commit)).toBe(`${repository}/tree/${commit}`);
  });

  it('ignores anything that is not a commit id', () => {
    for (const value of ['main', 'HEAD', `${commit}\n`, '../evil', 'abc']) {
      expect(sourceAt(repository, value)).toBe(repository);
    }
  });

  it('reads the commit the image was built with', async () => {
    vi.stubEnv('NEXT_PUBLIC_SOURCE_COMMIT', commit);
    vi.resetModules();
    const fresh = await import('./brand');
    expect(fresh.brand.sourceCodeUrl).toBe(`${repository}/tree/${commit}`);
  });
});
