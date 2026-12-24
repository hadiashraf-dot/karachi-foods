-- =============================================================================
-- DINEFLOW PAKISTAN — KARACHI FOODS
-- Complete Production PostgreSQL Schema, RLS Policies, Triggers & Secure RPCs
-- Run this file inside the Supabase SQL Editor on a fresh project.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. ENUMS / CHECK CONSTANTS & SEQUENCES
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.order_number_seq START 1001;

-- -----------------------------------------------------------------------------
-- 2. TABLES
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.restaurants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  country text NOT NULL DEFAULT 'Pakistan',
  city text NOT NULL DEFAULT 'Karachi',
  default_language text NOT NULL DEFAULT 'en',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('super_admin', 'admin', 'staff')) DEFAULT 'staff',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.restaurant_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL UNIQUE REFERENCES public.restaurants(id) ON DELETE CASCADE,
  restaurant_name text NOT NULL DEFAULT 'Karachi Foods',
  logo_url text,
  address text NOT NULL DEFAULT 'Karachi, Pakistan',
  phone text NOT NULL DEFAULT '021-00000000',
  description text NOT NULL DEFAULT 'Authentic Karachi BBQ, Karahi, Biryani, and Tandoor specialties prepared fresh to order.',
  currency text NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
  opening_hours text NOT NULL DEFAULT '12:00 PM – 12:00 AM',
  tax_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_percent >= 0 AND tax_percent <= 50),
  service_charge_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (service_charge_percent >= 0 AND service_charge_percent <= 30),
  is_accepting_orders boolean NOT NULL DEFAULT true,
  dine_in_enabled boolean NOT NULL DEFAULT true,
  takeaway_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  description text,
  image_url text,
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (restaurant_id, slug)
);

CREATE TABLE IF NOT EXISTS public.menu_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  price numeric(10,2) NOT NULL CHECK (price >= 0),
  image_url text,
  is_available boolean NOT NULL DEFAULT true,
  is_popular boolean NOT NULL DEFAULT false,
  -- Expected format: [{ "id": "spice", "name": "Spice Level", "required": false, "max_select": 1, "choices": [{ "id": "mild", "label": "Mild", "price_delta": 0 }] }]
  options_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.restaurant_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  table_code text NOT NULL,
  label text NOT NULL,
  capacity integer NOT NULL DEFAULT 4 CHECK (capacity > 0 AND capacity <= 50),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (restaurant_id, table_code)
);

CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE RESTRICT,
  order_number text NOT NULL UNIQUE,
  tracking_code text NOT NULL UNIQUE,
  order_type text NOT NULL CHECK (order_type IN ('dine_in', 'takeaway')),
  table_id uuid REFERENCES public.restaurant_tables(id) ON DELETE SET NULL,
  table_code_snapshot text,
  customer_name text NOT NULL DEFAULT 'Guest',
  customer_phone text,
  special_instructions text,
  payment_method text NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash')),
  subtotal numeric(10,2) NOT NULL CHECK (subtotal >= 0),
  tax_amount numeric(10,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  service_charge_amount numeric(10,2) NOT NULL DEFAULT 0 CHECK (service_charge_amount >= 0),
  total_amount numeric(10,2) NOT NULL CHECK (total_amount >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled')),
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  menu_item_id uuid REFERENCES public.menu_items(id) ON DELETE SET NULL,
  item_name_snapshot text NOT NULL,
  unit_price_snapshot numeric(10,2) NOT NULL CHECK (unit_price_snapshot >= 0),
  selected_options_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  options_price_delta numeric(10,2) NOT NULL DEFAULT 0 CHECK (options_price_delta >= 0),
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 100),
  line_total numeric(10,2) NOT NULL CHECK (line_total >= 0),
  special_instructions text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  previous_status text,
  new_status text NOT NULL CHECK (new_status IN ('pending', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled')),
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 3. INDEXES
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_restaurant ON public.profiles(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_categories_restaurant_order ON public.categories(restaurant_id, display_order);
CREATE INDEX IF NOT EXISTS idx_menu_items_restaurant_cat ON public.menu_items(restaurant_id, category_id, display_order);
CREATE INDEX IF NOT EXISTS idx_menu_items_available ON public.menu_items(restaurant_id, is_available);
CREATE INDEX IF NOT EXISTS idx_tables_restaurant ON public.restaurant_tables(restaurant_id, table_code);
CREATE INDEX IF NOT EXISTS idx_orders_restaurant_created ON public.orders(restaurant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_restaurant_status ON public.orders(restaurant_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_tracking_code ON public.orders(tracking_code);
CREATE INDEX IF NOT EXISTS idx_orders_tracking_code_upper ON public.orders(upper(tracking_code));
CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_history_order ON public.order_status_history(order_id, created_at ASC);

-- -----------------------------------------------------------------------------
-- 4. UPDATED_AT TRIGGER
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_restaurants_updated ON public.restaurants;
CREATE TRIGGER trg_restaurants_updated BEFORE UPDATE ON public.restaurants FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_updated ON public.profiles;
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_settings_updated ON public.restaurant_settings;
CREATE TRIGGER trg_settings_updated BEFORE UPDATE ON public.restaurant_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_categories_updated ON public.categories;
CREATE TRIGGER trg_categories_updated BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_menu_items_updated ON public.menu_items;
CREATE TRIGGER trg_menu_items_updated BEFORE UPDATE ON public.menu_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_tables_updated ON public.restaurant_tables;
CREATE TRIGGER trg_tables_updated BEFORE UPDATE ON public.restaurant_tables FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_orders_updated ON public.orders;
CREATE TRIGGER trg_orders_updated BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. SECURITY HELPER FUNCTIONS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_staff(p_restaurant_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND restaurant_id = p_restaurant_id
      AND is_active = true
      AND role IN ('super_admin', 'admin', 'staff')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_restaurant_admin(p_restaurant_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND restaurant_id = p_restaurant_id
      AND is_active = true
      AND role IN ('super_admin', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin(p_restaurant_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND restaurant_id = p_restaurant_id
      AND is_active = true
      AND role = 'super_admin'
  );
$$;

-- -----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;

-- Restaurants: public read active only
DROP POLICY IF EXISTS restaurants_public_read ON public.restaurants;
CREATE POLICY restaurants_public_read ON public.restaurants
  FOR SELECT USING (is_active = true OR public.is_active_staff(id));

-- Profiles: user can read own profile; admin can read restaurant profiles; super_admin can update
DROP POLICY IF EXISTS profiles_self_read ON public.profiles;
CREATE POLICY profiles_self_read ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_restaurant_admin(restaurant_id));

DROP POLICY IF EXISTS profiles_admin_manage ON public.profiles;
CREATE POLICY profiles_admin_manage ON public.profiles
  FOR UPDATE USING (public.is_super_admin(restaurant_id))
  WITH CHECK (public.is_super_admin(restaurant_id));

-- Settings: public read; admin/super_admin update
DROP POLICY IF EXISTS settings_public_read ON public.restaurant_settings;
CREATE POLICY settings_public_read ON public.restaurant_settings
  FOR SELECT USING (true);

DROP POLICY IF EXISTS settings_admin_write ON public.restaurant_settings;
CREATE POLICY settings_admin_write ON public.restaurant_settings
  FOR ALL USING (public.is_restaurant_admin(restaurant_id))
  WITH CHECK (public.is_restaurant_admin(restaurant_id));

-- Categories: public read active; staff read all; admin/super_admin write
DROP POLICY IF EXISTS categories_public_read ON public.categories;
CREATE POLICY categories_public_read ON public.categories
  FOR SELECT USING (is_active = true OR public.is_active_staff(restaurant_id));

DROP POLICY IF EXISTS categories_admin_write ON public.categories;
CREATE POLICY categories_admin_write ON public.categories
  FOR ALL USING (public.is_restaurant_admin(restaurant_id))
  WITH CHECK (public.is_restaurant_admin(restaurant_id));

-- Menu items: public read items in active categories; staff read all; admin/super_admin write
DROP POLICY IF EXISTS menu_items_public_read ON public.menu_items;
CREATE POLICY menu_items_public_read ON public.menu_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.categories c
      WHERE c.id = menu_items.category_id AND c.is_active = true
    )
    OR public.is_active_staff(restaurant_id)
  );

DROP POLICY IF EXISTS menu_items_admin_write ON public.menu_items;
CREATE POLICY menu_items_admin_write ON public.menu_items
  FOR ALL USING (public.is_restaurant_admin(restaurant_id))
  WITH CHECK (public.is_restaurant_admin(restaurant_id));

-- Tables: public read active tables; staff read all; admin/super_admin write
DROP POLICY IF EXISTS tables_public_read ON public.restaurant_tables;
CREATE POLICY tables_public_read ON public.restaurant_tables
  FOR SELECT USING (is_active = true OR public.is_active_staff(restaurant_id));

DROP POLICY IF EXISTS tables_admin_write ON public.restaurant_tables;
CREATE POLICY tables_admin_write ON public.restaurant_tables
  FOR ALL USING (public.is_restaurant_admin(restaurant_id))
  WITH CHECK (public.is_restaurant_admin(restaurant_id));

-- Orders: NO direct public read/write and NO direct staff UPDATE!
-- Active staff may SELECT orders (for dashboards and Realtime postgres_changes).
-- Order creation happens strictly via place_order RPC, and status changes happen
-- strictly via update_order_status RPC so transition rules and audit history cannot be bypassed.
DROP POLICY IF EXISTS orders_staff_read ON public.orders;
CREATE POLICY orders_staff_read ON public.orders
  FOR SELECT USING (public.is_active_staff(restaurant_id));

DROP POLICY IF EXISTS orders_staff_update ON public.orders;

-- Order items: staff read only (public uses get_order_by_code RPC)
DROP POLICY IF EXISTS order_items_staff_read ON public.order_items;
CREATE POLICY order_items_staff_read ON public.order_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id AND public.is_active_staff(o.restaurant_id)
    )
  );

-- Order status history: staff read only (public uses get_order_by_code RPC)
DROP POLICY IF EXISTS order_history_staff_read ON public.order_status_history;
CREATE POLICY order_history_staff_read ON public.order_status_history
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_status_history.order_id AND public.is_active_staff(o.restaurant_id)
    )
  );

-- -----------------------------------------------------------------------------
-- 7. SECURE TRANSACTIONAL ORDER PLACEMENT RPC
-- Never trusts browser prices, totals, or availability!
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.place_order(
  p_restaurant_slug text,
  p_order_type text,
  p_table_code text DEFAULT NULL,
  p_customer_name text DEFAULT 'Guest',
  p_customer_phone text DEFAULT NULL,
  p_special_instructions text DEFAULT NULL,
  p_payment_method text DEFAULT 'cash',
  p_items jsonb DEFAULT '[]'::jsonb,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_restaurant public.restaurants%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_table public.restaurant_tables%ROWTYPE;
  v_existing public.orders%ROWTYPE;
  v_order_id uuid;
  v_order_number text;
  v_tracking_code text;
  v_subtotal numeric(10,2) := 0;
  v_tax_amount numeric(10,2) := 0;
  v_service_amount numeric(10,2) := 0;
  v_total numeric(10,2) := 0;
  v_item jsonb;
  v_menu_item public.menu_items%ROWTYPE;
  v_qty integer;
  v_opt_delta numeric(10,2);
  v_line_total numeric(10,2);
  v_selected_opts jsonb;
  v_clean_name text;
  v_clean_phone text;
  v_opt_req jsonb;
  v_group jsonb;
  v_choice jsonb;
  v_matched_choice boolean;
  v_sanitized_opts jsonb;
  v_choice_price numeric(10,2);
  v_now timestamptz := now();
BEGIN
  -- Idempotency check to prevent duplicate submissions from rapid taps
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_existing FROM public.orders WHERE idempotency_key = trim(p_idempotency_key);
    IF FOUND THEN
      RETURN jsonb_build_object(
        'order_id', v_existing.id,
        'order_number', v_existing.order_number,
        'tracking_code', v_existing.tracking_code,
        'subtotal', v_existing.subtotal,
        'tax_amount', v_existing.tax_amount,
        'service_charge_amount', v_existing.service_charge_amount,
        'total_amount', v_existing.total_amount,
        'status', v_existing.status,
        'created_at', v_existing.created_at,
        'duplicate', true
      );
    END IF;
  END IF;

  -- Validate restaurant & settings
  SELECT * INTO v_restaurant FROM public.restaurants WHERE slug = p_restaurant_slug AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found or currently inactive.';
  END IF;

  SELECT * INTO v_settings FROM public.restaurant_settings WHERE restaurant_id = v_restaurant.id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant settings are not configured.';
  END IF;

  IF NOT v_settings.is_accepting_orders THEN
    RAISE EXCEPTION 'The restaurant is not accepting online orders right now.';
  END IF;

  -- Validate order type
  IF p_order_type NOT IN ('dine_in', 'takeaway') THEN
    RAISE EXCEPTION 'Invalid order type.';
  END IF;

  IF p_order_type = 'dine_in' AND NOT v_settings.dine_in_enabled THEN
    RAISE EXCEPTION 'Dine-in ordering is currently disabled.';
  END IF;

  IF p_order_type = 'takeaway' AND NOT v_settings.takeaway_enabled THEN
    RAISE EXCEPTION 'Takeaway ordering is currently disabled.';
  END IF;

  IF p_payment_method <> 'cash' THEN
    RAISE EXCEPTION 'Unsupported payment method.';
  END IF;

  -- Validate table for dine-in
  IF p_order_type = 'dine_in' THEN
    IF p_table_code IS NULL OR length(trim(p_table_code)) = 0 THEN
      RAISE EXCEPTION 'Table number is required for dine-in orders.';
    END IF;
    SELECT * INTO v_table
    FROM public.restaurant_tables
    WHERE restaurant_id = v_restaurant.id
      AND table_code = trim(p_table_code)
      AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected table is invalid or inactive.';
    END IF;
  END IF;

  -- Validate customer info
  v_clean_name := left(coalesce(NULLIF(trim(p_customer_name), ''), 'Guest'), 120);
  v_clean_phone := NULLIF(regexp_replace(coalesce(p_customer_phone, ''), '[^0-9]', '', 'g'), '');

  IF p_order_type = 'takeaway' THEN
    IF length(v_clean_name) < 2 OR v_clean_name = 'Guest' THEN
      RAISE EXCEPTION 'Please enter your name for takeaway orders.';
    END IF;
    IF v_clean_phone IS NULL OR v_clean_phone !~ '^03[0-9]{9}$' THEN
      RAISE EXCEPTION 'Please enter a valid Pakistani mobile number (03XXXXXXXXX).';
    END IF;
  ELSIF v_clean_phone IS NOT NULL AND v_clean_phone !~ '^03[0-9]{9}$' THEN
    RAISE EXCEPTION 'Invalid Pakistani mobile number format (03XXXXXXXXX).';
  END IF;

  -- Validate items payload
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Your cart is empty.';
  END IF;

  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Too many items in a single order.';
  END IF;

  -- First pass: compute verified subtotal
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item->>'quantity')::integer;
    IF v_qty IS NULL OR v_qty <= 0 OR v_qty > 50 THEN
      RAISE EXCEPTION 'Invalid item quantity.';
    END IF;

    SELECT * INTO v_menu_item
    FROM public.menu_items
    WHERE id = (v_item->>'menu_item_id')::uuid
      AND restaurant_id = v_restaurant.id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'One of the menu items no longer exists.';
    END IF;

    IF NOT v_menu_item.is_available THEN
      RAISE EXCEPTION 'Item "%" is currently unavailable.', v_menu_item.name;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.categories c
      WHERE c.id = v_menu_item.category_id AND c.is_active = true
    ) THEN
      RAISE EXCEPTION 'Category for "%" is currently unavailable.', v_menu_item.name;
    END IF;

    -- Validate selected options against menu_item.options_json
    v_opt_delta := 0;
    v_selected_opts := coalesce(v_item->'selected_options', '[]'::jsonb);
    IF jsonb_typeof(v_selected_opts) = 'array' AND jsonb_array_length(v_selected_opts) > 0 THEN
      FOR v_opt_req IN SELECT * FROM jsonb_array_elements(v_selected_opts)
      LOOP
        v_matched_choice := false;
        FOR v_group IN SELECT * FROM jsonb_array_elements(coalesce(v_menu_item.options_json, '[]'::jsonb))
        LOOP
          IF (v_group->>'id') = (v_opt_req->>'group_id') THEN
            FOR v_choice IN SELECT * FROM jsonb_array_elements(coalesce(v_group->'choices', '[]'::jsonb))
            LOOP
              IF (v_choice->>'id') = (v_opt_req->>'choice_id') THEN
                v_choice_price := greatest(0, coalesce((v_choice->>'price_delta')::numeric(10,2), 0));
                v_opt_delta := v_opt_delta + v_choice_price;
                v_matched_choice := true;
              END IF;
            END LOOP;
          END IF;
        END LOOP;
        IF NOT v_matched_choice THEN
          RAISE EXCEPTION 'Invalid customization option selected for "%".', v_menu_item.name;
        END IF;
      END LOOP;
    END IF;

    -- Validate required option groups are present
    FOR v_group IN SELECT * FROM jsonb_array_elements(coalesce(v_menu_item.options_json, '[]'::jsonb))
    LOOP
      IF coalesce((v_group->>'required')::boolean, false) THEN
        v_matched_choice := false;
        IF jsonb_typeof(v_selected_opts) = 'array' THEN
          FOR v_opt_req IN SELECT * FROM jsonb_array_elements(v_selected_opts)
          LOOP
            IF (v_opt_req->>'group_id') = (v_group->>'id') THEN
              v_matched_choice := true;
            END IF;
          END LOOP;
        END IF;
        IF NOT v_matched_choice THEN
          RAISE EXCEPTION 'Please select a required option for "%" (%).', v_menu_item.name, v_group->>'name';
        END IF;
      END IF;
    END LOOP;

    v_line_total := round((v_menu_item.price + v_opt_delta) * v_qty, 2);
    v_subtotal := v_subtotal + v_line_total;
  END LOOP;

  -- Compute taxes & service charge strictly server-side
  v_tax_amount := round(v_subtotal * (v_settings.tax_percent / 100.0), 2);
  v_service_amount := round(v_subtotal * (v_settings.service_charge_percent / 100.0), 2);
  v_total := round(v_subtotal + v_tax_amount + v_service_amount, 2);

  -- Generate unique order number and tracking code (uses built-in gen_random_uuid so it never fails if pgcrypto lives in another schema)
  v_order_number := 'DF-' || nextval('public.order_number_seq')::text;
  v_tracking_code := v_order_number || '-' || upper(substring(replace(gen_random_uuid()::text, '-', '') FROM 1 FOR 6));

  -- Insert order
  INSERT INTO public.orders (
    restaurant_id,
    order_number,
    tracking_code,
    order_type,
    table_id,
    table_code_snapshot,
    customer_name,
    customer_phone,
    special_instructions,
    payment_method,
    subtotal,
    tax_amount,
    service_charge_amount,
    total_amount,
    status,
    idempotency_key,
    created_at
  ) VALUES (
    v_restaurant.id,
    v_order_number,
    v_tracking_code,
    p_order_type,
    CASE WHEN p_order_type = 'dine_in' THEN v_table.id ELSE NULL END,
    CASE WHEN p_order_type = 'dine_in' THEN v_table.table_code ELSE NULL END,
    v_clean_name,
    v_clean_phone,
    left(NULLIF(trim(coalesce(p_special_instructions, '')), ''), 500),
    'cash',
    v_subtotal,
    v_tax_amount,
    v_service_amount,
    v_total,
    'pending',
    NULLIF(trim(coalesce(p_idempotency_key, '')), ''),
    v_now
  ) RETURNING id INTO v_order_id;

  -- Second pass: insert verified order items
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item->>'quantity')::integer;
    SELECT * INTO v_menu_item
    FROM public.menu_items
    WHERE id = (v_item->>'menu_item_id')::uuid
      AND restaurant_id = v_restaurant.id;

    v_opt_delta := 0;
    v_sanitized_opts := '[]'::jsonb;
    v_selected_opts := coalesce(v_item->'selected_options', '[]'::jsonb);

    IF jsonb_typeof(v_selected_opts) = 'array' AND jsonb_array_length(v_selected_opts) > 0 THEN
      FOR v_opt_req IN SELECT * FROM jsonb_array_elements(v_selected_opts)
      LOOP
        FOR v_group IN SELECT * FROM jsonb_array_elements(coalesce(v_menu_item.options_json, '[]'::jsonb))
        LOOP
          IF (v_group->>'id') = (v_opt_req->>'group_id') THEN
            FOR v_choice IN SELECT * FROM jsonb_array_elements(coalesce(v_group->'choices', '[]'::jsonb))
            LOOP
              IF (v_choice->>'id') = (v_opt_req->>'choice_id') THEN
                v_choice_price := greatest(0, coalesce((v_choice->>'price_delta')::numeric(10,2), 0));
                v_opt_delta := v_opt_delta + v_choice_price;
                v_sanitized_opts := v_sanitized_opts || jsonb_build_object(
                  'group_id', v_group->>'id',
                  'group_name', v_group->>'name',
                  'choice_id', v_choice->>'id',
                  'label', v_choice->>'label',
                  'price_delta', v_choice_price
                );
              END IF;
            END LOOP;
          END IF;
        END LOOP;
      END LOOP;
    END IF;

    v_line_total := round((v_menu_item.price + v_opt_delta) * v_qty, 2);

    INSERT INTO public.order_items (
      order_id,
      menu_item_id,
      item_name_snapshot,
      unit_price_snapshot,
      selected_options_json,
      options_price_delta,
      quantity,
      line_total,
      special_instructions
    ) VALUES (
      v_order_id,
      v_menu_item.id,
      v_menu_item.name,
      v_menu_item.price,
      v_sanitized_opts,
      v_opt_delta,
      v_qty,
      v_line_total,
      left(NULLIF(trim(coalesce(v_item->>'special_instructions', '')), ''), 300)
    );
  END LOOP;

  -- Record initial status history
  INSERT INTO public.order_status_history (order_id, previous_status, new_status, note)
  VALUES (v_order_id, NULL, 'pending', 'Order placed by customer');

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'tracking_code', v_tracking_code,
    'subtotal', v_subtotal,
    'tax_amount', v_tax_amount,
    'service_charge_amount', v_service_amount,
    'total_amount', v_total,
    'status', 'pending',
    'created_at', v_now,
    'duplicate', false
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. SECURE PUBLIC ORDER LOOKUP RPC (Masks customer PII)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_order_by_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_items jsonb;
  v_history jsonb;
  v_clean_code text;
  v_masked_phone text;
