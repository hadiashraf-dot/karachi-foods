-- =============================================================================
-- KARACHI FOODS — Incremental Non-Destructive Refinement Migration
-- Safe to run on an existing production Supabase database (idempotent).
-- Does NOT recreate tables, delete data, or overwrite orders/customers/staff/settings.
--
-- Fixes & Refinements:
--   1. KDS Status Transition Fix: Allows pending -> preparing directly inside
--      public.update_order_status() while keeping confirmed -> preparing,
--      FOR UPDATE locking, strict staff RLS/auth checks, and audit history.
--   2. Waiter Call Order Association: Adds nullable order_id & order_number to
--      public.waiter_calls and extends public.request_waiter_call() to verify
--      and attach the customer's active order when available.
--   3. Authorized Review Edit: Adds public.update_customer_review() keyed by
--      the order's secret tracking_code so customers can edit their own review
--      without creating duplicates.
--   4. Public Order Lookup: Adds waiter_calls_enabled to get_order_by_code().
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. FIX KDS STATUS TRANSITIONS (pending -> preparing allowed directly)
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

  -- Lock row so concurrent staff taps cannot race or corrupt order history.
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF NOT public.is_active_staff(v_order.restaurant_id) THEN
    RAISE EXCEPTION 'Unauthorized: active staff role required.';
  END IF;

  -- Idempotent no-op when already at target status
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

  -- Forward lifecycle: supports BOTH pending -> preparing (3-column KDS)
  -- and pending -> confirmed -> preparing (if confirmation step is used).
  v_transition_allowed := CASE v_order.status
    WHEN 'pending' THEN p_new_status IN ('confirmed', 'preparing', 'cancelled')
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

