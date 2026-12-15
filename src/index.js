import 'dotenv/config';
import { createApp } from './server.js';
import { createGitHubClient } from './github.js';
import { createGeminiClient } from './gemini.js';
import { reviewPullRequest } from './reviewPullRequest.js';
import { createActivityLog, withActivity } from './activity.js';

const {
  PORT = 3000,
  WEBHOOK_SECRET,
  GITHUB_TOKEN,
  GEMINI_API_KEY,
  GEMINI_MODEL = 'gemini-2.5-flash',
  MAX_DIFF_CHARS = '60000',
} = process.env;

const missing = ['WEBHOOK_SECRET', 'GITHUB_TOKEN', 'GEMINI_API_KEY'].filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing environment variables: ${missing.join(', ')}. Copy .env.example to .env and fill it in.`);
  process.exit(1);
}

const github = createGitHubClient({ token: GITHUB_TOKEN });
const gemini = createGeminiClient({ apiKey: GEMINI_API_KEY, model: GEMINI_MODEL });

const activity = createActivityLog();

const app = createApp({
  webhookSecret: WEBHOOK_SECRET,
  activity,
  info: { model: GEMINI_MODEL },
  onPullRequest: withActivity(activity, (pr) =>
    reviewPullRequest(pr, { github, gemini, maxDiffChars: Number(MAX_DIFF_CHARS) }),
  ),
});

app.listen(PORT, () => {
  console.log(`LLM PR Reviewer listening on http://localhost:${PORT}  (dashboard: /, webhook: POST /webhook, model ${GEMINI_MODEL})`);
});
