// Sends a signed fake "pull_request opened" webhook to your local server, so you can
// test without opening a real PR. Usage:
//   node scripts/send-test-webhook.js <owner> <repo> <prNumber> [url]
// The PR must really exist: the server will fetch its diff and comment on it.
import 'dotenv/config';
import { sign } from '../src/verifySignature.js';

const [owner, repo, number, url = `http://localhost:${process.env.PORT || 3000}/webhook`] = process.argv.slice(2);
if (!owner || !repo || !number) {
  console.error('Usage: node scripts/send-test-webhook.js <owner> <repo> <prNumber> [url]');
  process.exit(1);
}

const body = JSON.stringify({
  action: 'opened',
  pull_request: { number: Number(number), title: 'Test PR', body: '', draft: false },
  repository: { name: repo, owner: { login: owner } },
});

const res = await fetch(url, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-GitHub-Event': 'pull_request',
    'X-Hub-Signature-256': sign(body, process.env.WEBHOOK_SECRET),
  },
  body,
});
console.log(res.status, await res.text());