REVOKE EXECUTE ON FUNCTION public.update_order_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_order_status(uuid, text, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. ASSOCIATE WAITER CALLS WITH ACTIVE DINE-IN ORDER (WHEN AVAILABLE)
-- -----------------------------------------------------------------------------
ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL;

ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS order_number text;

CREATE INDEX IF NOT EXISTS idx_waiter_calls_order_id
  ON public.waiter_calls (order_id)
  WHERE order_id IS NOT NULL;

DROP FUNCTION IF EXISTS public.request_waiter_call(text, text, text, text);

CREATE OR REPLACE FUNCTION public.request_waiter_call(
  p_restaurant_slug text,
  p_table_code text,
  p_client_fingerprint text DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_order_id uuid DEFAULT NULL,
  p_tracking_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_restaurant public.restaurants%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_table public.restaurant_tables%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_resolved_order_id uuid := NULL;
  v_resolved_order_number text := NULL;
  v_fp_hash text;
  v_last_call timestamptz;
  v_seconds_left integer;
  v_call public.waiter_calls%ROWTYPE;
BEGIN
  SELECT * INTO v_restaurant
  FROM public.restaurants
  WHERE lower(slug) = lower(trim(coalesce(p_restaurant_slug, '')))
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found or currently inactive.';
  END IF;

  SELECT * INTO v_settings
  FROM public.restaurant_settings
  WHERE restaurant_id = v_restaurant.id;

  IF NOT coalesce(v_settings.waiter_calls_enabled, true) THEN
    RAISE EXCEPTION 'Waiter calling is currently disabled.';
  END IF;

  SELECT * INTO v_table
  FROM public.restaurant_tables
  WHERE restaurant_id = v_restaurant.id
    AND lower(table_code) = lower(trim(coalesce(p_table_code, '')))
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or inactive table.';
  END IF;

  -- Optionally associate a verified dine-in order matching this restaurant and table
  IF p_tracking_code IS NOT NULL AND upper(trim(p_tracking_code)) ~ '^DF-[0-9]+-[A-F0-9]{6,}$' THEN
    SELECT * INTO v_order
    FROM public.orders
    WHERE restaurant_id = v_restaurant.id
      AND upper(tracking_code) = upper(trim(p_tracking_code))
      AND order_type = 'dine_in'
      AND lower(coalesce(table_code_snapshot, '')) = lower(v_table.table_code)
    LIMIT 1;

    IF FOUND THEN
      v_resolved_order_id := v_order.id;
      v_resolved_order_number := v_order.order_number;
    END IF;
  ELSIF p_order_id IS NOT NULL THEN
    SELECT * INTO v_order
    FROM public.orders
    WHERE id = p_order_id
      AND restaurant_id = v_restaurant.id
      AND order_type = 'dine_in'
      AND lower(coalesce(table_code_snapshot, '')) = lower(v_table.table_code)
    LIMIT 1;

    IF FOUND THEN
      v_resolved_order_id := v_order.id;
      v_resolved_order_number := v_order.order_number;
    END IF;
  END IF;

  -- Enforce 90-second cooldown per table to prevent duplicate requests
  SELECT max(created_at) INTO v_last_call
  FROM public.waiter_calls
  WHERE restaurant_id = v_restaurant.id
    AND lower(table_code_snapshot) = lower(v_table.table_code)
    AND created_at >= now() - interval '90 seconds';

  IF v_last_call IS NOT NULL THEN
    v_seconds_left := greatest(1, ceil(90 - extract(epoch from (now() - v_last_call)))::integer);
    RAISE EXCEPTION 'A waiter has already been notified for this table. Please wait % seconds before calling again.', v_seconds_left;
  END IF;

  -- Enforce 60-second cooldown per device
  IF p_client_fingerprint IS NOT NULL AND length(trim(p_client_fingerprint)) > 0 THEN
    v_fp_hash := md5(left(trim(p_client_fingerprint), 120));
    IF EXISTS (
      SELECT 1 FROM public.waiter_calls
      WHERE restaurant_id = v_restaurant.id
        AND client_fp_hash = v_fp_hash
        AND created_at >= now() - interval '60 seconds'
    ) THEN
      RAISE EXCEPTION 'Please wait a moment before sending another waiter request.';
    END IF;
  END IF;

  INSERT INTO public.waiter_calls (
    restaurant_id,
    table_id,
    table_code_snapshot,
    order_id,
    order_number,
    status,
    note,
    client_fp_hash
  )
  VALUES (
    v_restaurant.id,
    v_table.id,
    v_table.table_code,
    v_resolved_order_id,
    v_resolved_order_number,
    'pending',
    left(NULLIF(trim(coalesce(p_note, '')), ''), 200),
    v_fp_hash
  )
  RETURNING * INTO v_call;

  RETURN jsonb_build_object(
    'id', v_call.id,
    'restaurant_id', v_call.restaurant_id,
    'table_id', v_call.table_id,
    'table_code_snapshot', v_call.table_code_snapshot,
    'order_id', v_call.order_id,
    'order_number', v_call.order_number,
    'status', v_call.status,
    'created_at', v_call.created_at,
    'cooldown_seconds', 90
  );
END;
$$;

REVOKE ALL ON FUNCTION public.request_waiter_call(text, text, text, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_waiter_call(text, text, text, text, uuid, text) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. AUTHORIZED CUSTOMER REVIEW UPDATE RPC (no duplicate reviews allowed)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_customer_review(
  p_tracking_code text,
  p_rating integer,
  p_feedback text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_clean_code text := upper(trim(coalesce(p_tracking_code, '')));
  v_clean_feedback text := left(NULLIF(trim(coalesce(p_feedback, '')), ''), 1000);
  v_review public.customer_reviews%ROWTYPE;
BEGIN
  IF v_clean_code !~ '^DF-[0-9]+-[A-F0-9]{6,}$' THEN
    RAISE EXCEPTION 'Invalid order tracking code.';
  END IF;

  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'Please select a star rating between 1 and 5.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE upper(tracking_code) = v_clean_code
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  SELECT * INTO v_settings
  FROM public.restaurant_settings
  WHERE restaurant_id = v_order.restaurant_id;

  IF NOT coalesce(v_settings.reviews_enabled, true) THEN
    RAISE EXCEPTION 'Customer reviews are currently disabled.';
  END IF;

  IF v_order.status <> 'completed' THEN
    RAISE EXCEPTION 'Reviews can only be updated on completed orders.';
  END IF;

  UPDATE public.customer_reviews
  SET rating = p_rating,
      feedback = v_clean_feedback
  WHERE order_id = v_order.id
  RETURNING * INTO v_review;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existing review found for this order.';
  END IF;

  RETURN jsonb_build_object(
    'id', v_review.id,
    'rating', v_review.rating,
    'feedback', v_review.feedback,
    'admin_response', v_review.admin_response,
    'responded_at', v_review.responded_at,
    'created_at', v_review.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_customer_review(text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_customer_review(text, integer, text) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. EXTEND get_order_by_code WITH waiter_calls_enabled FLAG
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
  v_review jsonb;
  v_clean_code text;
  v_masked_phone text;
BEGIN
  v_clean_code := upper(trim(coalesce(p_code, '')));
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

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'customer_reviews'
  ) THEN
    SELECT jsonb_build_object(
      'id', cr.id,
      'rating', cr.rating,
      'feedback', cr.feedback,
      'admin_response', cr.admin_response,
      'responded_at', cr.responded_at,
      'created_at', cr.created_at
    ) INTO v_review
    FROM public.customer_reviews cr
    WHERE cr.order_id = v_order.id
    LIMIT 1;
  END IF;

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
    'payment_status', coalesce(v_order.payment_status, 'unpaid'),
    'payment_reference', v_order.payment_reference,
    'payment_rejection_reason', v_order.payment_rejection_reason,
    'subtotal', v_order.subtotal,
    'tax_amount', v_order.tax_amount,
    'service_charge_amount', v_order.service_charge_amount,
    'total_amount', v_order.total_amount,
    'status', v_order.status,
    'created_at', v_order.created_at,
    'updated_at', v_order.updated_at,
    'restaurant_name', coalesce(v_settings.restaurant_name, 'Karachi Foods'),
    'restaurant_logo_url', v_settings.logo_url,
    'restaurant_phone', v_settings.phone,
    'restaurant_address', v_settings.address,
    'google_review_url', v_settings.google_review_url,
    'reviews_enabled', coalesce(v_settings.reviews_enabled, true),
    'waiter_calls_enabled', coalesce(v_settings.waiter_calls_enabled, true),
    'review', v_review,
    'items', v_items,
    'history', v_history
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. ENSURE REALTIME PUBLICATION INCLUDES orders AND waiter_calls
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'orders'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'waiter_calls'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'waiter_calls'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.waiter_calls;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
