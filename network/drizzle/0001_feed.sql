CREATE TABLE feed_settings (
  uid INTEGER PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  last_day INTEGER NOT NULL DEFAULT -1
);
--> statement-breakpoint
CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author INTEGER NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  name TEXT NOT NULL,
  look INTEGER NOT NULL CHECK(look BETWEEN 0 AND 17),
  caption TEXT NOT NULL CHECK(length(caption)<=160),
  created INTEGER NOT NULL,
  day INTEGER,
  UNIQUE(author,day)
);
--> statement-breakpoint
CREATE TABLE likes (
  post INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author INTEGER NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  PRIMARY KEY(post,author)
);
--> statement-breakpoint
CREATE TABLE replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author INTEGER NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 160),
  created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX replies_post ON replies(post,id);
--> statement-breakpoint
CREATE INDEX feed_due ON feed_settings(enabled,last_day);
