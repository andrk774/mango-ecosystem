"""Additive schema. Keep money in integer kopecks and time in UTC."""

SCHEMA = """
CREATE TABLE IF NOT EXISTS active_shop(session TEXT PRIMARY KEY REFERENCES sessions(hash) ON DELETE CASCADE, owner TEXT REFERENCES profiles);
CREATE TABLE IF NOT EXISTS shortcuts(owner TEXT PRIMARY KEY REFERENCES profiles, actions TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS imports(owner TEXT, batch TEXT, created INTEGER, matches INTEGER, skipped INTEGER, imported INTEGER, total INTEGER,
 PRIMARY KEY(owner,batch), FOREIGN KEY(owner,batch) REFERENCES batches);
CREATE INDEX IF NOT EXISTS by_file ON entries(name,batch);
CREATE TABLE IF NOT EXISTS goals(id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT REFERENCES profiles,title TEXT,target INTEGER,deadline TEXT,
 saved INTEGER DEFAULT 0 CHECK(saved>=0 AND saved<=target));
CREATE TABLE IF NOT EXISTS plans(id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT REFERENCES profiles,kind TEXT,title TEXT,amount INTEGER,day TEXT,anchor INTEGER,notified INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS upcoming ON plans(day,notified);
CREATE TABLE IF NOT EXISTS meeting_preferences(owner TEXT PRIMARY KEY REFERENCES meetings ON DELETE CASCADE, channel TEXT);
CREATE TABLE IF NOT EXISTS guardians(owner TEXT PRIMARY KEY REFERENCES profiles, helper TEXT REFERENCES profiles);
CREATE TABLE IF NOT EXISTS permissions(id TEXT PRIMARY KEY, owner TEXT REFERENCES profiles, helper TEXT REFERENCES profiles,
 k TEXT,fingerprint TEXT,recipient TEXT,amount INTEGER,note TEXT, expires INTEGER,state TEXT,UNIQUE(owner,k));
CREATE TABLE IF NOT EXISTS expenses(id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT REFERENCES profiles, actor TEXT REFERENCES profiles,
 day TEXT, title TEXT,amount INTEGER, original INTEGER REFERENCES expenses, k TEXT, UNIQUE(owner,k));
CREATE INDEX IF NOT EXISTS expense_month ON expenses(owner,day);
CREATE TABLE IF NOT EXISTS reserve_rate(owner TEXT PRIMARY KEY REFERENCES profiles, rate INTEGER CHECK(rate BETWEEN 0 AND 100));
CREATE TABLE IF NOT EXISTS opinions(id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT REFERENCES profiles,party TEXT,source TEXT,day TEXT,
 reason TEXT,actor TEXT REFERENCES profiles,created INTEGER,removed_by TEXT,removed_at INTEGER,removal TEXT);
CREATE TABLE IF NOT EXISTS partners(owner TEXT REFERENCES profiles,partner TEXT,external TEXT,bill TEXT UNIQUE REFERENCES bills,PRIMARY KEY(owner,partner,external));
CREATE TABLE IF NOT EXISTS inbox(bill TEXT REFERENCES bills, kind TEXT, ref TEXT,received INTEGER, delivered INTEGER,PRIMARY KEY(bill,kind,ref));
CREATE INDEX IF NOT EXISTS waiting ON inbox(received) WHERE delivered IS NULL;
CREATE TABLE IF NOT EXISTS receipts(token TEXT PRIMARY KEY,bill TEXT UNIQUE REFERENCES bills,expires INTEGER);
"""
