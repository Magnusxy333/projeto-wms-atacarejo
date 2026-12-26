-- database/seed-mercado.sql
-- Massa realista de supermercado de bairro (~3.000 novos SKUs).
-- Executar DEPOIS de schema.sql e seed.sql (funciona com ou sem seed-e2e.sql).
-- Executar como wms_owner:
--   psql -v ON_ERROR_STOP=1 -U wms_owner -d wms -f /tmp/seed-mercado.sql

BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.ean13(p_prefix12 text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_sum int := 0;
  v_i   int;
  v_chk int;
BEGIN
  FOR v_i IN 1..12 LOOP
    v_sum := v_sum + substr(p_prefix12, v_i, 1)::int * CASE WHEN v_i % 2 = 0 THEN 3 ELSE 1 END;
  END LOOP;
  v_chk := (10 - (v_sum % 10)) % 10;
  RETURN p_prefix12 || v_chk::text;
END $$;

DO $$
DECLARE
  v_wh_id       bigint;
  v_ger_id      bigint;
  v_conf_id     bigint;
  v_op_id       bigint;

  v_floor_sec   bigint[];
  v_aerial_sec  bigint[];
  v_floor_qui   bigint[];
  v_aerial_qui  bigint[];
  v_floor_res   bigint[];
  v_aerial_res  bigint[];
  v_floor_con   bigint[];
  v_aerial_con  bigint[];
  v_floor_hor   bigint[];
  v_aerial_hor  bigint[];

  v_stg_sec     bigint;
  v_stg_qui     bigint;
  v_stg_res     bigint;
  v_stg_con     bigint;
  v_stg_hor     bigint;

  v_qua_sec     bigint;
  v_qua_res     bigint;
  v_qua_con     bigint;

  v_sup_ids     bigint[];
  v_sup_cnpjs   text[];
  v_sup_names   text[] := ARRAY[
    'Distribuidora Aliança Alimentos', 'Atacadão Bandeirante', 'Indústria Grão Dourado',
    'Frigorífico Sul Brasil', 'Laticínios Serra Verde', 'Bebidas Planalto',
    'Química Limpa Brasil', 'Horto Vale Fresco', 'Moinho Paulista',
    'Conservas Atlântico', 'Doces & Cia', 'Cereais Centro-Oeste',
    'Pescados Litoral', 'Frios Imperial', 'Padaria Industrial Real',
    'Importadora Mediterrâneo', 'Pet Nutrição Brasil', 'Embalagens & Limpeza Pro',
    'Cafés da Montanha', 'Sucos Naturais Campo', 'Polpas Tropicais',
    'Sorvetes Geada', 'Massas Bella Itália', 'Temperos do Chef',
    'Distribuidora Estrela', 'Granja Ouro Branco', 'Cooperativa Agro Sul',
    'Indústria Paulista de Óleos', 'Snacks Crocantes', 'Cervejaria Ribeira',
    'Águas Cristalinas', 'Biscoitos Tradição', 'Lavanderia Brilho',
    'Distribuidora ABC', 'Logística Mantiqueira', 'Laticínios Leite Bom',
    'Aves & Cortes Nobre', 'Verduras da Serra', 'Higiene Casa Nova',
    'Comercial Paulista Secos'
  ];

  v_brands_sec  text[] := ARRAY['Bom Sabor','Vale Verde','Real Grão','Serra Alta','Nova Era',
                                'Estrela Sul','Ouro Fino','Sabor do Campo','Mesa Boa','Tradição'];
  v_brands_qui  text[] := ARRAY['Casa Limpa','Brilho Total','Higieniza','Pureza','Ação Forte','Limpex'];
  v_brands_res  text[] := ARRAY['Puro Leite','Fazenda Fria','Sabor Real','Serra Fria','Campo Bom','Estância'];
  v_brands_con  text[] := ARRAY['FrigoSul','Gelo Bom','Polar Food','Norte Frio','Ártico','Brasa Fria'];
  v_brands_hor  text[] := ARRAY['Fazenda Sul','Verde Campo','Sítio Boa Terra','Colheita Real','Vale Fresco'];

  v_t           record;
  v_brands      text[];
  v_brand       text;
  v_variant     text;
  v_floor_arr   bigint[];
  v_aerial_arr  bigint[];
  v_stg_loc     bigint;
  v_qua_loc     bigint;

  v_zone_code   text;
  v_zone_seq    int;
  v_seq_sec     int := 0;
  v_seq_qui     int := 0;
  v_seq_res     int := 0;
  v_seq_con     int := 0;
  v_seq_hor     int := 0;

  v_idx         int := 0;
  v_exp_seq     int := 0;
  v_blk_seq     int := 0;
  v_done_tasks  int := 0;
  v_i           int;
  v_j           int;
  v_k           int;

  v_sku         text;
  v_prod_id     bigint;
  v_floor_loc   bigint;
  v_aerial_loc  bigint;
  v_sup_id      bigint;
  v_sup_cnpj    text;

  v_lot_a_id    bigint;
  v_lot_b_id    bigint;
  v_lot_x_id    bigint;
  v_exp_a       date;
  v_exp_b       date;
  v_exp_x       date;
  v_mfg_a       date;
  v_mfg_b       date;
  v_mfg_x       date;
  v_today       date := wms_today();

  v_mov_id      uuid;
  v_rcv_qty     bigint;
  v_rep_qty     bigint;
  v_loss_qty    bigint;
  v_ts_rcv      timestamptz;
  v_ts_rep      timestamptz;
  v_ts_sale     timestamptz;

  v_inv_id      bigint;
  v_inv_num     int := 0;
  v_rcpt_id     bigint;
  v_inv_ts      timestamptz;
  v_pick_rec    record;
  v_orig_qty    bigint;
  v_qty_base    bigint;
  v_div_type    divergence_type;
  v_div_status  divergence_status;
  v_div_note    text;
  v_lot_code_i  text;
  v_exp_i       date;
BEGIN
  IF EXISTS (SELECT 1 FROM products WHERE sku LIKE 'MKT-%') THEN
    RAISE EXCEPTION 'seed-mercado.sql ja foi aplicado neste banco (existem SKUs MKT-*).';
  END IF;

  SELECT id INTO STRICT v_wh_id   FROM warehouses WHERE code = 'CD1';
  SELECT id INTO STRICT v_ger_id  FROM users WHERE email = 'gerente@wms.local';
  SELECT id INTO STRICT v_conf_id FROM users WHERE email = 'conferente@wms.local';
  SELECT id INTO STRICT v_op_id   FROM users WHERE email = 'operador@wms.local';

  -- =========================================================
  -- 1. EXPANSAO DA MALHA FISICA (5 corredores x 10 predios x 3 niveis por zona)
  -- =========================================================
  INSERT INTO aisles (zone_id, code)
  SELECT z.id, lpad(a.n::text, 2, '0')
    FROM zones z
   CROSS JOIN generate_series(1, 5) AS a(n)
   WHERE z.warehouse_id = v_wh_id
  ON CONFLICT (zone_id, code) DO NOTHING;

  INSERT INTO buildings (aisle_id, code)
  SELECT a.id, lpad(b.n::text, 2, '0')
    FROM aisles a
    JOIN zones z ON z.id = a.zone_id
   CROSS JOIN generate_series(1, 10) AS b(n)
   WHERE z.warehouse_id = v_wh_id
  ON CONFLICT (aisle_id, code) DO NOTHING;

  INSERT INTO locations (building_id, level_number, level_type, role, code)
  SELECT b.id, lvl.n,
         CASE WHEN lvl.n = 0 THEN 'PISO_PICKING'::level_type ELSE 'AEREO_PULMAO'::level_type END,
         'ARMAZENAGEM'::location_role,
         'CD1-' || z.code || '-' || a.code || '-' || b.code || '-' || lvl.n::text
    FROM buildings b
    JOIN aisles a ON a.id = b.aisle_id
    JOIN zones z  ON z.id = a.zone_id
   CROSS JOIN generate_series(0, 2) AS lvl(n)
   WHERE z.warehouse_id = v_wh_id
  ON CONFLICT (code) DO NOTHING;

  -- Cache de enderecos por zona
  v_floor_sec  := ARRAY(SELECT location_id FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='SECO'       AND level_type='PISO_PICKING' AND role='ARMAZENAGEM' ORDER BY code);
  v_aerial_sec := ARRAY(SELECT location_id FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='SECO'       AND level_type='AEREO_PULMAO' AND role='ARMAZENAGEM' ORDER BY code);
  v_floor_qui  := ARRAY(SELECT location_id FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='QUIMICOS'   AND level_type='PISO_PICKING' AND role='ARMAZENAGEM' ORDER BY code);
  v_aerial_qui := ARRAY(SELECT location_id FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='QUIMICOS'   AND level_type='AEREO_PULMAO' AND role='ARMAZENAGEM' ORDER BY code);
  v_floor_res  := ARRAY(SELECT location_id FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='RESFRIADO'  AND level_type='PISO_PICKING' AND role='ARMAZENAGEM' ORDER BY code);
  v_aerial_res := ARRAY(SELECT location_id FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='RESFRIADO'  AND level_type='AEREO_PULMAO' AND role='ARMAZENAGEM' ORDER BY code);
  v_floor_con  := ARRAY(SELECT location_id FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='CONGELADO'  AND level_type='PISO_PICKING' AND role='ARMAZENAGEM' ORDER BY code);
  v_aerial_con := ARRAY(SELECT location_id FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='CONGELADO'  AND level_type='AEREO_PULMAO' AND role='ARMAZENAGEM' ORDER BY code);
  v_floor_hor  := ARRAY(SELECT location_id FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='HORTIFRUTI' AND level_type='PISO_PICKING' AND role='ARMAZENAGEM' ORDER BY code);
  v_aerial_hor := ARRAY(SELECT location_id FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='HORTIFRUTI' AND level_type='AEREO_PULMAO' AND role='ARMAZENAGEM' ORDER BY code);

  SELECT location_id INTO STRICT v_stg_sec FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='SECO'       AND role='STAGING' LIMIT 1;
  SELECT location_id INTO STRICT v_stg_qui FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='QUIMICOS'   AND role='STAGING' LIMIT 1;
  SELECT location_id INTO STRICT v_stg_res FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='RESFRIADO'  AND role='STAGING' LIMIT 1;
  SELECT location_id INTO STRICT v_stg_con FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='CONGELADO'  AND role='STAGING' LIMIT 1;
  SELECT location_id INTO STRICT v_stg_hor FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='HORTIFRUTI' AND role='STAGING' LIMIT 1;

  SELECT location_id INTO STRICT v_qua_sec FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='SECO'      AND role='QUARENTENA' LIMIT 1;
  SELECT location_id INTO STRICT v_qua_res FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='RESFRIADO' AND role='QUARENTENA' LIMIT 1;
  SELECT location_id INTO STRICT v_qua_con FROM v_location WHERE warehouse_id=v_wh_id AND zone_type='CONGELADO' AND role='QUARENTENA' LIMIT 1;

  -- =========================================================
  -- 2. FORNECEDORES (40)
  -- =========================================================
  FOR v_i IN 1..array_length(v_sup_names, 1) LOOP
    v_sup_cnpj := '40' || lpad(v_i::text, 6, '0') || '0001' || lpad((10 + (v_i % 89))::text, 2, '0');
    INSERT INTO suppliers (cnpj, name)
    VALUES (v_sup_cnpj, v_sup_names[v_i])
    RETURNING id INTO v_sup_id;
    v_sup_ids   := array_append(v_sup_ids, v_sup_id);
    v_sup_cnpjs := array_append(v_sup_cnpjs, v_sup_cnpj);
  END LOOP;

  -- =========================================================
  -- 3. PRODUTOS (3.000), UOMs, SLOTS, LOTES E LEDGER
  -- =========================================================
  FOR v_t IN
    SELECT * FROM (VALUES
      -- SECO: 33 templates x 10 marcas x 5 variacoes = 1.650 SKUs
      ('SECO'::zone_type, 'Arroz Branco', 'Mercearia', 'UN'::base_uom, 6::bigint, 60, true, 365, ARRAY['Tipo 1 1kg','Tipo 1 2kg','Tipo 1 5kg','Parboilizado 1kg','Parboilizado 5kg']),
      ('SECO', 'Arroz Especial', 'Mercearia', 'UN', 12, 60, true, 365, ARRAY['Integral 1kg','Arbóreo 500g','Japonês 1kg','Sete Grãos 500g','Basmati 500g']),
      ('SECO', 'Feijão', 'Mercearia', 'UN', 10, 60, true, 365, ARRAY['Carioca 1kg','Preto 1kg','Fradinho 500g','Branco 500g','Bolinha 500g']),
      ('SECO', 'Macarrão', 'Massas', 'UN', 24, 60, true, 540, ARRAY['Espaguete 500g','Penne 500g','Parafuso 500g','Talharim 500g','Ave Maria 500g']),
      ('SECO', 'Óleo Vegetal', 'Mercearia', 'UN', 20, 60, true, 365, ARRAY['Soja 900ml','Canola 900ml','Girassol 900ml','Milho 900ml','Composto 900ml']),
      ('SECO', 'Azeite', 'Mercearia', 'UN', 12, 90, true, 540, ARRAY['Extra Virgem 250ml','Extra Virgem 500ml','Virgem 500ml','Clássico 500ml','Spray 200ml']),
      ('SECO', 'Açúcar', 'Mercearia', 'UN', 10, 60, true, 730, ARRAY['Refinado 1kg','Cristal 1kg','Cristal 5kg','Demerara 1kg','Mascavo 500g']),
      ('SECO', 'Farinha de Trigo', 'Mercearia', 'UN', 10, 60, true, 240, ARRAY['Tradicional 1kg','Com Fermento 1kg','Integral 1kg','Pastel 1kg','Semolina 500g']),
      ('SECO', 'Farinha Regional', 'Mercearia', 'UN', 12, 60, true, 300, ARRAY['Mandioca Torrada 500g','Mandioca Branca 1kg','Fubá Mimoso 500g','Flocão Milho 500g','Aveia Flocos 200g']),
      ('SECO', 'Sal', 'Condimentos', 'UN', 12, 90, true, 1095, ARRAY['Refinado 1kg','Grosso 1kg','Marinho 500g','Rosa Himalaia 250g','Light 500g']),
      ('SECO', 'Café', 'Matinais', 'UN', 12, 60, true, 365, ARRAY['Tradicional 500g','Extra Forte 500g','Solúvel Vidro 100g','Cápsulas 10un','Descafeinado 250g']),
      ('SECO', 'Leite UHT', 'Laticínios UHT', 'UN', 12, 30, true, 180, ARRAY['Integral 1L','Semidesnatado 1L','Desnatado 1L','Zero Lactose 1L','Achocolatado 200ml']),
      ('SECO', 'Leite em Pó', 'Matinais', 'UN', 12, 60, true, 365, ARRAY['Integral Lata 400g','Integral Sachê 800g','Desnatado Lata 300g','Instantâneo 400g','Composto Lácteo 400g']),
      ('SECO', 'Molho de Tomate', 'Conservas', 'UN', 24, 60, true, 540, ARRAY['Tradicional 340g','Manjericão 340g','Pizza 340g','Bolonhesa 340g','Passata Vidro 680g']),
      ('SECO', 'Extrato de Tomate', 'Conservas', 'UN', 24, 60, true, 540, ARRAY['Lata 130g','Lata 340g','Sachê 300g','Vidro 340g','Polpa 520g']),
      ('SECO', 'Enlatado Vegetal', 'Conservas', 'UN', 24, 90, true, 730, ARRAY['Milho Verde 170g','Ervilha 170g','Dueto 170g','Palmito 300g','Azeitona Verde 200g']),
      ('SECO', 'Peixe em Conserva', 'Conservas', 'UN', 24, 90, true, 1095, ARRAY['Atum Sólido Óleo 170g','Atum Ralado Água 170g','Sardinha Óleo 125g','Sardinha Molho 125g','Patê Atum 150g']),
      ('SECO', 'Tempero Seco', 'Condimentos', 'UN', 24, 60, true, 540, ARRAY['Páprica Doce 50g','Orégano 30g','Pimenta Reino 50g','Alho Frito 80g','Curry 40g']),
      ('SECO', 'Molho Pronto', 'Condimentos', 'UN', 12, 60, true, 365, ARRAY['Shoyu 150ml','Inglês 150ml','Pimenta 60ml','Barbecue 390g','Mostarda Amarela 200g']),
      ('SECO', 'Maionese e Ketchup', 'Condimentos', 'UN', 12, 45, true, 270, ARRAY['Maionese 500g','Maionese Squeeze 350g','Ketchup 400g','Ketchup Picante 400g','Molho Tártaro 200g']),
      ('SECO', 'Biscoito Doce', 'Biscoitos', 'UN', 24, 45, true, 300, ARRAY['Recheado Choco 130g','Recheado Morango 130g','Maizena 170g','Wafer Limão 115g','Cookie Gotas 100g']),
      ('SECO', 'Biscoito Salgado', 'Biscoitos', 'UN', 24, 45, true, 300, ARRAY['Água e Sal 170g','Cream Cracker 170g','Integral 150g','Polvilho 100g','Torrada 142g']),
      ('SECO', 'Cereal e Barra', 'Matinais', 'UN', 16, 45, true, 300, ARRAY['Granola 250g','Flocos Milho 240g','Cereal Cacau 210g','Barra Mel 3un','Aveia Laminada 500g']),
      ('SECO', 'Chocolates e Doces', 'Bomboniere', 'UN', 24, 45, true, 300, ARRAY['Ao Leite 90g','Meio Amargo 90g','Bombom Sortido 250g','Paçoca Pote 180g','Goiabada 300g']),
      ('SECO', 'Refrigerante', 'Bebidas', 'UN', 12, 45, true, 180, ARRAY['Cola 2L','Cola Zero 2L','Guaraná 2L','Laranja 2L','Limão Lata 350ml']),
      ('SECO', 'Água Mineral', 'Bebidas', 'UN', 12, 90, true, 365, ARRAY['Sem Gás 500ml','Com Gás 500ml','Sem Gás 1.5L','Com Gás 1.5L','Galão 5L']),
      ('SECO', 'Suco Pronto', 'Bebidas', 'UN', 12, 45, true, 240, ARRAY['Néctar Uva 1L','Néctar Laranja 1L','Integral Uva 1L','Caju 500ml','Pêssego 1L']),
      ('SECO', 'Cerveja e Energético', 'Bebidas', 'UN', 12, 45, true, 240, ARRAY['Pilsen 350ml','Puro Malte 473ml','Long Neck 330ml','Energético 250ml','Energético Zero 473ml']),
      ('SECO', 'Sobremesa Seca', 'Mercearia', 'UN', 24, 60, true, 540, ARRAY['Gelatina Morango 20g','Gelatina Limão 20g','Leite Condensado 395g','Creme de Leite 200g','Mistura Bolo 400g']),
      ('SECO', 'Chá e Achocolatado', 'Matinais', 'UN', 12, 60, true, 365, ARRAY['Chá Mate 250g','Chá Camomila 15g','Chá Verde 15g','Achocolatado 400g','Achocolatado 800g']),
      ('SECO', 'Snack Salgado', 'Snacks', 'UN', 20, 45, true, 210, ARRAY['Batata Chips 90g','Salgadinho Milho 120g','Amendoim Torrado 150g','Pipoca Micro 100g','Castanha Caju 80g']),
      ('SECO', 'Pão Industrializado', 'Padaria', 'UN', 10, 15, true, 45, ARRAY['Forma Tradicional 450g','Forma Integral 450g','Bisnaguinha 300g','Hambúrguer 4un','Hot Dog 4un']),
      ('SECO', 'Ração e Pet', 'Pet Shop', 'UN', 6, 60, true, 365, ARRAY['Ração Cão 1kg','Ração Cão 10kg','Ração Gato 1kg','Sachê Cão 85g','Areia Higiênica 4kg']),

      -- QUIMICOS: 15 templates x 6 marcas x 5 variacoes = 450 SKUs
      ('QUIMICOS', 'Detergente Líquido', 'Limpeza Cozinha', 'UN', 24, 0, false, 0, ARRAY['Neutro 500ml','Limão 500ml','Maçã 500ml','Coco 500ml','Econômico 2L']),
      ('QUIMICOS', 'Lava-Roupas Líquido', 'Lavanderia', 'UN', 6, 0, false, 0, ARRAY['Tradicional 1L','Tradicional 3L','Delicadas 1L','Branco Total 2L','Refil 900ml']),
      ('QUIMICOS', 'Sabão em Pó', 'Lavanderia', 'UN', 12, 0, false, 0, ARRAY['Caixa 800g','Caixa 1.6kg','Sachê 2.2kg','Enzimático 1kg','Perfumado 800g']),
      ('QUIMICOS', 'Amaciante', 'Lavanderia', 'UN', 6, 0, false, 0, ARRAY['Clássico 2L','Concentrado 500ml','Concentrado 1L','Camomila 2L','Hipoalergênico 1L']),
      ('QUIMICOS', 'Desinfetante', 'Limpeza Casa', 'UN', 12, 0, false, 0, ARRAY['Lavanda 500ml','Pinho 1L','Eucalipto 2L','Floral 1L','Citrus 500ml']),
      ('QUIMICOS', 'Água Sanitária', 'Limpeza Casa', 'UN', 12, 0, false, 0, ARRAY['Tradicional 1L','Tradicional 2L','Galão 5L','Em Gel 750ml','Perfumada 1L']),
      ('QUIMICOS', 'Limpador Multiuso', 'Limpeza Casa', 'UN', 12, 0, false, 0, ARRAY['Original 500ml','Lavanda 500ml','Álcool 500ml','Gatilho 500ml','Refil 1L']),
      ('QUIMICOS', 'Desengordurante', 'Limpeza Cozinha', 'UN', 12, 0, false, 0, ARRAY['Spray 500ml','Limão 500ml','Refil 500ml','Pesado 1L','Pasta 500g']),
      ('QUIMICOS', 'Limpa-Vidros', 'Limpeza Casa', 'UN', 12, 0, false, 0, ARRAY['Gatilho 500ml','Refil 500ml','Antiembaçante 500ml','Citrus 500ml','Econômico 1L']),
      ('QUIMICOS', 'Álcool Doméstico', 'Limpeza Casa', 'UN', 12, 0, false, 0, ARRAY['Gel 70% 500g','Líquido 46% 1L','Perfumado 1L','Gel Neutro 440g','Refil 1L']),
      ('QUIMICOS', 'Sabão em Barra', 'Lavanderia', 'UN', 10, 0, false, 0, ARRAY['Neutro 5un','Glicerinado 5un','Coco 5un','Azul 5un','Tira Manchas 1un']),
      ('QUIMICOS', 'Alvejante', 'Lavanderia', 'UN', 12, 0, false, 0, ARRAY['Sem Cloro 1L','Sem Cloro 2L','Em Pó 450g','Coloridas 1L','Refil 1L']),
      ('QUIMICOS', 'Inseticida', 'Controle Pragas', 'UN', 12, 0, false, 0, ARRAY['Aerossol Multi 360ml','Baratas 300ml','Mosquitos 300ml','Sem Cheiro 360ml','Isca 6un']),
      ('QUIMICOS', 'Odorizador Ambiente', 'Limpeza Casa', 'UN', 12, 0, false, 0, ARRAY['Spray Lavanda 360ml','Spray Brisa 360ml','Gel Sanitário 1un','Pedra 25g','Difusor 120ml']),
      ('QUIMICOS', 'Lustra-Móveis e Cera', 'Limpeza Casa', 'UN', 12, 0, false, 0, ARRAY['Lustra-Móveis 200ml','Cera Líquida 750ml','Limpador Piso 1L','Removedor 500ml','Silicone 300ml']),

      -- RESFRIADO: 15 templates x 6 marcas x 5 variacoes = 450 SKUs
      ('RESFRIADO', 'Iogurte', 'Laticínios', 'UN', 24, 15, true, 45, ARRAY['Morango 170g','Natural Integral 170g','Natural Desnatado 170g','Grego 100g','Coco 170g']),
      ('RESFRIADO', 'Bebida Láctea', 'Laticínios', 'UN', 12, 15, true, 50, ARRAY['Vitamina 900g','Morango 900g','Ameixa 900g','Chocolate 200ml','Cereal 170g']),
      ('RESFRIADO', 'Queijo Fatiado', 'Frios', 'UN', 12, 20, true, 60, ARRAY['Mussarela 150g','Prato 150g','Cheddar 150g','Provolone 150g','Minas Padrão 200g']),
      ('RESFRIADO', 'Queijo Fresco', 'Laticínios', 'UN', 12, 15, true, 40, ARRAY['Minas Frescal 500g','Ricota 400g','Cottage 200g','Requeijão 200g','Requeijão Light 200g']),
      ('RESFRIADO', 'Manteiga e Margarina', 'Laticínios', 'UN', 12, 30, true, 120, ARRAY['Manteiga Com Sal 200g','Manteiga Sem Sal 200g','Margarina 250g','Margarina 500g','Margarina 1kg']),
      ('RESFRIADO', 'Presunto e Apresuntado', 'Frios', 'UN', 12, 20, true, 60, ARRAY['Presunto Cozido 200g','Presunto Peru 150g','Apresuntado 200g','Peito Peru 150g','Lombo Canadense 150g']),
      ('RESFRIADO', 'Salame e Mortadela', 'Frios', 'UN', 12, 25, true, 90, ARRAY['Mortadela Defumada 200g','Mortadela Frango 200g','Salame Italiano 100g','Salaminho 100g','Pepperoni 100g']),
      ('RESFRIADO', 'Linguiça Frescal', 'Embutidos', 'UN', 10, 15, true, 45, ARRAY['Toscana 600g','Calabresa 400g','Frango 600g','Cuiabana 500g','Paio 300g']),
      ('RESFRIADO', 'Salsicha e Bacon', 'Embutidos', 'UN', 12, 20, true, 60, ARRAY['Salsicha 500g','Salsicha Frango 500g','Bacon Fatiado 250g','Bacon Cubos 200g','Bacon Manta 400g']),
      ('RESFRIADO', 'Massa Fresca', 'Massas Frescas', 'UN', 12, 15, true, 45, ARRAY['Pastel Rolo 500g','Lasanha 500g','Nhoque 500g','Capeletti 400g','Ravioli 400g']),
      ('RESFRIADO', 'Sobremesa Láctea', 'Laticínios', 'UN', 24, 15, true, 45, ARRAY['Pudim Leite 100g','Flan Baunilha 100g','Mousse Choco 100g','Creme Choco 100g','Leite Fermentado 6un']),
      ('RESFRIADO', 'Suco Refrigerado', 'Bebidas Geladas', 'UN', 12, 15, true, 40, ARRAY['Laranja 900ml','Uva Integral 900ml','Limão 900ml','Verde Detox 300ml','Água de Coco 900ml']),
      ('RESFRIADO', 'Iogurte Líquido', 'Laticínios', 'UN', 12, 15, true, 45, ARRAY['Morango 500g','Frutas Vermelhas 500g','Zero Lactose 500g','Proteico 250ml','Kefir Natural 500g']),
      ('RESFRIADO', 'Coalhada e Creme', 'Laticínios', 'UN', 12, 20, true, 60, ARRAY['Cream Cheese 150g','Cream Cheese Light 150g','Coalhada 200g','Nata 300g','Creme Fresco 200g']),
      ('RESFRIADO', 'Prato Resfriado', 'Refrigerados', 'UN', 10, 15, true, 40, ARRAY['Pizza Calabresa 460g','Pizza Mussarela 460g','Wrap Frango 200g','Sanduíche Natural 180g','Patê Ervas 150g']),

      -- CONGELADO: 9 templates x 6 marcas x 5 variacoes = 270 SKUs
      ('CONGELADO', 'Frango Congelado', 'Aves', 'UN', 12, 30, true, 180, ARRAY['Sassami 1kg','Filé Peito 1kg','Coxa e Sobrecoxa 1kg','Asa 1kg','Inteiro 2kg']),
      ('CONGELADO', 'Carne Bovina Cong.', 'Carnes', 'UN', 10, 30, true, 180, ARRAY['Hambúrguer 672g','Almôndega 500g','Carne Moída 500g','Picanha Fatiada 1kg','Contrafilé 1kg']),
      ('CONGELADO', 'Peixes e Frutos Mar', 'Pescados', 'UN', 10, 30, true, 180, ARRAY['Filé Tilápia 800g','Filé Merluza 800g','Camarão Limpo 400g','Posta Salmão 500g','Anel Lula 400g']),
      ('CONGELADO', 'Empanado Congelado', 'Pratos Prontos', 'UN', 12, 30, true, 180, ARRAY['Nuggets Frango 300g','Nuggets Queijo 300g','Steak Frango 100g','Filé Empanado 700g','Isca Peixe 350g']),
      ('CONGELADO', 'Vegetal Congelado', 'Vegetais Cong.', 'UN', 12, 45, true, 240, ARRAY['Batata Palito 400g','Batata Palito 1.5kg','Brócolis 300g','Couve-Flor 300g','Seleta Legumes 300g']),
      ('CONGELADO', 'Prato Pronto Cong.', 'Pratos Prontos', 'UN', 12, 30, true, 180, ARRAY['Lasanha Bolonhesa 600g','Lasanha 4 Queijos 600g','Escondidinho 500g','Strogonoff 350g','Yakisoba 500g']),
      ('CONGELADO', 'Pão de Queijo e Salg.', 'Panificação Cong.', 'UN', 12, 30, true, 180, ARRAY['Pão de Queijo 400g','Pão de Queijo 1kg','Coxinha 400g','Bolinha Queijo 400g','Kibe 400g']),
      ('CONGELADO', 'Sorvete', 'Sobremesas Cong.', 'UN', 6, 45, true, 270, ARRAY['Pote Creme 1.5L','Pote Chocolate 1.5L','Napolitano 1.5L','Picolé Morango 4un','Açaí Pote 1L']),
      ('CONGELADO', 'Polpa de Fruta', 'Polpas Cong.', 'UN', 12, 45, true, 240, ARRAY['Acerola 400g','Maracujá 400g','Morango 400g','Manga 400g','Goiaba 400g']),

      -- HORTIFRUTI: 12 templates x 5 origens x 3 variacoes = 180 SKUs
      ('HORTIFRUTI', 'Maçã', 'Frutas', 'G', 18000, 3, true, 30, ARRAY['Gala Granel','Fuji Granel','Argentina Granel']),
      ('HORTIFRUTI', 'Laranja', 'Frutas', 'G', 20000, 3, true, 28, ARRAY['Pera Granel','Lima Granel','Bahia Granel']),
      ('HORTIFRUTI', 'Banana', 'Frutas', 'G', 20000, 3, true, 24, ARRAY['Prata Granel','Nanica Granel','Maçã Granel']),
      ('HORTIFRUTI', 'Mamão e Melão', 'Frutas', 'G', 16000, 3, true, 25, ARRAY['Mamão Formosa','Mamão Papaya','Melão Amarelo']),
      ('HORTIFRUTI', 'Uva e Ameixa', 'Frutas', 'G', 10000, 3, true, 24, ARRAY['Uva Thompson','Uva Rubi','Ameixa Fresca']),
      ('HORTIFRUTI', 'Batata', 'Legumes', 'G', 25000, 5, true, 35, ARRAY['Lavada Granel','Escovada Granel','Doce Rosada']),
      ('HORTIFRUTI', 'Cebola e Alho', 'Legumes', 'G', 20000, 5, true, 45, ARRAY['Cebola Nacional','Cebola Roxa','Alho Roxo']),
      ('HORTIFRUTI', 'Tomate', 'Legumes', 'G', 20000, 3, true, 22, ARRAY['Italiano Granel','Salada Granel','Cereja Caixa']),
      ('HORTIFRUTI', 'Cenoura e Beterraba', 'Legumes', 'G', 20000, 5, true, 30, ARRAY['Cenoura Lavada','Beterraba Fresca','Mandioquinha']),
      ('HORTIFRUTI', 'Abobrinha e Chuchu', 'Legumes', 'G', 18000, 3, true, 24, ARRAY['Abobrinha Italiana','Chuchu Verde','Pepino Japonês']),
      ('HORTIFRUTI', 'Folhagens', 'Verduras', 'UN', 12, 3, true, 20, ARRAY['Alface Crespa Maço','Rúcula Maço','Couve Manteiga Maço']),
      ('HORTIFRUTI', 'Ovos', 'Ovos', 'UN', 12, 7, true, 30, ARRAY['Branco Dúzia','Vermelho Dúzia','Caipira 20un'])
    ) AS t(zone, base_name, cat, buom, factor, min_sl, ctrl_exp, shelf_days, variants)
  LOOP
    IF v_t.zone = 'SECO' THEN
      v_brands := v_brands_sec; v_floor_arr := v_floor_sec; v_aerial_arr := v_aerial_sec;
      v_stg_loc := v_stg_sec;   v_qua_loc := v_qua_sec;     v_zone_code := 'SEC';
    ELSIF v_t.zone = 'QUIMICOS' THEN
      v_brands := v_brands_qui; v_floor_arr := v_floor_qui; v_aerial_arr := v_aerial_qui;
      v_stg_loc := v_stg_qui;   v_qua_loc := v_qua_sec;     v_zone_code := 'QUI';
    ELSIF v_t.zone = 'RESFRIADO' THEN
      v_brands := v_brands_res; v_floor_arr := v_floor_res; v_aerial_arr := v_aerial_res;
      v_stg_loc := v_stg_res;   v_qua_loc := v_qua_res;     v_zone_code := 'RES';
    ELSIF v_t.zone = 'CONGELADO' THEN
      v_brands := v_brands_con; v_floor_arr := v_floor_con; v_aerial_arr := v_aerial_con;
      v_stg_loc := v_stg_con;   v_qua_loc := v_qua_con;     v_zone_code := 'CON';
    ELSE
      v_brands := v_brands_hor; v_floor_arr := v_floor_hor; v_aerial_arr := v_aerial_hor;
      v_stg_loc := v_stg_hor;   v_qua_loc := v_qua_res;     v_zone_code := 'HOR';
    END IF;

    FOREACH v_brand IN ARRAY v_brands LOOP
      FOREACH v_variant IN ARRAY v_t.variants LOOP
        v_idx := v_idx + 1;

        IF v_t.zone = 'SECO' THEN
          v_seq_sec := v_seq_sec + 1; v_zone_seq := v_seq_sec;
        ELSIF v_t.zone = 'QUIMICOS' THEN
          v_seq_qui := v_seq_qui + 1; v_zone_seq := v_seq_qui;
        ELSIF v_t.zone = 'RESFRIADO' THEN
          v_seq_res := v_seq_res + 1; v_zone_seq := v_seq_res;
        ELSIF v_t.zone = 'CONGELADO' THEN
          v_seq_con := v_seq_con + 1; v_zone_seq := v_seq_con;
        ELSE
          v_seq_hor := v_seq_hor + 1; v_zone_seq := v_seq_hor;
        END IF;

        v_sku := 'MKT-' || v_zone_code || '-' || lpad(v_zone_seq::text, 4, '0');
        v_sup_id := v_sup_ids[1 + ((v_idx - 1) % array_length(v_sup_ids, 1))];
        v_floor_loc  := v_floor_arr[1 + ((v_zone_seq - 1) % array_length(v_floor_arr, 1))];
        v_aerial_loc := v_aerial_arr[1 + ((v_zone_seq - 1) % array_length(v_aerial_arr, 1))];

        -- Produto
        INSERT INTO products
          (sku, name, category, base_uom, storage_zone, is_chemical, controls_expiry, min_shelf_life_days)
        VALUES
          (v_sku, v_t.base_name || ' ' || v_brand || ' ' || v_variant, v_t.cat, v_t.buom, v_t.zone,
           (v_t.zone = 'QUIMICOS'), v_t.ctrl_exp, v_t.min_sl)
        RETURNING id INTO v_prod_id;

        -- UOMs com EAN-13 unicos
        INSERT INTO product_uoms (product_id, uom, factor_to_base, barcode)
        VALUES
          (v_prod_id, v_t.buom::text::uom_code, 1, pg_temp.ean13('7890' || lpad(v_idx::text, 8, '0'))),
          (v_prod_id, 'CAIXA_MASTER', v_t.factor, pg_temp.ean13('7895' || lpad(v_idx::text, 8, '0')));

        IF v_t.zone IN ('SECO','QUIMICOS') THEN
          INSERT INTO product_uoms (product_id, uom, factor_to_base, barcode)
          VALUES (v_prod_id, 'PALETE', v_t.factor * 40, pg_temp.ean13('7899' || lpad(v_idx::text, 8, '0')));
        END IF;

        -- Slot de picking (piso)
        INSERT INTO product_picking_slots (product_id, location_id, min_qty_base, max_qty_base)
        VALUES (v_prod_id, v_floor_loc, v_t.factor, v_t.factor * 10);

        -- Validades do lote principal (>15 dias para manter v_expiring_lots realista)
        IF v_t.ctrl_exp THEN
          v_exp_a := v_today + GREATEST(v_t.min_sl + 20, v_t.shelf_days / 2) + (v_idx % 25);
          v_mfg_a := LEAST(v_today - 10, v_exp_a - 20);
          v_exp_b := v_exp_a + 45 + (v_idx % 30);
          v_mfg_b := v_today - 5;
        ELSE
          v_exp_a := NULL; v_mfg_a := v_today - (20 + (v_idx % 40));
          v_exp_b := NULL; v_mfg_b := v_today - 5;
        END IF;

        -- Timestamps historicos (ultimos ~60 dias)
        v_ts_rcv  := now() - make_interval(days => 25 + (v_idx % 35), hours => 2 + (v_idx % 6));
        v_ts_rep  := now() - make_interval(days => 10 + (v_idx % 14), hours => 1 + (v_idx % 5));
        v_ts_sale := now() - make_interval(days => 1 + (v_idx % 9), hours => v_idx % 8);

        -- Lote A (principal)
        INSERT INTO lots (product_id, supplier_id, lot_code, manufacture_date, expiry_date)
        VALUES (v_prod_id, v_sup_id, v_sku || '-A', v_mfg_a, v_exp_a)
        RETURNING id INTO v_lot_a_id;

        v_rcv_qty := v_t.factor * (6 + (v_idx % 8));
        INSERT INTO stock_ledger
          (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id, occurred_at)
        VALUES
          (gen_random_uuid(), 'RECEBIMENTO', v_prod_id, v_lot_a_id, v_aerial_loc, v_rcv_qty, v_conf_id, v_ts_rcv);

        -- Cenario 1: Ruptura no piso (5 por zona = 25 rupturas)
        IF v_zone_seq <= 5 THEN
          v_rep_qty := v_t.factor * 2;
          v_mov_id  := gen_random_uuid();
          INSERT INTO stock_ledger
            (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id, occurred_at)
          VALUES
            (v_mov_id, 'RESSUPRIMENTO', v_prod_id, v_lot_a_id, v_aerial_loc, -v_rep_qty, v_op_id, v_ts_rep),
            (v_mov_id, 'RESSUPRIMENTO', v_prod_id, v_lot_a_id, v_floor_loc,   v_rep_qty, v_op_id, v_ts_rep);

          INSERT INTO stock_ledger
            (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id, occurred_at)
          VALUES
            (gen_random_uuid(), 'SAIDA_VENDA', v_prod_id, v_lot_a_id, v_floor_loc, -v_rep_qty, v_op_id, v_ts_sale);

          -- 2 tarefas PENDENTE por zona (10 no total)
          IF v_zone_seq <= 2 THEN
            INSERT INTO replenishment_tasks
              (product_id, lot_id, from_location_id, to_location_id, quantity_base, status, created_by)
            VALUES
              (v_prod_id, v_lot_a_id, v_aerial_loc, v_floor_loc, v_t.factor * 4, 'PENDENTE', v_ger_id);
          END IF;

        ELSE
          -- Operacao normal: abastece piso acima do minimo
          v_rep_qty := v_t.factor * (3 + (v_idx % 3));
          v_mov_id  := gen_random_uuid();
          INSERT INTO stock_ledger
            (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id, occurred_at)
          VALUES
            (v_mov_id, 'RESSUPRIMENTO', v_prod_id, v_lot_a_id, v_aerial_loc, -v_rep_qty, v_op_id, v_ts_rep),
            (v_mov_id, 'RESSUPRIMENTO', v_prod_id, v_lot_a_id, v_floor_loc,   v_rep_qty, v_op_id, v_ts_rep);

          -- 30 tarefas CONCLUIDA no historico
          IF v_zone_seq > 18 AND v_zone_seq % 5 = 0 AND v_done_tasks < 30 THEN
            v_done_tasks := v_done_tasks + 1;
            INSERT INTO replenishment_tasks
              (product_id, lot_id, from_location_id, to_location_id, quantity_base, status,
               movement_id, created_by, executed_by, created_at, executed_at)
            VALUES
              (v_prod_id, v_lot_a_id, v_aerial_loc, v_floor_loc, v_rep_qty, 'CONCLUIDA',
               v_mov_id, v_ger_id, v_op_id, v_ts_rep - interval '2 hours', v_ts_rep);
          END IF;

          -- Vendas no piso (~1.000 SKUs, mantendo floor >= min_qty_base)
          IF v_idx % 3 = 0 THEN
            INSERT INTO stock_ledger
              (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id, occurred_at)
            VALUES
              (gen_random_uuid(), 'SAIDA_VENDA', v_prod_id, v_lot_a_id, v_floor_loc, -v_t.factor, v_op_id, v_ts_sale);
          END IF;

          -- Perdas por avaria (~25 SKUs, mantendo floor >= min_qty_base)
          IF v_idx % 120 = 0 THEN
            v_loss_qty := CASE WHEN v_t.buom = 'G' THEN 500 ELSE 1 END;
            INSERT INTO stock_ledger
              (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, reason, user_id, occurred_at)
            VALUES
              (gen_random_uuid(), 'PERDA_AVARIA', v_prod_id, v_lot_a_id, v_floor_loc, -v_loss_qty,
               'Embalagem avariada durante reposição', v_op_id, now() - interval '3 days');
          END IF;

          -- Segundo lote (FEFO) para ~50% dos SKUs
          IF v_idx % 2 = 0 THEN
            INSERT INTO lots (product_id, supplier_id, lot_code, manufacture_date, expiry_date)
            VALUES (v_prod_id, v_sup_id, v_sku || '-B', v_mfg_b, v_exp_b)
            RETURNING id INTO v_lot_b_id;

            INSERT INTO stock_ledger
              (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id, occurred_at)
            VALUES
              (gen_random_uuid(), 'RECEBIMENTO', v_prod_id, v_lot_b_id, v_aerial_loc,
               v_t.factor * (4 + (v_idx % 5)), v_conf_id, now() - make_interval(days => 3 + (v_idx % 12)));
          END IF;
        END IF;

        -- Cenario 2: Lotes vencendo em 2-14 dias (30 alertas)
        IF (v_t.zone IN ('RESFRIADO','HORTIFRUTI') AND v_zone_seq BETWEEN 6 AND 13)
           OR (v_t.zone IN ('SECO','CONGELADO') AND v_zone_seq BETWEEN 6 AND 12) THEN
          v_exp_seq := v_exp_seq + 1;
          v_exp_x   := v_today + (2 + (v_exp_seq % 13));
          v_mfg_x   := v_exp_x - GREATEST(v_t.shelf_days, 30);

          INSERT INTO lots (product_id, supplier_id, lot_code, manufacture_date, expiry_date)
          VALUES (v_prod_id, v_sup_id, v_sku || '-EXP', v_mfg_x, v_exp_x)
          RETURNING id INTO v_lot_x_id;

          INSERT INTO stock_ledger
            (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id, occurred_at)
          VALUES
            (gen_random_uuid(), 'RECEBIMENTO', v_prod_id, v_lot_x_id,
             CASE WHEN v_exp_seq % 2 = 0 THEN v_aerial_loc ELSE v_floor_loc END,
             v_t.factor * 2, v_conf_id, now() - interval '20 days');

        -- Cenario 3: Lotes bloqueados ou vencidos em QUARENTENA (6 lotes)
        ELSIF v_t.zone IN ('SECO','RESFRIADO','CONGELADO') AND v_zone_seq BETWEEN 14 AND 15 THEN
          v_blk_seq := v_blk_seq + 1;
          IF v_blk_seq % 2 = 1 THEN
            INSERT INTO lots (product_id, supplier_id, lot_code, manufacture_date, expiry_date, status)
            VALUES (v_prod_id, v_sup_id, v_sku || '-BLK', v_mfg_a, v_exp_a, 'BLOQUEADO')
            RETURNING id INTO v_lot_x_id;

            INSERT INTO stock_ledger
              (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id, occurred_at)
            VALUES
              (gen_random_uuid(), 'RECEBIMENTO', v_prod_id, v_lot_x_id, v_qua_loc, v_t.factor, v_conf_id, now() - interval '7 days');
          ELSE
            v_exp_x := v_today - (3 + v_blk_seq);
            v_mfg_x := v_exp_x - 60;
            INSERT INTO lots (product_id, supplier_id, lot_code, manufacture_date, expiry_date)
            VALUES (v_prod_id, v_sup_id, v_sku || '-BLK', v_mfg_x, v_exp_x)
            RETURNING id INTO v_lot_x_id;

            INSERT INTO stock_ledger
              (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id, occurred_at)
            VALUES
              (gen_random_uuid(), 'RECEBIMENTO', v_prod_id, v_lot_x_id, v_qua_loc, v_t.factor * 2, v_conf_id, now() - interval '40 days');

            INSERT INTO stock_ledger
              (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, reason, user_id, occurred_at)
            VALUES
              (gen_random_uuid(), 'PERDA_VENCIMENTO', v_prod_id, v_lot_x_id, v_qua_loc, -v_t.factor,
               'Descarte parcial de lote vencido em quarentena', v_ger_id, now() - interval '2 days');
          END IF;

        -- Cenario 4: Lotes em STAGING prontos para Armazenagem (12 lotes)
        ELSIF (v_t.zone IN ('SECO','QUIMICOS') AND v_zone_seq BETWEEN 16 AND 18)
              OR (v_t.zone IN ('RESFRIADO','CONGELADO','HORTIFRUTI') AND v_zone_seq BETWEEN 16 AND 17) THEN
          INSERT INTO lots (product_id, supplier_id, lot_code, manufacture_date, expiry_date)
          VALUES (v_prod_id, v_sup_id, v_sku || '-STG', v_mfg_b, v_exp_b)
          RETURNING id INTO v_lot_x_id;

          INSERT INTO stock_ledger
            (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id, occurred_at)
          VALUES
            (gen_random_uuid(), 'RECEBIMENTO', v_prod_id, v_lot_x_id, v_stg_loc, v_t.factor * 2, v_conf_id, now() - interval '1 day');
        END IF;

      END LOOP;
    END LOOP;
  END LOOP;

  -- =========================================================
  -- 4. NOTAS FISCAIS E RECEBIMENTOS (45 APROVADO, 4 COM_DIVERGENCIA, 5 AGUARDANDO)
  -- =========================================================

  -- 45 APROVADO
  FOR v_k IN 1..45 LOOP
    v_inv_num  := v_inv_num + 1;
    v_sup_id   := v_sup_ids[1 + ((v_k - 1) % array_length(v_sup_ids, 1))];
    v_sup_cnpj := v_sup_cnpjs[1 + ((v_k - 1) % array_length(v_sup_cnpjs, 1))];
    v_inv_ts   := now() - make_interval(days => 5 + v_k);

    INSERT INTO inbound_invoices (supplier_id, access_key, number, series, issued_at)
    VALUES (
      v_sup_id,
      '352612' || v_sup_cnpj || '55001' || lpad(v_inv_num::text, 9, '0') || '1' ||
        lpad(((v_inv_num * 7919) % 99999999)::text, 8, '0') || '0',
      'MKT-' || lpad(v_inv_num::text, 5, '0'),
      '1',
      v_inv_ts
    )
    RETURNING id INTO v_inv_id;

    INSERT INTO receipts (invoice_id, warehouse_id, status, started_by, approved_by, created_at, finished_at, approved_at)
    VALUES (v_inv_id, v_wh_id, 'APROVADO', v_conf_id, v_ger_id, v_inv_ts, v_inv_ts + interval '4 hours', v_inv_ts + interval '6 hours')
    RETURNING id INTO v_rcpt_id;

    v_j := 0;
    FOR v_pick_rec IN
      SELECT p.id AS product_id, p.sku, p.controls_expiry, p.min_shelf_life_days, u.factor_to_base
        FROM products p
        JOIN product_uoms u ON u.product_id = p.id AND u.uom = 'CAIXA_MASTER'
       WHERE p.sku LIKE 'MKT-%'
       ORDER BY p.id
       OFFSET ((v_k - 1) * 40) LIMIT 6
    LOOP
      v_j          := v_j + 1;
      v_orig_qty   := 4 + ((v_k + v_j) % 8);
      v_qty_base   := v_orig_qty * v_pick_rec.factor_to_base;
      v_lot_code_i := v_pick_rec.sku || '-A';
      v_exp_i      := CASE WHEN v_pick_rec.controls_expiry
                           THEN v_today + v_pick_rec.min_shelf_life_days + 40
                           ELSE NULL END;

      INSERT INTO inbound_invoice_items
        (invoice_id, line_number, product_id, original_uom, original_qty, factor_to_base, quantity_base, lot_code, expiry_date)
      VALUES
        (v_inv_id, v_j, v_pick_rec.product_id, 'CX', v_orig_qty, v_pick_rec.factor_to_base, v_qty_base, v_lot_code_i, v_exp_i);

      INSERT INTO receipt_counts
        (receipt_id, product_id, uom, factor_to_base, quantity, lot_code, expiry_date, damaged, counted_by, counted_at)
      VALUES
        (v_rcpt_id, v_pick_rec.product_id, 'CAIXA_MASTER', v_pick_rec.factor_to_base, v_orig_qty,
         v_lot_code_i, v_exp_i, false, v_conf_id, v_inv_ts + interval '3 hours');
    END LOOP;
  END LOOP;

  -- 4 COM_DIVERGENCIA (2 fornecedores recorrentes para v_supplier_divergences)
  FOR v_k IN 1..4 LOOP
    v_inv_num  := v_inv_num + 1;
    v_sup_id   := v_sup_ids[CASE WHEN v_k <= 2 THEN 1 ELSE 2 END];
    v_sup_cnpj := v_sup_cnpjs[CASE WHEN v_k <= 2 THEN 1 ELSE 2 END];
    v_inv_ts   := now() - make_interval(days => CASE v_k WHEN 1 THEN 35 WHEN 2 THEN 12 WHEN 3 THEN 22 ELSE 4 END);
    v_div_type := CASE WHEN v_k <= 2 THEN 'FALTA'::divergence_type ELSE 'AVARIA'::divergence_type END;
    v_div_status := CASE WHEN v_k IN (2, 4) THEN 'PENDENTE'::divergence_status
                         WHEN v_k = 1 THEN 'ACEITA'::divergence_status
                         ELSE 'RECUSADA'::divergence_status END;
    v_div_note := CASE v_k WHEN 1 THEN 'Ressarcimento acordado com o fornecedor'
                           WHEN 3 THEN 'Carga recusada no ato da descarga'
                           ELSE NULL END;

    INSERT INTO inbound_invoices (supplier_id, access_key, number, series, issued_at)
    VALUES (
      v_sup_id,
      '352612' || v_sup_cnpj || '55001' || lpad(v_inv_num::text, 9, '0') || '1' ||
        lpad(((v_inv_num * 7919) % 99999999)::text, 8, '0') || '0',
      'MKT-' || lpad(v_inv_num::text, 5, '0'),
      '1',
      v_inv_ts
    )
    RETURNING id INTO v_inv_id;

    INSERT INTO receipts (invoice_id, warehouse_id, status, started_by, created_at, finished_at)
    VALUES (v_inv_id, v_wh_id, 'COM_DIVERGENCIA', v_conf_id, v_inv_ts, v_inv_ts + interval '2 hours')
    RETURNING id INTO v_rcpt_id;

    v_j := 0;
    FOR v_pick_rec IN
      SELECT p.id AS product_id, p.sku, p.controls_expiry, p.min_shelf_life_days, u.factor_to_base
        FROM products p
        JOIN product_uoms u ON u.product_id = p.id AND u.uom = 'CAIXA_MASTER'
       WHERE p.sku LIKE 'MKT-%'
       ORDER BY p.id
       OFFSET (2000 + v_k * 20) LIMIT 3
    LOOP
      v_j          := v_j + 1;
      v_orig_qty   := 6 + v_j;
      v_qty_base   := v_orig_qty * v_pick_rec.factor_to_base;
      v_lot_code_i := v_pick_rec.sku || '-DIV' || v_k::text;
      v_exp_i      := CASE WHEN v_pick_rec.controls_expiry
                           THEN v_today + v_pick_rec.min_shelf_life_days + 45
                           ELSE NULL END;

      INSERT INTO inbound_invoice_items
        (invoice_id, line_number, product_id, original_uom, original_qty, factor_to_base, quantity_base, lot_code, expiry_date)
      VALUES
        (v_inv_id, v_j, v_pick_rec.product_id, 'CX', v_orig_qty, v_pick_rec.factor_to_base, v_qty_base, v_lot_code_i, v_exp_i);

      INSERT INTO receipt_counts
        (receipt_id, product_id, uom, factor_to_base, quantity, lot_code, expiry_date, damaged, counted_by, counted_at)
      VALUES
        (v_rcpt_id, v_pick_rec.product_id, 'CAIXA_MASTER', v_pick_rec.factor_to_base,
         CASE WHEN v_j = 1 AND v_div_type = 'FALTA' THEN v_orig_qty - 1 ELSE v_orig_qty END,
         v_lot_code_i, v_exp_i, (v_j = 1 AND v_div_type = 'AVARIA'), v_conf_id, v_inv_ts + interval '90 minutes');

      IF v_j = 1 THEN
        INSERT INTO receipt_divergences
          (receipt_id, product_id, type, lot_code, expected_qty_base, counted_qty_base,
           status, resolved_by, resolved_at, resolution_note, created_at)
        VALUES
          (v_rcpt_id, v_pick_rec.product_id, v_div_type, v_lot_code_i, v_qty_base,
           CASE WHEN v_div_type = 'FALTA' THEN v_qty_base - v_pick_rec.factor_to_base ELSE v_qty_base END,
           v_div_status,
           CASE WHEN v_div_status = 'PENDENTE' THEN NULL ELSE v_ger_id END,
           CASE WHEN v_div_status = 'PENDENTE' THEN NULL ELSE v_inv_ts + interval '5 hours' END,
           v_div_note,
           v_inv_ts + interval '2 hours');
      END IF;
    END LOOP;
  END LOOP;

  -- 5 AGUARDANDO_CONFERENCIA (prontas para testar recebimento cego)
  FOR v_k IN 1..5 LOOP
    v_inv_num  := v_inv_num + 1;
    v_sup_id   := v_sup_ids[2 + v_k];
    v_sup_cnpj := v_sup_cnpjs[2 + v_k];
    v_inv_ts   := now() - make_interval(days => v_k - 1, hours => 3);

    INSERT INTO inbound_invoices (supplier_id, access_key, number, series, issued_at)
    VALUES (
      v_sup_id,
      '352612' || v_sup_cnpj || '55001' || lpad(v_inv_num::text, 9, '0') || '1' ||
        lpad(((v_inv_num * 7919) % 99999999)::text, 8, '0') || '0',
      'MKT-' || lpad(v_inv_num::text, 5, '0'),
      '1',
      v_inv_ts
    )
    RETURNING id INTO v_inv_id;

    INSERT INTO receipts (invoice_id, warehouse_id, status, created_at)
    VALUES (v_inv_id, v_wh_id, 'AGUARDANDO_CONFERENCIA', v_inv_ts);

    v_j := 0;
    FOR v_pick_rec IN
      SELECT p.id AS product_id, p.sku, p.controls_expiry, p.min_shelf_life_days, u.factor_to_base
        FROM products p
        JOIN product_uoms u ON u.product_id = p.id AND u.uom = 'CAIXA_MASTER'
       WHERE p.sku LIKE 'MKT-%'
       ORDER BY p.id
       OFFSET (2500 + v_k * 30) LIMIT 4
    LOOP
      v_j        := v_j + 1;
      v_orig_qty := 5 + v_j;
      INSERT INTO inbound_invoice_items
        (invoice_id, line_number, product_id, original_uom, original_qty, factor_to_base, quantity_base, lot_code, expiry_date)
      VALUES
        (v_inv_id, v_j, v_pick_rec.product_id, 'CX', v_orig_qty, v_pick_rec.factor_to_base,
         v_orig_qty * v_pick_rec.factor_to_base, v_pick_rec.sku || '-RCV',
         CASE WHEN v_pick_rec.controls_expiry THEN v_today + v_pick_rec.min_shelf_life_days + 90 ELSE NULL END);
    END LOOP;
  END LOOP;

END $$;

COMMIT;
