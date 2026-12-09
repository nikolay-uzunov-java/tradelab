import { expect, it } from 'vitest';
import { validatePublicKey } from './public-key';

it('accepts a publishable key format', () => {
  const key = 'sb_publishable_fixture';
  expect(validatePublicKey(key)).toBe(key);
});

it.each(['sb_secret_fixture', 'legacy.jwt.token', ' sb_publishable_fixture', 'sb_publishable_'])(
  'rejects invalid or privileged format %s', (key) => expect(() => validatePublicKey(key)).toThrow(),
);
