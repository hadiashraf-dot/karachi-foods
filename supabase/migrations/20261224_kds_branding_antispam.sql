-- =============================================================================
-- DINEFLOW PAKISTAN — KARACHI FOODS
-- Non-Destructive Migration: Dynamic Branding, Optional Dine-In Table PIN,
-- and Server-Side Order Rate Limiting
-- Safe to run on an already-running Supabase project (idempotent, preserves all
-- existing tables, orders, categories, menu items, users, and Realtime).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. BRANDING & TABLE-VERIFICATION FLAG ON public.restaurant_settings
-- -----------------------------------------------------------------------------
ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS tagline text NOT NULL DEFAULT 'Fresh charcoal BBQ, karahi, and tandoor specialties.';

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS accent_color text NOT NULL DEFAULT '#D4A24C';

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS require_table_pin boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'restaurant_settings_accent_color_check'
      AND conrelid = 'public.restaurant_settings'::regclass
  ) THEN
    ALTER TABLE public.restaurant_settings
      ADD CONSTRAINT restaurant_settings_accent_color_check
      CHECK (accent_color ~ '^#[0-9A-Fa-f]{6}$');
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. PRIVATE TABLE VERIFICATION PIN STORAGE (NO PUBLIC/ANON READ ACCESS)
-- Keeping the PIN in a separate RLS-protected table ensures anonymous visitors
-- reading public restaurant_settings can never view the dine-in PIN.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.table_verification_secrets (
  restaurant_id uuid PRIMARY KEY REFERENCES public.restaurants(id) ON DELETE CASCADE,
  pin_code text NOT NULL CHECK (length(trim(pin_code)) >= 4 AND length(trim(pin_code)) <= 12),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.table_verification_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS table_pin_staff_read ON public.table_verification_secrets;
CREATE POLICY table_pin_staff_read ON public.table_verification_secrets
  FOR SELECT USING (public.is_active_staff(restaurant_id));

DROP POLICY IF EXISTS table_pin_admin_write ON public.table_verification_secrets;
CREATE POLICY table_pin_admin_write ON public.table_verification_secrets
  FOR ALL USING (public.is_restaurant_admin(restaurant_id))
  WITH CHECK (public.is_restaurant_admin(restaurant_id));

REVOKE ALL ON public.table_verification_secrets FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.table_verification_secrets TO authenticated;

-- Staff-only helper RPCs for reading and updating the restaurant dine-in PIN
CREATE OR REPLACE FUNCTION public.get_table_pin(p_restaurant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_require boolean := false;
  v_pin text := NULL;
BEGIN
  IF NOT public.is_active_staff(p_restaurant_id) THEN
    RAISE EXCEPTION 'Unauthorized: active staff role required.';
  END IF;

  SELECT coalesce(require_table_pin, false) INTO v_require
  FROM public.restaurant_settings
  WHERE restaurant_id = p_restaurant_id;

  SELECT pin_code INTO v_pin
  FROM public.table_verification_secrets
  WHERE restaurant_id = p_restaurant_id;

  RETURN jsonb_build_object(
    'require_table_pin', coalesce(v_require, false),
    'pin_code', v_pin
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_table_pin(
  p_restaurant_id uuid,
  p_require boolean,
  p_pin text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_pin text := upper(trim(coalesce(p_pin, '')));
BEGIN
  IF NOT public.is_restaurant_admin(p_restaurant_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required.';
  END IF;

  IF p_require AND (length(v_clean_pin) < 4 OR length(v_clean_pin) > 12) THEN
    RAISE EXCEPTION 'Table verification PIN must be 4 to 12 characters.';
  END IF;

  IF length(v_clean_pin) >= 4 AND length(v_clean_pin) <= 12 THEN
    INSERT INTO public.table_verification_secrets (restaurant_id, pin_code, updated_at)
    VALUES (p_restaurant_id, v_clean_pin, now())
    ON CONFLICT (restaurant_id) DO UPDATE
      SET pin_code = EXCLUDED.pin_code,
          updated_at = now();
  END IF;

  UPDATE public.restaurant_settings
  SET require_table_pin = coalesce(p_require, false),
      updated_at = now()
  WHERE restaurant_id = p_restaurant_id;

  RETURN jsonb_build_object(
    'require_table_pin', coalesce(p_require, false),
    'pin_code', CASE WHEN length(v_clean_pin) >= 4 THEN v_clean_pin ELSE (
      SELECT pin_code FROM public.table_verification_secrets WHERE restaurant_id = p_restaurant_id
    ) END
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_table_pin(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_table_pin(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_table_pin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_table_pin(uuid, boolean, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. SERVER-SIDE ORDER RATE LIMITING (ANTI-SPAM)
-- Strictly private table accessed only inside SECURITY DEFINER place_order().
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  scope_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_rate_limits_lookup
  ON public.order_rate_limits(restaurant_id, scope_key, created_at DESC);

ALTER TABLE public.order_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_rate_limits FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. UPGRADED place_order RPC WITH TABLE PIN + RATE LIMITING
-- Drops the previous 9-argument signature so PostgREST has a single unambiguous
-- function accepting both legacy 9-argument and new 11-argument calls.
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.place_order(text, text, text, text, text, text, text, jsonb, text);

CREATE OR REPLACE FUNCTION public.place_order(
  p_restaurant_slug text,
  p_order_type text,
  p_table_code text DEFAULT NULL,
  p_customer_name text DEFAULT 'Guest',
  p_customer_phone text DEFAULT NULL,
  p_special_instructions text DEFAULT NULL,
  p_payment_method text DEFAULT 'cash',
  p_items jsonb DEFAULT '[]'::jsonb,
  p_idempotency_key text DEFAULT NULL,
  p_table_pin text DEFAULT NULL,
  p_client_fingerprint text DEFAULT NULL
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
  v_expected_pin text;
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
  v_clean_pin text;
  v_scope_key text;
  v_recent_global integer;
  v_recent_scoped integer;
  v_opt_req jsonb;
  v_group jsonb;
  v_choice jsonb;
  v_matched_choice boolean;
  v_sanitized_opts jsonb;
  v_choice_price numeric(10,2);
  v_now timestamptz := now();
BEGIN
  -- Validate restaurant first so idempotency checks are scoped per restaurant
  SELECT * INTO v_restaurant FROM public.restaurants WHERE slug = p_restaurant_slug AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found or currently inactive.';
  END IF;

  -- Idempotency check to prevent duplicate submissions from rapid taps
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_existing
    FROM public.orders
    WHERE restaurant_id = v_restaurant.id
      AND idempotency_key = trim(p_idempotency_key);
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

  -- Validate table & optional staff-issued dine-in verification PIN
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

    IF coalesce(v_settings.require_table_pin, false) THEN
      v_clean_pin := upper(trim(coalesce(p_table_pin, '')));
      SELECT pin_code INTO v_expected_pin
      FROM public.table_verification_secrets
      WHERE restaurant_id = v_restaurant.id;

      IF v_expected_pin IS NOT NULL AND length(trim(v_expected_pin)) >= 4 THEN
        IF v_clean_pin = '' OR v_clean_pin <> upper(trim(v_expected_pin)) THEN
          RAISE EXCEPTION 'Invalid table verification PIN. Please ask your server for today''s dine-in PIN.';
        END IF;
      END IF;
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

  -- Server-side anti-spam rate limiting (prune records older than 1 hour)
  DELETE FROM public.order_rate_limits WHERE created_at < now() - interval '1 hour';

  SELECT count(*) INTO v_recent_global
  FROM public.order_rate_limits
  WHERE restaurant_id = v_restaurant.id
    AND created_at >= now() - interval '1 minute';

  IF v_recent_global >= 30 THEN
    RAISE EXCEPTION 'Too many orders are being placed right now. Please wait a moment and try again.';
  END IF;

  IF p_order_type = 'takeaway' AND v_clean_phone IS NOT NULL THEN
    v_scope_key := 'phone:' || md5(v_clean_phone);
  ELSIF p_order_type = 'dine_in' AND v_table.table_code IS NOT NULL THEN
    v_scope_key := 'table:' || v_table.table_code;
  ELSE
    v_scope_key := NULL;
  END IF;

  IF v_scope_key IS NOT NULL THEN
    SELECT count(*) INTO v_recent_scoped
    FROM public.order_rate_limits
    WHERE restaurant_id = v_restaurant.id
      AND scope_key = v_scope_key
      AND created_at >= now() - interval '10 minutes';

    IF v_recent_scoped >= 4 THEN
      RAISE EXCEPTION 'Order limit reached for this table/phone. Please wait a few minutes or ask staff for assistance.';
    END IF;
  END IF;

  IF p_client_fingerprint IS NOT NULL AND length(trim(p_client_fingerprint)) > 0 THEN
    SELECT count(*) INTO v_recent_scoped
    FROM public.order_rate_limits
    WHERE restaurant_id = v_restaurant.id
      AND scope_key = 'fp:' || md5(left(trim(p_client_fingerprint), 120))
      AND created_at >= now() - interval '10 minutes';

    IF v_recent_scoped >= 4 THEN
      RAISE EXCEPTION 'Too many orders from this device. Please wait a few minutes before placing another order.';
    END IF;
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

  v_tax_amount := round(v_subtotal * (v_settings.tax_percent / 100.0), 2);
  v_service_amount := round(v_subtotal * (v_settings.service_charge_percent / 100.0), 2);
  v_total := round(v_subtotal + v_tax_amount + v_service_amount, 2);

  -- Readable sequential DF-1001 order number + separate secret random tracking token
  v_order_number := 'DF-' || nextval('public.order_number_seq')::text;
  v_tracking_code := v_order_number || '-' || upper(substring(replace(gen_random_uuid()::text, '-', '') FROM 1 FOR 6));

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

  INSERT INTO public.order_status_history (order_id, previous_status, new_status, note)
  VALUES (v_order_id, NULL, 'pending', 'Order placed by customer');

  -- Record rate-limit hits
  IF v_scope_key IS NOT NULL THEN
    INSERT INTO public.order_rate_limits (restaurant_id, scope_key) VALUES (v_restaurant.id, v_scope_key);
  END IF;
  IF p_client_fingerprint IS NOT NULL AND length(trim(p_client_fingerprint)) > 0 THEN
    INSERT INTO public.order_rate_limits (restaurant_id, scope_key)
    VALUES (v_restaurant.id, 'fp:' || md5(left(trim(p_client_fingerprint), 120)));
  END IF;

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

GRANT EXECUTE ON FUNCTION public.place_order(text, text, text, text, text, text, text, jsonb, text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
