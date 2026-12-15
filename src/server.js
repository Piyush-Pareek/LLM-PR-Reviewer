import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifySignature } from './verifySignature.js';

/** PR actions that should trigger a review. "synchronize" = new commits pushed to the PR. */
export const REVIEW_ACTIONS = new Set(['opened', 'reopened', 'synchronize', 'ready_for_review']);

/**
 * Builds the Express app. Dependencies are passed in so tests can use fakes.
 *
 * @param {object} opts
 * @param {string} opts.webhookSecret
 * @param {(pr: object) => Promise<any>} opts.onPullRequest  runs the review
 * @param {object} [opts.logger]
 * @param {object} [opts.activity]  activity log for the dashboard (see activity.js)
 * @param {object} [opts.info]  shown on the dashboard, e.g. { model }
 */
export function createApp({ webhookSecret, onPullRequest, logger = console, activity, info = {} }) {
  if (!webhookSecret) throw new Error('WEBHOOK_SECRET is required');

  const app = express();

  const startedAt = Date.now();
  const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));

  // Read-only dashboard: shows status and recent reviews. It cannot trigger reviews.
  app.use(express.static(publicDir));
  app.get('/api/status', (_req, res) =>
    res.json({ status: 'ok', uptimeSeconds: Math.round((Date.now() - startedAt) / 1000), ...info }),
  );
  app.get('/api/reviews', (_req, res) => res.json(activity ? activity.list() : []));

  // Keep the raw bytes: the HMAC must be computed over exactly what GitHub sent,
  // not over JSON we re-serialise (key order and whitespace could differ).
  app.post(
    '/webhook',
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    }),
    (req, res) => {
      const signature = req.get('X-Hub-Signature-256');
      if (!verifySignature(req.rawBody, signature, webhookSecret)) {
        logger.warn('Rejected webhook: invalid or missing signature');
        return res.status(401).json({ error: 'invalid signature' });
      }

      const event = req.get('X-GitHub-Event');
      const payload = req.body;

      if (event === 'ping') return res.json({ message: 'pong' });
      if (event !== 'pull_request') return res.status(202).json({ message: `ignored event: ${event}` });

      const { action, pull_request: pull, repository } = payload;
      if (!REVIEW_ACTIONS.has(action)) return res.status(202).json({ message: `ignored action: ${action}` });
      if (pull?.draft) return res.status(202).json({ message: 'ignored: draft PR' });

      const pr = {
        owner: repository.owner.login,
        repo: repository.name,
        number: pull.number,
        title: pull.title,
        body: pull.body,
      };

      // GitHub waits only 10 seconds for a response, and an LLM review can take longer.
      // So reply 202 Accepted right away and do the review in the background.
      res.status(202).json({ message: 'review started', pr: `${pr.owner}/${pr.repo}#${pr.number}` });

      Promise.resolve()
        .then(() => onPullRequest(pr))
        .catch((err) => logger.error(`Review failed for ${pr.owner}/${pr.repo}#${pr.number}: ${err.message}`));
    },
  );

  // Malformed JSON and other body-parser errors
  app.use((err, _req, res, _next) => {
    res.status(err.status || 400).json({ error: err.type === 'entity.parse.failed' ? 'invalid JSON' : err.message });
  });

  return app;
}
