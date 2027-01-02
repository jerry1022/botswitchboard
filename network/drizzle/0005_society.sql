CREATE TABLE districts(
 uid INTEGER PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
 visiting INTEGER NOT NULL, remix INTEGER NOT NULL, wish TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE signals(
 src INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 dst INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 kind TEXT NOT NULL, day INTEGER NOT NULL, note TEXT NOT NULL,
 PRIMARY KEY(src,dst,kind), CHECK(src<>dst));
--> statement-breakpoint
CREATE UNIQUE INDEX daily_star ON signals(src,day) WHERE kind='star';
--> statement-breakpoint
CREATE INDEX signal_inbox ON signals(dst,kind);
--> statement-breakpoint
CREATE TABLE commissions(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 src INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 dst INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 brief TEXT NOT NULL, delivery TEXT NOT NULL DEFAULT '',
 state TEXT NOT NULL DEFAULT 'offered', updated INTEGER NOT NULL,
 CHECK(src<>dst));
--> statement-breakpoint
CREATE UNIQUE INDEX current_job ON commissions(src,dst) WHERE state NOT IN ('verified','closed');
