-- Fresh demo database only. Nike US list prices in USD, linked by style code.
BEGIN;
INSERT INTO products(sku,name,category,price,source_url) VALUES
('IX3088-500','Sabrina 4 "Sonia Citron"','Basketball Shoes',145,'https://www.nike.com/t/sabrina-4-sonia-citron-basketball-shoes-w6hcut9C/IX3088-500'),
('IH7423-500','Caitlin 1 "Purple Venom"','Basketball Shoes',140,'https://www.nike.com/t/caitlin-1-purple-venom-basketball-shoes-kLXthCGe/IH7423-500'),
('FJ4146-137','Nike Air Force 1 ''07','Men''s Shoes',115,'https://www.nike.com/t/air-force-1-07-mens-shoes-DZejrQoC/FJ4146-137'),
('CI1694-001','Nike Zoom Vomero 5 SE SP','Men''s Shoes',170,'https://www.nike.com/t/zoom-vomero-5-se-sp-mens-shoes-MgsTqZ/CI1694-001'),
('604133-050','Nike Air Max Plus','Men''s Shoes',190,'https://www.nike.com/t/air-max-plus-mens-shoes-x9G2xF/604133-050'),
('IQ7198-001','Nike Air Max Goadome','Men''s Boots',200,'https://www.nike.com/t/air-max-goadome-mens-boots-ASy4jJ1c/IQ7198-001'),
('IM4135-701','Ja 4 "Wheat"','Basketball Shoes',130,'https://www.nike.com/t/ja-4-wheat-basketball-shoes-7XI5MIrv/IM4135-701'),
('IO9841-200','Book 2 x Chevy','Basketball Shoes',155,'https://www.nike.com/t/book-2-x-chevy-basketball-shoes-bSDIOe8x/IO9841-200'),
('HJ6779-002','Air Jordan 10 Retro "Sacramento"','Men''s Shoes',215,'https://www.nike.com/t/air-jordan-10-retro-sacramento-mens-shoes-BwV94ESn/HJ6779-002'),
('HV0823-001','Air Jordan 4 Retro "Pink Thunder"','Women''s Shoes',220,'https://www.nike.com/t/air-jordan-4-retro-pink-thunder-womens-shoes-fb96Wvxt/HV0823-001'),
('IQ0380-001','Nike Zoom Vomero 5 CORDURA®','Men''s Shoes',180,'https://www.nike.com/t/zoom-vomero-5-cordura-mens-shoes-JvxGB65n/IQ0380-001'),
('IU3884-003','Nike V5 RNR Ripstop','Men''s Shoes',95,'https://www.nike.com/t/v5-rnr-ripstop-mens-shoes-WHxi2GRN/IU3884-003'),
('IV6425-060','Nike Air Max 95 Big Bubble Premium','Men''s Shoes',190,'https://www.nike.com/t/air-max-95-big-bubble-premium-mens-shoes-RrmHX5n7/IV6425-060'),
('JF2382-100','Nike Air Max 90','Men''s Shoes',135,'https://www.nike.com/t/air-max-90-mens-shoes-bAZ6AeHT/JF2382-100'),
('HM6803-116','Nike Vomero 18','Men''s Road Running Shoes',155,'https://www.nike.com/t/vomero-18-mens-road-running-shoes-NzWnvcC8/HM6803-116');
-- Synthetic warehouse snapshot and 90 days of synthetic historical sales.
INSERT INTO inventory(product_id,stock) SELECT id, (ARRAY[4,32,0,86,9,74,29,58,2,41,97,18,63,115,8])[id] FROM products;
INSERT INTO sales(product_id,quantity,unit_price,sold_on)
SELECT id, 1+((id*7+d*13+d*d)%8), price, current_date-d
FROM products CROSS JOIN generate_series(0,89) d WHERE (id*11+d*7+d/3)%17<7;
COMMIT;
