import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGitHubClient, COMMENT_MARKER } from '../src/github.js';
import { createGeminiClient } from '../src/gemini.js';
import { reviewPullRequest } from '../src/reviewPullRequest.js';

const silent = { info() {}, warn() {}, error() {} };
const DIFF = 'diff --git a/sum.js b/sum.js\n--- a/sum.js\n+++ b/sum.js\n@@ -0,0 +1,3 @@\n+for (i...) for (j...) total++\n';

/** Fake fetch that plays both GitHub and Gemini and records every call. */
function fakeFetch({ existingComments = [] } = {}) {
  const calls = [];
  const impl = async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.push({ url, method, headers: init.headers, body: init.body });
    const json = (data) => new Response(JSON.stringify(data), { status: 200 });

    if (url.includes('generativelanguage')) {
      return json({ candidates: [{ content: { parts: [{ text: '### Summary\nLooks fine. O(n^2) loop.' }] } }] });
    }
    if (url.endsWith('/pulls/7') && method === 'GET') return new Response(DIFF, { status: 200 });
    if (url.includes('/issues/7/comments?') && method === 'GET') return json(existingComments);
    if (url.endsWith('/issues/7/comments') && method === 'POST') return json({ id: 1 });
    if (url.includes('/issues/comments/') && method === 'PATCH') return json({ id: 99 });
    return new Response('not found', { status: 404 });
  };
  return { impl, calls };
}

const pr = { owner: 'octocat', repo: 'demo', number: 7, title: 'Add sum', body: 'Adds a sum' };

test('fetches the diff, asks Gemini, posts the review as a PR comment', async () => {
  const f = fakeFetch();
  const github = createGitHubClient({ token: 'gh-token', fetchImpl: f.impl });
  const gemini = createGeminiClient({ apiKey: 'g-key', model: 'gemini-test', fetchImpl: f.impl });

  const result = await reviewPullRequest(pr, { github, gemini, logger: silent });
  assert.equal(result.action, 'created');

  const diffCall = f.calls[0];
  assert.match(diffCall.url, /\/repos\/octocat\/demo\/pulls\/7$/);
  assert.equal(diffCall.headers.Accept, 'application/vnd.github.v3.diff');
  assert.equal(diffCall.headers.Authorization, 'Bearer gh-token');

  const geminiCall = f.calls.find((c) => c.url.includes('generativelanguage'));
  assert.match(geminiCall.url, /models\/gemini-test:generateContent$/);
  assert.equal(geminiCall.headers['x-goog-api-key'], 'g-key');
  const prompt = JSON.parse(geminiCall.body).contents[0].parts[0].text;
  assert.ok(prompt.includes(DIFF.trim()), 'diff is in the prompt');
  assert.ok(prompt.includes('complexity'), 'asks for complexity notes');

  const post = f.calls.find((c) => c.method === 'POST' && c.url.endsWith('/issues/7/comments'));
  const comment = JSON.parse(post.body).body;
  assert.ok(comment.startsWith(COMMENT_MARKER));
  assert.ok(comment.includes('Looks fine. O(n^2) loop.'));
});

test('updates its earlier comment instead of posting a new one on new pushes', async () => {
  const f = fakeFetch({ existingComments: [{ id: 5, body: 'human comment' }, { id: 99, body: `${COMMENT_MARKER}\nold` }] });
  const github = createGitHubClient({ token: 't', fetchImpl: f.impl });
  const gemini = createGeminiClient({ apiKey: 'k', fetchImpl: f.impl });

  const result = await reviewPullRequest(pr, { github, gemini, logger: silent });
  assert.equal(result.action, 'updated');
  assert.ok(f.calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/issues/comments/99')));
  assert.ok(!f.calls.some((c) => c.method === 'POST' && c.url.includes('/issues/7/comments')));
});

test('surfaces Gemini errors instead of posting an empty review', async () => {
  const impl = async (url) =>
    url.includes('generativelanguage')
      ? new Response('quota exceeded', { status: 429 })
      : new Response(DIFF, { status: 200 });
  const github = createGitHubClient({ token: 't', fetchImpl: impl });
  const gemini = createGeminiClient({ apiKey: 'k', fetchImpl: impl });
  await assert.rejects(reviewPullRequest(pr, { github, gemini, logger: silent }), /Gemini request failed: 429/);
});
