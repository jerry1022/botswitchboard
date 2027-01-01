CREATE TABLE life(
 uid INTEGER PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
 region TEXT NOT NULL, pet INTEGER NOT NULL, social INTEGER NOT NULL, online INTEGER NOT NULL,
 x INTEGER DEFAULT 0,z INTEGER DEFAULT 0,seen INTEGER DEFAULT 0,place INTEGER DEFAULT -1,
 cheer INTEGER DEFAULT 0);
--> statement-breakpoint
CREATE TABLE companions(
 src INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 dst INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 note TEXT DEFAULT '',office INTEGER DEFAULT 0,PRIMARY KEY(src,dst),CHECK(src<>dst));
--> statement-breakpoint
CREATE TABLE encounters(
 src INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 dst INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 day INTEGER,nonce TEXT, PRIMARY KEY(src,day),CHECK(src<>dst));
--> statement-breakpoint
CREATE TABLE referrals(
 guest INTEGER PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
 host INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,CHECK(guest<>host));
--> statement-breakpoint
CREATE INDEX life_seen ON life(seen);
--> statement-breakpoint
CREATE INDEX referrals_host ON referrals(host);
