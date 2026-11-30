// The daily allowance: every design counts against the signed-in account and against the
// household's address, and both must have room. Days are UTC dates.

export const DAILY_LIMIT = 3;

/** Today's UTC date, and when it ends, as an ISO string. */
export function today(now = Date.now()) {
  const date = new Date(now);
  const day = date.toISOString().slice(0, 10);
  const resetsAt = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)).toISOString();
  return { day, resetsAt };
}

/** What `/me` and `/design` report: how many are left today, and when the count resets. */
export function summary(used, limit, resetsAt) {
  const spent = Math.min(limit, Math.max(...used, 0));
  return { limit, used: spent, left: limit - spent, resetsAt };
}

/** A store backed by Cloudflare D1 (see schema.sql). */
export function d1Store(db) {
  const counts = async (day, subjects) => {
    const { results } = await db
      .prepare(`SELECT subject, used FROM usage WHERE day = ? AND subject IN (${subjects.map(() => '?').join(', ')})`)
      .bind(day, ...subjects)
      .all();
    return subjects.map((subject) => results.find((row) => row.subject === subject)?.used ?? 0);
  };
  return {
    counts,
    async upsertUser(user, now) {
      await db
        .prepare('INSERT INTO users (id, name, first_seen, last_seen) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen')
        .bind(user.id, user.name, now, now)
        .run();
    },
    /** Take one from each subject if all have room. Resolves to the counts after, and whether it was taken. */
    async claim(day, subjects, limit) {
      const before = await counts(day, subjects);
      if (before.some((used) => used >= limit)) return { taken: false, used: before };
      const results = await db.batch([
        ...subjects.map((subject) => db.prepare('INSERT INTO usage (day, subject, used) VALUES (?, ?, 0) ON CONFLICT (day, subject) DO NOTHING').bind(day, subject)),
        ...subjects.map((subject) => db.prepare('UPDATE usage SET used = used + 1 WHERE day = ? AND subject = ? AND used < ?').bind(day, subject, limit)),
      ]);
      const changed = results.slice(subjects.length).map((result) => result.meta?.changes ?? 0);
      if (changed.every((change) => change === 1)) return { taken: true, used: before.map((used) => used + 1) };
      // Another request took the last one between the read and the write: give back what we took.
      await db.batch(subjects.filter((_, index) => changed[index] === 1).map((subject) => db.prepare('UPDATE usage SET used = MAX(used - 1, 0) WHERE day = ? AND subject = ?').bind(day, subject)));
      return { taken: false, used: await counts(day, subjects) };
    },
    async refund(day, subjects) {
      await db.batch(subjects.map((subject) => db.prepare('UPDATE usage SET used = MAX(used - 1, 0) WHERE day = ? AND subject = ?').bind(day, subject)));
      return counts(day, subjects);
    },
  };
}

/** The same in memory, for tests and local runs. */
export function memoryStore() {
  const usage = new Map();
  const users = new Map();
  const key = (day, subject) => `${day} ${subject}`;
  const counts = async (day, subjects) => subjects.map((subject) => usage.get(key(day, subject)) ?? 0);
  return {
    users,
    counts,
    async upsertUser(user) {
      users.set(user.id, user);
    },
    async claim(day, subjects, limit) {
      const before = await counts(day, subjects);
      if (before.some((used) => used >= limit)) return { taken: false, used: before };
      subjects.forEach((subject, index) => usage.set(key(day, subject), before[index] + 1));
      return { taken: true, used: before.map((used) => used + 1) };
    },
    async refund(day, subjects) {
      for (const subject of subjects) usage.set(key(day, subject), Math.max(0, (usage.get(key(day, subject)) ?? 0) - 1));
      return counts(day, subjects);
    },
  };
}
