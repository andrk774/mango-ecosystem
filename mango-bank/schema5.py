"""Shared records have no foreign key to personal transactions."""

SCHEMA = """
CREATE TABLE IF NOT EXISTS families(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL UNIQUE REFERENCES profiles,
 title TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS family_access(
 id TEXT PRIMARY KEY, family TEXT NOT NULL REFERENCES families,
 member TEXT NOT NULL REFERENCES profiles, expires INTEGER NOT NULL,
 accepted INTEGER, UNIQUE(family,member));
CREATE INDEX IF NOT EXISTS family_invites ON family_access(member,accepted,expires);
CREATE TABLE IF NOT EXISTS family_entries(
 id INTEGER PRIMARY KEY AUTOINCREMENT, family TEXT NOT NULL REFERENCES families,
 author TEXT NOT NULL REFERENCES profiles, k TEXT NOT NULL,
 day TEXT NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount!=0),
 UNIQUE(family,author,k));
CREATE INDEX IF NOT EXISTS family_history ON family_entries(family,day,id);
CREATE TABLE IF NOT EXISTS subscription_choices(
 owner TEXT NOT NULL REFERENCES profiles, fingerprint TEXT NOT NULL,
 accepted INTEGER NOT NULL CHECK(accepted IN (0,1)), decided INTEGER NOT NULL,
 PRIMARY KEY(owner,fingerprint));
CREATE TABLE IF NOT EXISTS payment_favorites(
 id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES profiles,
 target TEXT NOT NULL, UNIQUE(owner,target));
CREATE TABLE IF NOT EXISTS payment_templates(
 id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL REFERENCES profiles,
 label TEXT NOT NULL, label_key TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('transfer','service')), target TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 100000000), note TEXT NOT NULL,
 UNIQUE(owner,label_key), UNIQUE(owner,kind,target,amount,note));
"""
