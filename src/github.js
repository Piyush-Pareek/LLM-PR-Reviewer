/**
 * Minimal GitHub REST client: just the three calls the bot needs.
 * Uses the built-in fetch (Node 18+). `fetchImpl` can be swapped out in tests.
 */

const API = 'https://api.github.com';

export const COMMENT_MARKER = '<!-- llm-pr-reviewer -->';

export function createGitHubClient({ token, fetchImpl = fetch, apiBase = API }) {
  if (!token) throw new Error('GITHUB_TOKEN is required');

  async function request(path, { method = 'GET', accept = 'application/vnd.github+json', body } = {}) {
    const res = await fetchImpl(`${apiBase}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'llm-pr-reviewer',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`GitHub ${method} ${path} failed: ${res.status} ${detail.slice(0, 300)}`);
    }
    return res;
  }

  return {
    /** The PR's changes as a unified diff (same as adding .diff to the PR URL). */
    async getPullRequestDiff(owner, repo, number) {
      const res = await request(`/repos/${owner}/${repo}/pulls/${number}`, {
        accept: 'application/vnd.github.v3.diff',
      });
      return res.text();
    },

    /**
     * Posts the review as a PR comment. PRs are issues in GitHub's API, so this uses
     * the issue comments endpoint. If the bot already commented on this PR (found by a
     * hidden marker), that comment is updated instead, so each new push doesn't spam the PR.
     */
    async upsertReviewComment(owner, repo, number, body) {
      const fullBody = `${COMMENT_MARKER}\n${body}`;
      const res = await request(`/repos/${owner}/${repo}/issues/${number}/comments?per_page=100`);
      const comments = await res.json();
      const existing = comments.find((c) => typeof c.body === 'string' && c.body.includes(COMMENT_MARKER));

      if (existing) {
        const upd = await request(`/repos/${owner}/${repo}/issues/comments/${existing.id}`, {
          method: 'PATCH',
          body: { body: fullBody },
        });
        return { action: 'updated', comment: await upd.json() };
      }
      const created = await request(`/repos/${owner}/${repo}/issues/${number}/comments`, {
        method: 'POST',
        body: { body: fullBody },
      });
      return { action: 'created', comment: await created.json() };
    },
  };
}
