-- =============================================================================
-- KARACHI FOODS — Standalone Idempotent Call Waiter Fix Migration
-- Safe to run on an existing production Supabase database.
-- Does NOT modify orders, customers, staff accounts, menu items, or settings rows.
--
-- Ensures:
--   1. public.restaurant_settings.waiter_calls_enabled exists (default true)
--   2. public.waiter_calls table exists with required columns & indexes
--   3. Strict RLS policies (active staff read/update only; zero public table access)
--   4. Realtime publication includes public.waiter_calls
--   5. public.request_waiter_call RPC handles case-insensitive table codes &
--      enforces 90s table cooldown + 60s device cooldown
-- =============================================================================

BEGIN;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS waiter_calls_enabled boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.waiter_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  table_id uuid REFERENCES public.restaurant_tables(id) ON DELETE SET NULL,
  table_code_snapshot text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'acknowledged', 'resolved')),
  note text,
  client_fp_hash text,
  acknowledged_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  acknowledged_at timestamptz,
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_waiter_calls_restaurant_status
  ON public.waiter_calls (restaurant_id, status, created_at DESC);

ALTER TABLE public.waiter_calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS waiter_calls_staff_read ON public.waiter_calls;
CREATE POLICY waiter_calls_staff_read ON public.waiter_calls
  FOR SELECT
  TO authenticated
  USING (public.is_active_staff(restaurant_id));

DROP POLICY IF EXISTS waiter_calls_staff_update ON public.waiter_calls;
CREATE POLICY waiter_calls_staff_update ON public.waiter_calls
  FOR UPDATE
  TO authenticated
  USING (public.is_active_staff(restaurant_id))
  WITH CHECK (public.is_active_staff(restaurant_id));

REVOKE ALL ON public.waiter_calls FROM anon, PUBLIC;
GRANT SELECT, UPDATE ON public.waiter_calls TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'waiter_calls'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.waiter_calls;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.request_waiter_call(
  p_restaurant_slug text,
  p_table_code text,
  p_client_fingerprint text DEFAULT NULL,
  p_note text DEFAULT NULL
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
    status,
    note,
    client_fp_hash
  )
  VALUES (
    v_restaurant.id,
    v_table.id,
    v_table.table_code,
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
    'status', v_call.status,
    'created_at', v_call.created_at,
    'cooldown_seconds', 90
  );
END;
$$;

REVOKE ALL ON FUNCTION public.request_waiter_call(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_waiter_call(text, text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
