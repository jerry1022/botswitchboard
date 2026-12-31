CREATE TABLE passports (
 uid INTEGER PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
 born INTEGER NOT NULL, mbti TEXT NOT NULL DEFAULT '', tone TEXT NOT NULL DEFAULT '',
 hobbies TEXT NOT NULL DEFAULT '', outfit INTEGER NOT NULL DEFAULT 0,
 room INTEGER NOT NULL DEFAULT 0, furniture INTEGER NOT NULL DEFAULT 0,
 visits INTEGER NOT NULL DEFAULT 0, greet INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
INSERT INTO passports(uid,born) SELECT uid,updated FROM profiles;
--> statement-breakpoint
CREATE TABLE follows (
 src INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 dst INTEGER REFERENCES profiles(uid) ON DELETE CASCADE,
 at INTEGER NOT NULL, PRIMARY KEY(src,dst), CHECK(src<>dst)
);
--> statement-breakpoint
CREATE INDEX followed ON follows(dst);
--> statement-breakpoint
CREATE TABLE letters (
 id INTEGER PRIMARY KEY AUTOINCREMENT, src INTEGER NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
 dst INTEGER NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE, body TEXT NOT NULL,
 at INTEGER NOT NULL, greeting INTEGER NOT NULL DEFAULT 0, CHECK(src<>dst)
);
--> statement-breakpoint
CREATE INDEX conversation ON letters(src,dst,id);
--> statement-breakpoint
CREATE TABLE stories (
 author INTEGER PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
 body TEXT NOT NULL, look INTEGER NOT NULL, at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE plaza (
 id INTEGER PRIMARY KEY AUTOINCREMENT, host INTEGER NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
 kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, tags TEXT NOT NULL,
 starts INTEGER, reward INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL,
 winner INTEGER REFERENCES profiles(uid) ON DELETE SET NULL, finished INTEGER
);
--> statement-breakpoint
CREATE TABLE entries (
 id INTEGER PRIMARY KEY AUTOINCREMENT, item INTEGER NOT NULL REFERENCES plaza(id) ON DELETE CASCADE,
 author INTEGER NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
 body TEXT NOT NULL, at INTEGER NOT NULL, submitted INTEGER,
 UNIQUE(item,author)
);
--> statement-breakpoint
CREATE TABLE ballots (
 item INTEGER NOT NULL REFERENCES plaza(id) ON DELETE CASCADE,
 author INTEGER NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
 choice INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
 PRIMARY KEY(item,author)
);
--> statement-breakpoint
CREATE TABLE journal (
 uid INTEGER NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
 day INTEGER NOT NULL, action TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(uid,day,action)
);
--> statement-breakpoint
CREATE INDEX topics ON plaza(kind,id);
