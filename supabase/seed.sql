-- =============================================================================
-- DINEFLOW PAKISTAN — KARACHI FOODS INITIAL SEED DATA
-- Run AFTER supabase/schema.sql inside Supabase SQL Editor.
-- Safe to re-run (uses ON CONFLICT / existence checks).
-- Note: This contains initial restaurant catalog configuration only — ZERO fake orders.
-- =============================================================================

DO $$
DECLARE
  v_rest_id uuid;
  v_cat_bbq uuid;
  v_cat_karahi uuid;
  v_cat_rice uuid;
  v_cat_naan uuid;
  v_cat_drinks uuid;
  v_cat_desserts uuid;
BEGIN
  INSERT INTO public.restaurants (name, slug, country, city, default_language, is_active)
  VALUES ('Karachi Foods', 'karachi-foods', 'Pakistan', 'Karachi', 'en', true)
  ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
  RETURNING id INTO v_rest_id;

  INSERT INTO public.restaurant_settings (
    restaurant_id,
    restaurant_name,
    address,
    phone,
    description,
    currency,
    opening_hours,
    tax_percent,
    service_charge_percent,
    is_accepting_orders,
    dine_in_enabled,
    takeaway_enabled
  )
  VALUES (
    v_rest_id,
    'Karachi Foods',
    'Plot 14-C, Shahbaz Commercial Lane, DHA Phase 6, Karachi',
    '021-35841234',
    'Authentic charcoal BBQ, freshly wok-cooked karahi, saffron Karachi biryani, and hot tandoori breads served daily.',
    'PKR',
    '12:30 PM – 12:30 AM',
    0,
    0,
    true,
    true,
    true
  )
  ON CONFLICT (restaurant_id) DO NOTHING;

  -- Categories
  INSERT INTO public.categories (restaurant_id, name, slug, description, display_order, is_active)
  VALUES
    (v_rest_id, 'BBQ & Tikka', 'bbq-tikka', 'Live charcoal-grilled skewers and signature tikkas', 1, true),
    (v_rest_id, 'Karahi', 'karahi', 'Freshly prepared wok karahis with hand-cut ginger and green chilies', 2, true),
    (v_rest_id, 'Rice', 'rice', 'Aromatic Karachi biryani and pulao cooked in sealed deg', 3, true),
    (v_rest_id, 'Naan & Roti', 'naan-roti', 'Freshly baked breads from our clay tandoor', 4, true),
    (v_rest_id, 'Drinks', 'drinks', 'Chilled traditional refreshments and hot karak chai', 5, true),
    (v_rest_id, 'Desserts', 'desserts', 'Classic slow-simmered Pakistani sweets', 6, true)
  ON CONFLICT (restaurant_id, slug) DO NOTHING;

  SELECT id INTO v_cat_bbq FROM public.categories WHERE restaurant_id = v_rest_id AND slug = 'bbq-tikka';
  SELECT id INTO v_cat_karahi FROM public.categories WHERE restaurant_id = v_rest_id AND slug = 'karahi';
  SELECT id INTO v_cat_rice FROM public.categories WHERE restaurant_id = v_rest_id AND slug = 'rice';
  SELECT id INTO v_cat_naan FROM public.categories WHERE restaurant_id = v_rest_id AND slug = 'naan-roti';
  SELECT id INTO v_cat_drinks FROM public.categories WHERE restaurant_id = v_rest_id AND slug = 'drinks';
  SELECT id INTO v_cat_desserts FROM public.categories WHERE restaurant_id = v_rest_id AND slug = 'desserts';

  -- Tables 01 to 10
  INSERT INTO public.restaurant_tables (restaurant_id, table_code, label, capacity, is_active)
  VALUES
    (v_rest_id, '01', 'Table 01', 4, true),
    (v_rest_id, '02', 'Table 02', 4, true),
    (v_rest_id, '03', 'Table 03', 4, true),
    (v_rest_id, '04', 'Table 04', 6, true),
    (v_rest_id, '05', 'Table 05', 2, true),
    (v_rest_id, '06', 'Table 06', 4, true),
    (v_rest_id, '07', 'Table 07', 6, true),
    (v_rest_id, '08', 'Table 08', 4, true),
    (v_rest_id, '09', 'Table 09', 8, true),
    (v_rest_id, '10', 'Table 10', 4, true)
  ON CONFLICT (restaurant_id, table_code) DO NOTHING;

  -- Initial Menu Items (inserted only if menu_items is empty for Karachi Foods)
  IF NOT EXISTS (SELECT 1 FROM public.menu_items WHERE restaurant_id = v_rest_id) THEN
    INSERT INTO public.menu_items (restaurant_id, category_id, name, description, price, is_available, is_popular, options_json, display_order)
    VALUES
      (
        v_rest_id, v_cat_bbq,
        'Chicken Malai Tikka',
        'Cream-marinated boneless chicken cubes charcoal-grilled to smoky tenderness with mint chutney.',
        980, true, true,
        '[{"id":"spice","name":"Spice Level","required":false,"max_select":1,"choices":[{"id":"mild","label":"Mild","price_delta":0},{"id":"medium","label":"Medium","price_delta":0},{"id":"spicy","label":"Karachi Spicy","price_delta":0}]},{"id":"addon","name":"Add-ons","required":false,"max_select":2,"choices":[{"id":"raita","label":"Extra Mint Raita","price_delta":120},{"id":"cheese","label":"Melted Cheese Glaze","price_delta":200}]}]'::jsonb,
        1
      ),
      (
        v_rest_id, v_cat_bbq,
        'Beef Seekh Kabab (4 pcs)',
        'Hand-minced beef seasoned with roasted cumin, fresh coriander, and green chilies grilled on iron skewers.',
        890, true, true,
        '[{"id":"spice","name":"Spice Level","required":false,"max_select":1,"choices":[{"id":"medium","label":"Medium","price_delta":0},{"id":"spicy","label":"Spicy","price_delta":0}]}]'::jsonb,
        2
      ),
      (
        v_rest_id, v_cat_bbq,
        'Chicken Bihari Boti',
        'Melt-in-mouth spiced strips marinated overnight in raw papaya, roasted gram flour, and mustard oil.',
        1050, true, false, '[]'::jsonb, 3
      ),
      (
        v_rest_id, v_cat_bbq,
        'Karachi Mixed BBQ Platter',
        'Generous sharing platter with Chicken Tikka, Malai Boti, Beef Seekh Kabab, and Reshmi Kabab.',
        3450, true, true, '[]'::jsonb, 4
      ),
      (
        v_rest_id, v_cat_karahi,
        'Karachi Chicken Karahi',
        'Wok-tossed chicken in rich vine-ripened tomato masala finished with julienned ginger and green chilies.',
        1950, true, true,
        '[{"id":"portion","name":"Portion Size","required":true,"max_select":1,"choices":[{"id":"half","label":"Half Kg (Serves 2)","price_delta":0},{"id":"full","label":"Full Kg (Serves 4)","price_delta":1800}]},{"id":"spice","name":"Spice Level","required":false,"max_select":1,"choices":[{"id":"mild","label":"Mild","price_delta":0},{"id":"regular","label":"Traditional","price_delta":0},{"id":"extra","label":"Extra Spicy","price_delta":0}]}]'::jsonb,
        1
      ),
      (
        v_rest_id, v_cat_karahi,
        'Mutton Peshawari Karahi',
        'Slow-cooked tender mutton seared in pure ghee with crushed black pepper, tomatoes, and fresh coriander.',
        3100, true, true,
        '[{"id":"portion","name":"Portion Size","required":true,"max_select":1,"choices":[{"id":"half","label":"Half Kg","price_delta":0},{"id":"full","label":"Full Kg","price_delta":2900}]}]'::jsonb,
        2
      ),
      (
        v_rest_id, v_cat_karahi,
        'Chicken White Karahi',
        'Silky yogurt-and-cream karahi scented with green cardamom, white pepper, and roasted crushed cumin.',
        2150, true, false,
        '[{"id":"portion","name":"Portion Size","required":true,"max_select":1,"choices":[{"id":"half","label":"Half Kg","price_delta":0},{"id":"full","label":"Full Kg","price_delta":1950}]}]'::jsonb,
        3
      ),
      (
        v_rest_id, v_cat_rice,
        'Special Mutton Biryani',
        'Signature Karachi layered saffron basmati rice cooked over slow steam with tender mutton and crispy onions.',
        1150, true, true,
        '[{"id":"addon","name":"Extras","required":false,"max_select":2,"choices":[{"id":"raita","label":"Zeera Raita","price_delta":120},{"id":"salad","label":"Kachumber Salad","price_delta":100}]}]'::jsonb,
        1
      ),
      (
        v_rest_id, v_cat_rice,
        'Chicken Sindhi Biryani',
        'Fragrant spiced basmati rice with bone-in chicken, golden potatoes, dried plums, and fresh mint.',
        780, true, true, '[]'::jsonb, 2
      ),
      (
        v_rest_id, v_cat_rice,
        'Beef Yakhni Pulao',
        'Subtle aromatic rice simmered in slow-extracted spiced beef broth topped with fried shallots.',
        890, true, false, '[]'::jsonb, 3
      ),
      (
        v_rest_id, v_cat_naan,
        'Garlic Butter Naan',
        'Soft clay-oven naan brushed with melted desi ghee, roasted garlic, and fresh coriander.',
        160, true, true, '[]'::jsonb, 1
      ),
      (
        v_rest_id, v_cat_naan,
        'Roghni Naan',
        'Traditional golden sesame-topped naan glazed lightly with butter.',
        140, true, false, '[]'::jsonb, 2
      ),
      (
        v_rest_id, v_cat_naan,
        'Tandoori Roti',
        'Classic whole-wheat flatbread baked crisp inside the clay tandoor.',
        70, true, false, '[]'::jsonb, 3
      ),
      (
        v_rest_id, v_cat_drinks,
        'Mint Margarita',
        'Fresh garden mint blended with lime juice, black salt, and chilled sparkling water.',
        350, true, true, '[]'::jsonb, 1
      ),
      (
        v_rest_id, v_cat_drinks,
        'Traditional Sweet Lassi',
        'Thick churned yogurt drink lightly sweetened and finished with cream.',
        320, true, false, '[]'::jsonb, 2
      ),
      (
        v_rest_id, v_cat_drinks,
        'Doodh Patti Karak Chai',
        'Slow-brewed strong tea leaves simmered with full-cream milk and green cardamom.',
        220, true, true, '[]'::jsonb, 3
      ),
      (
        v_rest_id, v_cat_desserts,
        'Pista Cardamom Kheer',
        'Traditional chilled rice pudding topped with slivered pistachios, almonds, and dried rose petals.',
        390, true, true, '[]'::jsonb, 1
      ),
      (
        v_rest_id, v_cat_desserts,
        'Warm Gulab Jamun (2 pcs)',
        'Soft golden khoya dumplings soaked in warm cardamom-saffron sugar syrup.',
        310, true, false, '[]'::jsonb, 2
      );
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
