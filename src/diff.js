/**
 * Prepares a PR diff for the LLM: drops files that are noise for a review
 * (lock files, minified bundles, binaries) and caps the total size so the prompt
 * stays within the model's limits and costs stay predictable.
 */

const IGNORED_PATTERNS = [
  /(^|\/)package-lock\.json$/,
  /(^|\/)yarn\.lock$/,
  /(^|\/)pnpm-lock\.yaml$/,
  /(^|\/)Cargo\.lock$/,
  /(^|\/)go\.sum$/,
  /\.min\.(js|css)$/,
  /\.(png|jpe?g|gif|ico|pdf|zip|jar|woff2?)$/i,
];

/** Splits a unified diff into one chunk per file. */
export function splitDiffByFile(diff) {
  if (!diff) return [];
  const chunks = diff.split(/^(?=diff --git )/m).filter((c) => c.trim().length > 0);
  return chunks.map((chunk) => {
    const header = chunk.match(/^diff --git a\/(.+?) b\/(.+)$/m);
    return { path: header ? header[2] : 'unknown', text: chunk };
  });
}

export function isIgnored(path) {
  return IGNORED_PATTERNS.some((re) => re.test(path));
}

/**
 * @returns {{ text: string, files: string[], skipped: string[], truncated: boolean }}
 */
export function prepareDiff(diff, maxChars = 60000) {
  const files = [];
  const skipped = [];
  let text = '';
  let truncated = false;

  for (const file of splitDiffByFile(diff)) {
    if (isIgnored(file.path)) {
      skipped.push(file.path);
      continue;
    }
    if (text.length + file.text.length > maxChars) {
      truncated = true;
      skipped.push(file.path);
      continue; // keep going: a later, smaller file may still fit
    }
    text += file.text;
    files.push(file.path);
  }
  return { text, files, skipped, truncated };
}
