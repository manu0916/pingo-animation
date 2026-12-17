DROP TRIGGER IF EXISTS dashboard_order_channel_cleanup;

CREATE TABLE dashboard_channel_visitors_new (
 channel TEXT NOT NULL CHECK(channel IN ('historias','explica','roca','studio','youtube','cog')),
 visitor TEXT NOT NULL,
 last_seen INTEGER NOT NULL,
 PRIMARY KEY(channel,visitor)
);
INSERT INTO dashboard_channel_visitors_new(channel,visitor,last_seen)
SELECT channel,visitor,last_seen FROM dashboard_channel_visitors;
DROP TABLE dashboard_channel_visitors;
ALTER TABLE dashboard_channel_visitors_new RENAME TO dashboard_channel_visitors;
CREATE INDEX dashboard_channel_visitors_by_date ON dashboard_channel_visitors(channel,last_seen);

CREATE TABLE dashboard_order_channels_new (
 checkout TEXT PRIMARY KEY,
 channel TEXT NOT NULL CHECK(channel IN ('historias','explica','roca','studio','youtube','cog'))
);
INSERT INTO dashboard_order_channels_new(checkout,channel)
SELECT checkout,channel FROM dashboard_order_channels;
DROP TABLE dashboard_order_channels;
ALTER TABLE dashboard_order_channels_new RENAME TO dashboard_order_channels;
CREATE INDEX dashboard_order_channels_by_channel ON dashboard_order_channels(channel,checkout);

CREATE TRIGGER dashboard_order_channel_cleanup
AFTER DELETE ON orders
WHEN NOT EXISTS(SELECT 1 FROM dashboard_sales WHERE checkout=OLD.checkout)
BEGIN
 DELETE FROM dashboard_order_channels WHERE checkout=OLD.checkout;
END;