BEGIN
  v_clean_code := upper(trim(coalesce(p_code, '')));
  -- Require the complete random tracking_code (e.g. DF-1001-A9B2C3); reject bare sequential order numbers.
  IF v_clean_code !~ '^DF-[0-9]+-[A-F0-9]{6,}$' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE upper(tracking_code) = v_clean_code
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_settings
  FROM public.restaurant_settings
  WHERE restaurant_id = v_order.restaurant_id;

  IF v_order.customer_phone IS NOT NULL AND length(v_order.customer_phone) >= 7 THEN
    v_masked_phone := substring(v_order.customer_phone FROM 1 FOR 4) || '••••' || right(v_order.customer_phone, 3);
  ELSE
    v_masked_phone := NULL;
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', oi.id,
      'item_name_snapshot', oi.item_name_snapshot,
      'unit_price_snapshot', oi.unit_price_snapshot,
      'selected_options_json', oi.selected_options_json,
      'options_price_delta', oi.options_price_delta,
      'quantity', oi.quantity,
      'line_total', oi.line_total,
      'special_instructions', oi.special_instructions
    ) ORDER BY oi.created_at ASC
  ), '[]'::jsonb) INTO v_items
  FROM public.order_items oi
  WHERE oi.order_id = v_order.id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', h.id,
      'previous_status', h.previous_status,
      'new_status', h.new_status,
      'note', h.note,
      'created_at', h.created_at
    ) ORDER BY h.created_at ASC
  ), '[]'::jsonb) INTO v_history
  FROM public.order_status_history h
  WHERE h.order_id = v_order.id;

  RETURN jsonb_build_object(
    'id', v_order.id,
    'order_number', v_order.order_number,
    'tracking_code', v_order.tracking_code,
    'order_type', v_order.order_type,
    'table_code_snapshot', v_order.table_code_snapshot,
    'customer_name', v_order.customer_name,
    'customer_phone_masked', v_masked_phone,
    'special_instructions', v_order.special_instructions,
    'payment_method', v_order.payment_method,
    'subtotal', v_order.subtotal,
    'tax_amount', v_order.tax_amount,
    'service_charge_amount', v_order.service_charge_amount,
    'total_amount', v_order.total_amount,
    'status', v_order.status,
    'created_at', v_order.created_at,
    'updated_at', v_order.updated_at,
    'restaurant_name', coalesce(v_settings.restaurant_name, 'Karachi Foods'),
    'restaurant_phone', v_settings.phone,
    'restaurant_address', v_settings.address,
    'items', v_items,
    'history', v_history
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. STAFF ORDER STATUS UPDATE RPC
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_order_status(
  p_order_id uuid,
  p_new_status text,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_transition_allowed boolean;
  v_clean_note text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: authentication required.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = true
      AND role IN ('super_admin', 'admin', 'staff')
  ) THEN
    RAISE EXCEPTION 'Unauthorized: active staff role required.';
  END IF;

  IF p_new_status NOT IN ('pending', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid order status.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF NOT public.is_active_staff(v_order.restaurant_id) THEN
    RAISE EXCEPTION 'Unauthorized: active staff role required.';
  END IF;

  IF v_order.status = p_new_status THEN
    RETURN jsonb_build_object(
      'order_id', v_order.id,
      'order_number', v_order.order_number,
      'tracking_code', v_order.tracking_code,
      'previous_status', v_order.status,
      'status', v_order.status,
      'changed', false
    );
  END IF;

  -- Enforce the forward order lifecycle; terminal states cannot transition.
  v_transition_allowed := CASE v_order.status
    WHEN 'pending' THEN p_new_status IN ('confirmed', 'cancelled')
    WHEN 'confirmed' THEN p_new_status IN ('preparing', 'cancelled')
    WHEN 'preparing' THEN p_new_status IN ('ready', 'cancelled')
    WHEN 'ready' THEN p_new_status = 'completed'
    ELSE false
  END;

  IF NOT v_transition_allowed THEN
    RAISE EXCEPTION 'Invalid status transition from "%" to "%".', v_order.status, p_new_status;
  END IF;

  v_clean_note := left(NULLIF(trim(coalesce(p_note, '')), ''), 240);

  UPDATE public.orders
  SET status = p_new_status, updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.order_status_history (order_id, previous_status, new_status, changed_by, note)
  VALUES (p_order_id, v_order.status, p_new_status, auth.uid(), v_clean_note);

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'tracking_code', v_order.tracking_code,
    'previous_status', v_order.status,
    'status', p_new_status,
    'changed', true
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 10. SAFE CATEGORY DELETE RPC
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.safe_delete_category(
  p_category_id uuid,
  p_reassign_to uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cat public.categories%ROWTYPE;
  v_item_count integer;
BEGIN
  SELECT * INTO v_cat FROM public.categories WHERE id = p_category_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Category not found.';
  END IF;

  IF NOT public.is_restaurant_admin(v_cat.restaurant_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required.';
  END IF;

  SELECT count(*) INTO v_item_count FROM public.menu_items WHERE category_id = p_category_id;

  IF v_item_count > 0 THEN
    IF p_reassign_to IS NULL OR p_reassign_to = p_category_id THEN
      RAISE EXCEPTION 'This category still contains % menu item(s). Please reassign them before deleting.', v_item_count;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.categories
      WHERE id = p_reassign_to AND restaurant_id = v_cat.restaurant_id
    ) THEN
      RAISE EXCEPTION 'Replacement category does not exist.';
    END IF;

    UPDATE public.menu_items SET category_id = p_reassign_to WHERE category_id = p_category_id;
  END IF;

  DELETE FROM public.categories WHERE id = p_category_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- 11. DASHBOARD STATS RPC
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_dashboard_stats(p_restaurant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_today_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Asia/Karachi') AT TIME ZONE 'Asia/Karachi';
  v_total_orders integer;
  v_today_revenue numeric(12,2);
  v_pending_orders integer;
  v_completed_orders integer;
BEGIN
  IF NOT public.is_active_staff(p_restaurant_id) THEN
    RAISE EXCEPTION 'Unauthorized.';
  END IF;

  SELECT
    count(*),
    coalesce(sum(CASE WHEN created_at >= v_today_start AND status <> 'cancelled' THEN total_amount ELSE 0 END), 0),
    count(*) FILTER (WHERE status IN ('pending', 'confirmed', 'preparing', 'ready')),
    count(*) FILTER (WHERE status = 'completed')
  INTO v_total_orders, v_today_revenue, v_pending_orders, v_completed_orders
  FROM public.orders
  WHERE restaurant_id = p_restaurant_id;

  RETURN jsonb_build_object(
    'total_orders', v_total_orders,
    'today_revenue', v_today_revenue,
    'pending_orders', v_pending_orders,
    'completed_orders', v_completed_orders
  );
END;
$$;

-- Grant explicit schema, table, and RPC privileges (RLS enforces row-level access)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.restaurants, public.restaurant_settings, public.categories, public.menu_items, public.restaurant_tables TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories, public.menu_items, public.restaurant_tables, public.restaurant_settings TO authenticated;
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.orders, public.order_items, public.order_status_history FROM anon, authenticated;
GRANT SELECT ON public.orders, public.order_items, public.order_status_history TO authenticated;

REVOKE EXECUTE ON FUNCTION public.update_order_status(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.safe_delete_category(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_dashboard_stats(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.place_order(text, text, text, text, text, text, text, jsonb, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_order_by_code(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_order_status(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.safe_delete_category(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_stats(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 12. REALTIME PUBLICATION
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'orders'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 13. STORAGE BUCKET FOR MENU & LOGO IMAGES
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'menu-images',
  'menu-images',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS menu_images_public_read ON storage.objects;
CREATE POLICY menu_images_public_read ON storage.objects
  FOR SELECT USING (bucket_id = 'menu-images');

DROP POLICY IF EXISTS menu_images_admin_insert ON storage.objects;
CREATE POLICY menu_images_admin_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'menu-images' AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true AND p.role IN ('super_admin', 'admin')
    )
  );

DROP POLICY IF EXISTS menu_images_admin_update ON storage.objects;
CREATE POLICY menu_images_admin_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'menu-images' AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true AND p.role IN ('super_admin', 'admin')
    )
  );

DROP POLICY IF EXISTS menu_images_admin_delete ON storage.objects;
CREATE POLICY menu_images_admin_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'menu-images' AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true AND p.role IN ('super_admin', 'admin')
    )
  );

-- Refresh PostgREST API schema cache so new tables and RPCs are immediately reachable
NOTIFY pgrst, 'reload schema';

-- -----------------------------------------------------------------------------
-- 14. HOW TO CREATE THE FIRST SUPER ADMIN USER
-- 1. Create a user in Supabase Dashboard -> Authentication -> Users (e.g. admin@karachifoods.pk).
-- 2. Run this SQL (replace the email address with the one you created):
--
-- INSERT INTO public.profiles (id, restaurant_id, full_name, email, role, is_active)
-- SELECT u.id, r.id, 'Karachi Foods Admin', u.email, 'super_admin', true
-- FROM auth.users u
-- CROSS JOIN public.restaurants r
-- WHERE lower(u.email) = lower('admin@karachifoods.pk')
--   AND r.slug = 'karachi-foods'
-- ON CONFLICT (id) DO UPDATE SET role = 'super_admin', is_active = true;
-- -----------------------------------------------------------------------------
