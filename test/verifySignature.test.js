import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifySignature, sign } from '../src/verifySignature.js';

const secret = 'It\'s a Secret to Everybody';
const body = 'Hello, World!';

test('matches GitHub\'s documented example signature', () => {
  // Example from GitHub docs "Validating webhook deliveries"
  const expected = 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17';
  assert.equal(sign(body, secret), expected);
  assert.equal(verifySignature(Buffer.from(body), expected, secret), true);
});

test('rejects wrong secret, tampered body, missing or malformed header', () => {
  const good = sign(body, secret);
  assert.equal(verifySignature(Buffer.from(body), sign(body, 'wrong'), secret), false);
  assert.equal(verifySignature(Buffer.from(body + '!'), good, secret), false);
  assert.equal(verifySignature(Buffer.from(body), undefined, secret), false);
  assert.equal(verifySignature(Buffer.from(body), 'sha1=abc', secret), false);
  assert.equal(verifySignature(Buffer.from(body), 'sha256=short', secret), false);
  assert.equal(verifySignature(Buffer.from(body), good, ''), false);
});
