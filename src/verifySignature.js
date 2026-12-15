import crypto from 'node:crypto';

/**
 * Checks GitHub's webhook signature.
 *
 * GitHub computes HMAC-SHA256(secret, raw request body) and sends it in the
 * `X-Hub-Signature-256` header as "sha256=<hex>". We recompute it from the exact
 * raw bytes we received and compare. A request without the right secret cannot
 * produce a matching signature, so random people can't trigger the bot.
 *
 * @param {Buffer|string} rawBody  the body exactly as received (not re-serialised JSON)
 * @param {string|undefined} signatureHeader  value of X-Hub-Signature-256
 * @param {string} secret  the webhook secret configured on GitHub
 * @returns {boolean}
 */
export function verifySignature(rawBody, signatureHeader, secret) {
  if (!secret || !signatureHeader || rawBody == null) return false;
  if (!signatureHeader.startsWith('sha256=')) return false;

  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signatureHeader, 'utf8');
  // timingSafeEqual throws on different lengths, and a length mismatch means "invalid" anyway.
  if (a.length !== b.length) return false;
  // Constant-time compare, so an attacker can't learn the signature byte by byte from response timings.
  return crypto.timingSafeEqual(a, b);
}

/** Helper for tests and local scripts: produce the header GitHub would send. */
export function sign(rawBody, secret) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}
