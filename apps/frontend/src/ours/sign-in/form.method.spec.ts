// OURS (2026-12-24): QA R36-001. Every form that takes a password, a code
// or a signed-out email says method="post". This reads the source, so a new
// form without it fails here.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx$/.test(name) && !/\.spec\.tsx$/.test(name) ? [path] : [];
  });

// the forms this applies to
const sensitive = /type="password"|'password'|name="password"|name="code"|components[\\/]auth[\\/]/;

// each <form …> opening tag, read up to the > that closes it, so a > inside
// {…} (an arrow function, a comparison) doesn't end the tag early
const formTags = (source: string) =>
  [...source.matchAll(/<form\b/g)].map((m) => {
    let depth = 0;
    for (let i = m.index!; i < source.length; i++) {
      const c = source[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) return source.slice(m.index!, i + 1);
    }
    return source.slice(m.index!);
  });

describe('reading a form tag', () => {
  it('reads past a > inside braces', () => {
    expect(formTags('<form onSubmit={(e) => e.preventDefault()} method="post">x</form>')).toEqual([
      '<form onSubmit={(e) => e.preventDefault()} method="post">',
    ]);
  });
});

describe('forms that take a password, a code or a signed-out email', () => {
  const checked = files(root).filter((path) => sensitive.test(readFileSync(path, 'utf8')) || sensitive.test(path));

  it('include the sign-in, sign-up and password forms', () => {
    const names = checked.map((path) => relative(root, path));
    for (const expected of ['login.tsx', 'register.tsx', 'forgot.tsx', 'forgot-return.tsx', 'activate.tsx', 'trial.registration.tsx', 'owner.registration.tsx']) {
      expect(names.some((name) => name.endsWith(expected))).toBe(true);
    }
  });

  it('are all sent by POST', () => {
    const missing = checked.flatMap((path) =>
      formTags(readFileSync(path, 'utf8'))
        .filter((tag) => !/\bmethod="post"/i.test(tag))
        .map((tag) => `${relative(root, path)}: ${tag.slice(0, 80)}`)
    );
    expect(missing).toEqual([]);
  });
});
