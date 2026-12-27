CREATE TABLE owner_session (
  nonce TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_owner_session_expiry ON owner_session(expires_at);

CREATE TABLE security_rate_limit (
  bucket TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (bucket, window_start)
);
CREATE INDEX idx_security_rate_limit_window ON security_rate_limit(window_start);
