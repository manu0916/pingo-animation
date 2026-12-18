CREATE TABLE IF NOT EXISTS dashboard_sales (
 checkout TEXT PRIMARY KEY,
 mode TEXT NOT NULL,
 paid_at INTEGER NOT NULL,
 gross INTEGER NOT NULL CHECK(gross>0),
 payment TEXT,
 net INTEGER CHECK(net>=0),
 refund INTEGER NOT NULL DEFAULT 0,
 withheld INTEGER NOT NULL DEFAULT 0,
 downloads INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS dashboard_sales_by_date ON dashboard_sales(mode,paid_at);
CREATE INDEX IF NOT EXISTS dashboard_sales_by_payment ON dashboard_sales(mode,payment);
CREATE TABLE IF NOT EXISTS dashboard_visitors (
 visitor TEXT PRIMARY KEY,
 last_seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS dashboard_visitors_by_date ON dashboard_visitors(last_seen);
CREATE TABLE IF NOT EXISTS dashboard_channel_visitors (
 channel TEXT NOT NULL CHECK(channel IN ('historias','explica','roca','studio','youtube','cog')),
 visitor TEXT NOT NULL,
 last_seen INTEGER NOT NULL,
 PRIMARY KEY(channel,visitor)
);
CREATE INDEX IF NOT EXISTS dashboard_channel_visitors_by_date ON dashboard_channel_visitors(channel,last_seen);
CREATE TABLE IF NOT EXISTS dashboard_order_channels (
 checkout TEXT PRIMARY KEY,
 channel TEXT NOT NULL CHECK(channel IN ('historias','explica','roca','studio','youtube','cog'))
);
CREATE INDEX IF NOT EXISTS dashboard_order_channels_by_channel ON dashboard_order_channels(channel,checkout);
CREATE TRIGGER IF NOT EXISTS dashboard_order_channel_cleanup
AFTER DELETE ON orders
WHEN NOT EXISTS(SELECT 1 FROM dashboard_sales WHERE checkout=OLD.checkout)
BEGIN
 DELETE FROM dashboard_order_channels WHERE checkout=OLD.checkout;
END;
CREATE TRIGGER IF NOT EXISTS dashboard_order_paid
AFTER UPDATE OF state ON orders
WHEN NEW.state='paid' AND OLD.state!='paid'
BEGIN
 INSERT OR IGNORE INTO dashboard_sales(checkout,mode,paid_at,gross,payment,downloads)
 VALUES(NEW.checkout,NEW.mode,unixepoch(),NEW.amount,NEW.payment,NEW.downloads);
END;
CREATE TRIGGER IF NOT EXISTS dashboard_order_download
AFTER UPDATE OF downloads ON orders
WHEN NEW.downloads>OLD.downloads
BEGIN
 UPDATE dashboard_sales SET downloads=NEW.downloads,payment=COALESCE(NEW.payment,payment) WHERE checkout=NEW.checkout;
END;
INSERT OR IGNORE INTO dashboard_sales(checkout,mode,paid_at,gross,payment,withheld,downloads)
SELECT checkout,mode,created,amount,payment,state='revoked',downloads FROM orders
WHERE state='paid' OR (state='revoked' AND (payment IS NOT NULL OR downloads>0));
