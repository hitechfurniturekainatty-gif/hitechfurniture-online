-- Public catalog section order by importance (Harshid, 15 Dec 2026):
-- Sofa first, then Bedroom, Dining, living, sitout, office, storage; decor / pooja / hangers last.
-- Nothing hidden or removed; only display_order changes. Backup kept in backup_main_categories_order_20261215.
create table if not exists backup_main_categories_order_20261215 as select id, name, display_order from main_categories;
with o(slug, ord) as (values
('sofa',10),('sofa-setting',11),('3-3-sofa',12),('2-2-sofa',13),('recliner',14),('divan',15),
('bedroom-set',20),('cot',21),('mattress',22),('alamara',23),('wardrobe',24),('dressing-stand',25),('dressing-table',26),('side-box',27),('chest-drawer',28),('cradle',29),
('dining-table',40),('dining-chair',41),('dining-bench',42),('crockery-table',43),
('coffee-table',60),('teapoy',61),('center-table',62),('tv-stand',63),('console-table',64),('chair',65),('rocking-chair',66),('coffee-chair',67),('ottoman',68),('bean-bag',69),
('sitout-chair',80),('sitout-bench',81),('swing',82),('outdoor-set',83),('pool-bed',84),
('office-chair',100),('office-table',101),('study-table',102),('desk',103),('conference-table',104),('book-shelf',105),('kids-chair',106),('cafeteria',107),('counter-chair',108),('podium',109),
('shoe-rack',130),('cabinet',131),('shelf',132),('table',133),('stool',134),('bench',135),('iron-table',136),('cloth-stand',137),('corner-stand',138),
('mirror',900),('clock',901),('flower-stand',902),('plot-stand',903),('decor-items',904),('pooja-stand',905),('coat-hanger',906),('holder',907),('laundry-basket',908),('basket',909),('dustbin',910),('carpet',911),
('model-set',950),('75x36x6-2',960),('75x48x6',961),('cabnet',962),('counter-chair-old423e',963))
update main_categories m set display_order=o.ord from o where m.slug=o.slug and m.deleted_at is null;
update main_categories set display_order=500 where deleted_at is null and display_order=0;
alter table main_categories alter column display_order set default 500;
