"""Additive migration. Totals are in kopecks, immutable receipts survive retries."""

SCHEMA = """
CREATE TABLE IF NOT EXISTS heartbeat(id INTEGER PRIMARY KEY CHECK(id=1),at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS refunds(bill TEXT PRIMARY KEY REFERENCES bills, amount INTEGER NOT NULL CHECK(amount>0));
CREATE VIEW IF NOT EXISTS sales AS
 SELECT b.*,j.paid,j.checked,j.failures,j.lease,j.due,
 CASE b.status WHEN 'refunded' THEN b.amount WHEN 'partial_refund' THEN r.amount ELSE 0 END refund,
 CASE b.status WHEN 'paid' THEN b.amount WHEN 'partial_refund' THEN b.amount-r.amount WHEN 'refunded' THEN 0 END net
 FROM bills b LEFT JOIN checks j ON j.bill=b.id LEFT JOIN refunds r ON r.bill=b.id;
CREATE TABLE IF NOT EXISTS itemization(bill TEXT PRIMARY KEY REFERENCES bills,details TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fulfillment(number INTEGER PRIMARY KEY AUTOINCREMENT,bill TEXT UNIQUE REFERENCES bills,actor TEXT REFERENCES profiles,at INTEGER);
CREATE TABLE IF NOT EXISTS payouts(bill TEXT PRIMARY KEY REFERENCES bills,fee INTEGER NOT NULL,amount INTEGER NOT NULL,actor TEXT REFERENCES profiles,at INTEGER);
CREATE TABLE IF NOT EXISTS delivery(id TEXT PRIMARY KEY,bill TEXT REFERENCES partners(bill),status TEXT,created INTEGER,due INTEGER,tries INTEGER DEFAULT 0,acked INTEGER);
CREATE INDEX IF NOT EXISTS outstanding ON delivery(due) WHERE acked IS NULL;
CREATE TABLE IF NOT EXISTS wallets(id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT REFERENCES profiles,title TEXT,opening INTEGER CHECK(opening>=0),UNIQUE(owner,title));
CREATE TABLE IF NOT EXISTS moves(owner TEXT REFERENCES profiles,k TEXT,src INTEGER REFERENCES wallets,dst INTEGER REFERENCES wallets,amount INTEGER CHECK(amount>0),at INTEGER,PRIMARY KEY(owner,k),CHECK(src!=dst));
CREATE INDEX IF NOT EXISTS source_moves ON moves(src);
CREATE INDEX IF NOT EXISTS target_moves ON moves(dst);
CREATE VIEW IF NOT EXISTS balances AS SELECT w.*,opening+
 coalesce((SELECT sum(amount) FROM moves WHERE dst=w.id),0)-
 coalesce((SELECT sum(amount) FROM moves WHERE src=w.id),0) balance FROM wallets w;
CREATE TABLE IF NOT EXISTS originals(entry INTEGER PRIMARY KEY REFERENCES entries ON DELETE CASCADE,signature TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS holds(id TEXT PRIMARY KEY,owner TEXT REFERENCES profiles,k TEXT,fingerprint TEXT,recipient TEXT REFERENCES profiles,amount INTEGER,note TEXT,ready INTEGER,expires INTEGER,state TEXT,UNIQUE(owner,k));
CREATE TABLE IF NOT EXISTS merges(source INTEGER PRIMARY KEY REFERENCES tickets,target INTEGER REFERENCES tickets, CHECK(source!=target));
CREATE TABLE IF NOT EXISTS confirmations(session TEXT PRIMARY KEY REFERENCES sessions(hash) ON DELETE CASCADE,at INTEGER NOT NULL);
"""
