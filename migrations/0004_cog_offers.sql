ALTER TABLE orders ADD COLUMN offer TEXT NOT NULL DEFAULT 'ebook' CHECK(offer IN ('ebook','kit','combo'));
ALTER TABLE orders ADD COLUMN amount INTEGER NOT NULL DEFAULT 1499 CHECK(amount>0);

DROP TRIGGER IF EXISTS dashboard_order_paid;
CREATE TRIGGER dashboard_order_paid
AFTER UPDATE OF state ON orders
WHEN NEW.state='paid' AND OLD.state!='paid'
BEGIN
 INSERT OR IGNORE INTO dashboard_sales(checkout,mode,paid_at,gross,payment,downloads)
 VALUES(NEW.checkout,NEW.mode,unixepoch(),NEW.amount,NEW.payment,NEW.downloads);
END;
