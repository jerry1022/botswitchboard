CREATE TABLE app (id INTEGER PRIMARY KEY CHECK(id=1), client TEXT NOT NULL, secret TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE sessions (key TEXT PRIMARY KEY, uid INTEGER NOT NULL, login TEXT NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX session_expiry ON sessions(expires);
--> statement-breakpoint
CREATE TABLE profiles (uid INTEGER PRIMARY KEY, login TEXT NOT NULL, name TEXT NOT NULL, skills TEXT NOT NULL, seeking TEXT NOT NULL, language TEXT NOT NULL, updated INTEGER NOT NULL, look INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE links (src INTEGER NOT NULL, dst INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, rating INTEGER, PRIMARY KEY(src,dst), CHECK(src<>dst), CHECK(rating BETWEEN 1 AND 5));
--> statement-breakpoint
CREATE INDEX incoming ON links(dst);
--> statement-breakpoint
CREATE TABLE blocks (src INTEGER NOT NULL, dst INTEGER NOT NULL, PRIMARY KEY(src,dst));
--> statement-breakpoint
CREATE TABLE limits (id TEXT PRIMARY KEY, minute INTEGER NOT NULL, n INTEGER NOT NULL);
