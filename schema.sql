CREATE TABLE IF NOT EXISTS orders(
 checkout TEXT PRIMARY KEY,
 session_hash TEXT NOT NULL,
 mode TEXT NOT NULL,
 created INTEGER NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','paid','closed','revoked')),
 payment TEXT UNIQUE,
 offer TEXT NOT NULL DEFAULT 'ebook' CHECK(offer IN ('ebook','kit','combo','virais','dupla','colecao','trio')),
 amount INTEGER NOT NULL DEFAULT 1499 CHECK(amount>0),
 downloads INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS order_session ON orders(session_hash,mode,created);
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, received INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS quotas(key TEXT PRIMARY KEY, n INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS expire ON quotas(expires);
