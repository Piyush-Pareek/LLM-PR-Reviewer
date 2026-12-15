import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { sign } from '../src/verifySignature.js';

const SECRET = 'test-secret';
const silent = { info() {}, warn() {}, error() {} };

async function withServer(onPullRequest, fn) {
  const app = createApp({ webhookSecret: SECRET, onPullRequest, logger: silent });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(url);
  } finally {
    server.close();
  }
}

function send(url, event, payload, { secret = SECRET, signature } = {}) {
  const body = JSON.stringify(payload);
  return fetch(`${url}/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-GitHub-Event': event,
      'X-Hub-Signature-256': signature ?? sign(body, secret),
    },
    body,
  });
}

const prPayload = (action, extra = {}) => ({
  action,
  pull_request: { number: 7, title: 'Add feature', body: 'desc', draft: false, ...extra },
  repository: { name: 'demo', owner: { login: 'octocat' } },
});

test('rejects bad or missing signatures with 401 and never runs a review', async () => {
  let called = false;
  await withServer(async () => { called = true; }, async (url) => {
    assert.equal((await send(url, 'pull_request', prPayload('opened'), { secret: 'wrong' })).status, 401);
    assert.equal((await send(url, 'pull_request', prPayload('opened'), { signature: '' })).status, 401);
  });
  assert.equal(called, false);
});

test('answers GitHub ping', async () => {
  await withServer(async () => {}, async (url) => {
    const res = await send(url, 'ping', { zen: 'hi' });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { message: 'pong' });
  });
});

test('opened PR returns 202 immediately and triggers a review', async () => {
  let received;
  const done = new Promise((resolve) => {
    received = resolve;
  });
  await withServer(async (pr) => received(pr), async (url) => {
    const res = await send(url, 'pull_request', prPayload('opened'));
    assert.equal(res.status, 202);
    const pr = await done;
    assert.deepEqual(pr, { owner: 'octocat', repo: 'demo', number: 7, title: 'Add feature', body: 'desc' });
  });
});

test('ignores closed PRs, drafts and other events', async () => {
  let calls = 0;
  await withServer(async () => { calls++; }, async (url) => {
    assert.equal((await send(url, 'pull_request', prPayload('closed'))).status, 202);
    assert.equal((await send(url, 'pull_request', prPayload('opened', { draft: true }))).status, 202);
    assert.equal((await send(url, 'push', { ref: 'main' })).status, 202);
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls, 0);
});

test('serves the dashboard and its JSON endpoints', async () => {
  const { createActivityLog } = await import('../src/activity.js');
  const activity = createActivityLog();
  activity.start({ owner: 'octocat', repo: 'demo', number: 9, title: 'x' });
  const app = createApp({ webhookSecret: SECRET, onPullRequest: async () => {}, logger: silent, activity, info: { model: 'gemini-test' } });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(url + '/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /PR Reviewer/);
    const status = await (await fetch(url + '/api/status')).json();
    assert.equal(status.model, 'gemini-test');
    const reviews = await (await fetch(url + '/api/reviews')).json();
    assert.equal(reviews[0].number, 9);
  } finally {
    server.close();
  }
});
