ALTER TABLE orders RENAME COLUMN offer TO original_offer;
ALTER TABLE orders ADD COLUMN offer TEXT NOT NULL DEFAULT 'ebook' CHECK(offer IN ('ebook','kit','combo','virais','dupla','colecao','trio'));
UPDATE orders SET offer=original_offer WHERE original_offer!='ebook';
