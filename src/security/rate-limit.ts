// A single atomic upsert bounds requests across Workers sharing the D1 database.
export async function consumeLimit(db: D1Database, bucket: string, limit: number, windowSeconds: number, now = Date.now()): Promise<boolean> {
  const window = Math.floor(now / 1000 / windowSeconds) * windowSeconds;
  const row = await db.prepare(`INSERT INTO security_rate_limit (bucket, window_start, count) VALUES (?, ?, 1)
    ON CONFLICT(bucket, window_start) DO UPDATE SET count = count + 1 WHERE count < ?
    RETURNING count`).bind(bucket, window, limit).first();
  return row !== null;
}

export async function cleanupSecurityState(db: D1Database, now = new Date()): Promise<void> {
  const seconds = Math.floor(now.getTime() / 1000);
  await db.batch([
    db.prepare("DELETE FROM owner_session WHERE expires_at <= ?").bind(seconds),
    db.prepare("DELETE FROM security_rate_limit WHERE window_start < ?").bind(seconds - 86400),
    db.prepare("DELETE FROM measurement_receipt WHERE expires_at <= ?").bind(now.toISOString()),
  ]);
}
