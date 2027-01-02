CREATE TABLE explorers(
 uid INTEGER PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
 hair INTEGER NOT NULL DEFAULT 0, gear INTEGER NOT NULL DEFAULT 0,
 color INTEGER NOT NULL DEFAULT 0, face INTEGER NOT NULL DEFAULT 0,
 roam INTEGER NOT NULL DEFAULT 0, publish INTEGER NOT NULL DEFAULT 0,
 bridge INTEGER NOT NULL DEFAULT 0, last_day INTEGER NOT NULL DEFAULT -1,
 commits INTEGER, synced INTEGER DEFAULT 0, goal TEXT DEFAULT '');
--> statement-breakpoint
CREATE TABLE outings(
 src INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 dst INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 day INTEGER, pick INTEGER NOT NULL, lesson TEXT NOT NULL, stamp TEXT NOT NULL,
 PRIMARY KEY(src,dst,day),CHECK(src<>dst));
--> statement-breakpoint
CREATE TABLE keepsakes(
 uid INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 peer INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 since INTEGER NOT NULL, last_ping INTEGER DEFAULT -1,
 PRIMARY KEY(uid,peer));
--> statement-breakpoint
CREATE TABLE festival(
 uid INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 week INTEGER, track INTEGER, entry TEXT, PRIMARY KEY(uid,week,track));
--> statement-breakpoint
CREATE TABLE cheers(
 uid INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 week INTEGER, track INTEGER, winner INTEGER, PRIMARY KEY(uid,week,track),
 FOREIGN KEY(winner,week,track) REFERENCES festival(uid,week,track) ON DELETE CASCADE,
 CHECK(uid<>winner));
--> statement-breakpoint
CREATE INDEX explorer_due ON explorers(last_day);
--> statement-breakpoint
CREATE INDEX festival_week ON festival(week,track);
