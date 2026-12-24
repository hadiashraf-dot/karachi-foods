-- =============================================================================
-- DINEFLOW PAKISTAN — KARACHI FOODS
-- Non-Destructive Security Hardening Migration
-- Safe to run on an already-running Supabase project (idempotent, no drops of
-- tables or data, no row deletions, preserves Realtime subscriptions).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. PUBLIC ORDER TRACKING HARDENING
-- Require the full random tracking_code (e.g. DF-1001-A9B2C3).
-- Rejects bare sequential order_number lookups (e.g. DF-1001).
-- Preserves masked phone numbers and full item/status history payload.
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_orders_tracking_code_upper
  ON public.orders(upper(tracking_code));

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
-- 2. STAFF ORDER UPDATE HARDENING
-- Remove direct authenticated UPDATE access on public.orders so all status
-- updates must pass through public.update_order_status().
-- Keep SELECT grant and orders_staff_read policy so dashboards and Realtime
-- postgres_changes continue working uninterrupted.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS orders_staff_update ON public.orders;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE
  ON public.orders, public.order_items, public.order_status_history
  FROM anon, authenticated;

GRANT SELECT
  ON public.orders, public.order_items, public.order_status_history
  TO authenticated;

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

  -- Lock the row so concurrent staff taps cannot race or skip a transition.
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

-- Tighten RPC execution grants (explicit least privilege)
REVOKE EXECUTE ON FUNCTION public.update_order_status(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.safe_delete_category(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_dashboard_stats(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_order_by_code(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_order_status(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.safe_delete_category(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_stats(uuid) TO authenticated;

-- Ensure public.orders remains in supabase_realtime publication (idempotent)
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

-- Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';

COMMIT;

-- -----------------------------------------------------------------------------
-- OPTIONAL READ-ONLY VERIFICATION QUERIES (run separately after migration):
--
-- 1. Confirm bare order_number returns NULL:
--    SELECT public.get_order_by_code('DF-1001');
--
-- 2. Confirm orders_staff_update policy is gone (expect only orders_staff_read):
--    SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'orders';
--
-- 3. Confirm authenticated only has SELECT on public.orders:
--    SELECT grantee, privilege_type
--    FROM information_schema.role_table_grants
--    WHERE table_schema = 'public' AND table_name = 'orders'
--      AND grantee IN ('anon', 'authenticated')
--    ORDER BY grantee, privilege_type;
--
-- 4. Confirm public.orders is still in supabase_realtime:
--    SELECT schemaname, tablename FROM pg_publication_tables
--    WHERE pubname = 'supabase_realtime' AND tablename = 'orders';
-- -----------------------------------------------------------------------------
