/**
 * In-memory log of recent reviews for the dashboard. Keeps the newest `limit` entries.
 * It resets when the server restarts. A database would be the next step if history matters.
 */
export function createActivityLog(limit = 50) {
  const entries = [];
  let nextId = 1;

  return {
    /** Records a new review as "reviewing" and returns its entry. */
    start(pr) {
      const entry = {
        id: nextId++,
        repo: `${pr.owner}/${pr.repo}`,
        number: pr.number,
        title: pr.title || '',
        prUrl: `https://github.com/${pr.owner}/${pr.repo}/pull/${pr.number}`,
        status: 'reviewing',
        startedAt: new Date().toISOString(),
        finishedAt: null,
        commentUrl: null,
        error: null,
      };
      entries.unshift(entry);
      if (entries.length > limit) entries.length = limit;
      return entry;
    },

    finish(entry, { status, commentUrl = null, error = null }) {
      Object.assign(entry, {
        status,
        commentUrl,
        error: error ? String(error).slice(0, 300) : null,
        finishedAt: new Date().toISOString(),
      });
    },

    list() {
      return entries.map((e) => ({ ...e }));
    },
  };
}

/** Wraps a review function so every run is recorded in the activity log. */
export function withActivity(activity, review) {
  return async (pr) => {
    const entry = activity.start(pr);
    try {
      const result = await review(pr);
      if (result?.skipped) activity.finish(entry, { status: 'skipped' });
      else activity.finish(entry, { status: result?.action === 'updated' ? 'updated' : 'posted', commentUrl: result?.commentUrl });
      return result;
    } catch (err) {
      activity.finish(entry, { status: 'failed', error: err.message });
      throw err;
    }
  };
}
