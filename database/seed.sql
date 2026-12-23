-- Dados de desenvolvimento. Senha de todos os usuários: Wms@dev2026
BEGIN;

INSERT INTO users (name, email, password_hash, role)
SELECT u.name, u.email,
  'scrypt$d21zLWRldi1zZWVkLXNhbHQ=$PKmMe+gEeDjhW5jCL8foRU+P4C4TafU13ZsHPizLBOuxDF883PSYoiP/N/fCcqtXtnt2FNVofNU3rEZbRCnXUA==',
  u.role::user_role
FROM (VALUES ('Admin','admin@wms.local','ADMIN'), ('Gerente','gerente@wms.local','GERENTE'),
             ('Conferente','conferente@wms.local','CONFERENTE'),
             ('Operador','operador@wms.local','OPERADOR')) u(name, email, role);

INSERT INTO warehouses (code, name) VALUES ('CD1', 'Loja Matriz');

INSERT INTO zones (warehouse_id, code, type)
SELECT w.id, z.code, z.type::zone_type FROM warehouses w
CROSS JOIN (VALUES ('SEC','SECO'), ('RES','RESFRIADO'), ('CON','CONGELADO'),
                   ('HOR','HORTIFRUTI'), ('QUI','QUIMICOS')) z(code, type)
WHERE w.code = 'CD1';

INSERT INTO aisles (zone_id, code) SELECT id, '01' FROM zones;
INSERT INTO buildings (aisle_id, code) SELECT id, '01' FROM aisles;

INSERT INTO locations (building_id, level_number, level_type, role, code)
SELECT b.id, n.lvl, n.lt::level_type, n.role::location_role, 'CD1-' || z.code || n.suffix
FROM buildings b
JOIN aisles a ON a.id = b.aisle_id
JOIN zones z ON z.id = a.zone_id
CROSS JOIN (VALUES (0,'PISO_PICKING','ARMAZENAGEM','-01-01-0'),
                   (1,'AEREO_PULMAO','ARMAZENAGEM','-01-01-1'),
                   (0,'PISO_PICKING','STAGING','-STG'),
                   (0,'PISO_PICKING','QUARENTENA','-QUA')) n(lvl, lt, role, suffix);

INSERT INTO products (sku, name, category, base_uom, storage_zone, is_chemical, controls_expiry, min_shelf_life_days)
VALUES ('ARZ-5KG','Arroz 5kg','Mercearia','UN','SECO',false,true,60),
       ('IOG-170','Iogurte 170g','Laticínios','UN','RESFRIADO',false,true,15),
       ('FRG-1KG','Frango congelado 1kg','Congelados','UN','CONGELADO',false,true,30),
       ('BAN-KG','Banana','Hortifruti','G','HORTIFRUTI',false,true,3),
       ('DET-500','Detergente 500ml','Limpeza','UN','QUIMICOS',true,false,0);

INSERT INTO product_uoms (product_id, uom, factor_to_base)
SELECT id, base_uom::text::uom_code, 1 FROM products;

INSERT INTO product_uoms (product_id, uom, factor_to_base)
SELECT p.id, 'CAIXA_MASTER', f.factor FROM products p
JOIN (VALUES ('ARZ-5KG',6), ('IOG-170',24), ('FRG-1KG',12), ('BAN-KG',20000), ('DET-500',24)) f(sku, factor)
  USING (sku);

INSERT INTO product_picking_slots (product_id, location_id, min_qty_base, max_qty_base)
SELECT p.id, v.location_id, u.factor_to_base, u.factor_to_base * 10
FROM products p
JOIN product_uoms u ON u.product_id = p.id AND u.uom = 'CAIXA_MASTER'
JOIN v_location v ON v.zone_type = p.storage_zone
 AND v.level_type = 'PISO_PICKING' AND v.role = 'ARMAZENAGEM';

COMMIT;