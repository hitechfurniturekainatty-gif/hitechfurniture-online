-- Output Books sync (sync_ob_catalog) used to overwrite main_categories.display_order with OB's sort (0)
-- on every run, which undid the website's section order. Now: OB sort is used only when a category is
-- first created (0 -> 500, after main furniture, before decor); later syncs keep the website's order.
do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('public.sync_ob_catalog'::regproc); o := d;
  d := replace(d, $a$values (r->>'name', v_slug, coalesce((r->>'sort')::int,0), (r->>'id')::int)$a$, $b$values (r->>'name', v_slug, coalesce(nullif((r->>'sort')::int,0),500), (r->>'id')::int)$b$);
  d := replace(d, $a$slug=excluded.slug, display_order=excluded.display_order, deleted_at=null$a$, $b$slug=excluded.slug, deleted_at=null$b$);
  d := replace(d, $a$ or main_categories.display_order is distinct from excluded.display_order;$a$, $b$;$b$);
  if d = o or position('excluded.display_order' in d) > 0 or position('500), (r->>' in d) = 0 then
    raise exception 'sync_ob_catalog patch did not apply cleanly';
  end if;
  execute d;
end $mig$;
-- Re-apply the importance order: see 20261215160000_main_categories_importance_order.sql (same values).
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
