CREATE TABLE IF NOT EXISTS outbound(
  key TEXT PRIMARY KEY, run TEXT NOT NULL, session TEXT NOT NULL, body TEXT NOT NULL,
  state TEXT DEFAULT 'pending', attempts INTEGER DEFAULT 0,
  due INTEGER DEFAULT 0, lease TEXT, until_ms INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS pending_outbound ON outbound(run,session) WHERE state!='done';
CREATE TABLE IF NOT EXISTS outbound_holds(
  run TEXT NOT NULL, session TEXT NOT NULL, event TEXT NOT NULL, reason TEXT NOT NULL,
  PRIMARY KEY(run,session)
);
CREATE TABLE IF NOT EXISTS worker_retries(
  run TEXT NOT NULL, session TEXT NOT NULL, event TEXT NOT NULL,
  failures INTEGER NOT NULL, due REAL NOT NULL, cause TEXT NOT NULL,
  PRIMARY KEY(run,session,event)
);
CREATE TABLE IF NOT EXISTS market_work(
  run TEXT NOT NULL, session TEXT NOT NULL, event TEXT NOT NULL, body TEXT NOT NULL,
  state TEXT DEFAULT 'pending', attempts INTEGER DEFAULT 0, due REAL DEFAULT 0, outcome TEXT,
  PRIMARY KEY(run,session,event)
);
CREATE TABLE IF NOT EXISTS market_plans(
  run TEXT NOT NULL, session TEXT NOT NULL, event TEXT NOT NULL, plan TEXT NOT NULL,
  PRIMARY KEY(run,session,event)
);
CREATE TABLE IF NOT EXISTS market_steps(
  run TEXT, session TEXT, event TEXT, decision TEXT, facts TEXT, result TEXT
);
CREATE TABLE IF NOT EXISTS market_questions(
  run TEXT, session TEXT, event TEXT, topic TEXT, answer TEXT,
  PRIMARY KEY(run,session,event,topic)
);
CREATE TABLE IF NOT EXISTS market_effects(
  id TEXT PRIMARY KEY, receipt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS market_approvals(
  run TEXT, session TEXT, event TEXT, approval_id TEXT NOT NULL, subject TEXT NOT NULL,
  amount INTEGER NOT NULL, channel TEXT NOT NULL, notified INTEGER DEFAULT 0,
  PRIMARY KEY(run,session,event), UNIQUE(run,session,approval_id)
);
CREATE TABLE IF NOT EXISTS market_deliveries(
  run TEXT, session TEXT, event TEXT, order_id TEXT NOT NULL, expected TEXT NOT NULL,
  reads INTEGER DEFAULT 0, notified INTEGER DEFAULT 0,
  PRIMARY KEY(run,session,event)
);
CREATE INDEX IF NOT EXISTS market_delivery_by_order ON market_deliveries(run,session,order_id);
-- Link a later inbound request to the original booking without rewriting
-- either inbox message or its first public answer.
CREATE TABLE IF NOT EXISTS market_followups(
  run TEXT, session TEXT, event TEXT, original TEXT NOT NULL,
  PRIMARY KEY(run,session,event)
);

CREATE TABLE IF NOT EXISTS owner_exception_scope(
  run TEXT, session TEXT, event TEXT, reason TEXT NOT NULL,
  PRIMARY KEY(run,session,event)
);

CREATE TABLE IF NOT EXISTS discount_reviews(
  run TEXT, session TEXT, event TEXT, channel TEXT NOT NULL, notice TEXT,
  PRIMARY KEY(run,session,event)
);
