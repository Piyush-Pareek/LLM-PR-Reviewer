import { prepareDiff } from './diff.js';
import { buildPrompt } from './gemini.js';

/**
 * The bot's core pipeline: PR diff -> Gemini -> PR comment.
 *
 * @param {object} pr  { owner, repo, number, title, body }
 * @param {object} deps  { github, gemini, maxDiffChars, logger }
 */
export async function reviewPullRequest(pr, { github, gemini, maxDiffChars = 60000, logger = console }) {
  const { owner, repo, number } = pr;
  const tag = `${owner}/${repo}#${number}`;

  const rawDiff = await github.getPullRequestDiff(owner, repo, number);
  const prepared = prepareDiff(rawDiff, maxDiffChars);

  if (!prepared.text) {
    logger.info(`[${tag}] nothing reviewable in diff, skipping`);
    return { skipped: true };
  }

  const prompt = buildPrompt({ title: pr.title, description: pr.body, diff: prepared.text, ...prepared });
  const review = await gemini.generate(prompt);

  const footer = [
    '',
    '---',
    `<sub>🤖 Automated review by ${gemini.model ?? 'Gemini'} · ${prepared.files.length} file(s) reviewed` +
      (prepared.skipped.length ? ` · ${prepared.skipped.length} skipped` : '') +
      ' · AI feedback can be wrong, so verify before acting on it.</sub>',
  ].join('\n');

  const body = `## 🤖 AI Code Review\n\n${review}\n${footer}`;
  const result = await github.upsertReviewComment(owner, repo, number, body);
  logger.info(`[${tag}] review comment ${result.action}`);
  return { skipped: false, action: result.action, commentUrl: result.comment?.html_url ?? null };
}
