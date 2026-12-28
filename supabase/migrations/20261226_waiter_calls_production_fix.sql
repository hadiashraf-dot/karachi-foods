-- =============================================================================
-- KARACHI FOODS — Dedicated Production-Safe Call Waiter Migration
-- File: supabase/migrations/20261226_waiter_calls_production_fix.sql
--
-- Scope: CALL WAITER SYSTEM ONLY.
--   - Does NOT touch payments, billing, customer reviews, CRM, or WhatsApp.
--   - Does NOT delete, reset, truncate, or modify existing orders, customers,
--     menu items, staff profiles, or existing restaurant_settings rows.
--
-- Safe & Idempotent:
--   - Wrapped in a single transaction (BEGIN ... COMMIT).
--   - Verifies prerequisite tables/functions/extensions before making changes.
--   - Safely creates public.waiter_calls (or adds missing columns if an older
--     table already exists without them).
--   - Enforces strict RLS + column-level UPDATE grants + BEFORE UPDATE trigger
--     so anonymous users cannot directly insert/modify waiter requests, and
--     authenticated staff can only transition status and actor/timestamp fields.
--   - Replaces any older 4-arg request_waiter_call overload with a hardened
--     6-arg SECURITY DEFINER RPC featuring:
--       * active restaurant & active table validation
--       * strict validation that optional order_id / tracking_code belong to
--         the same restaurant and active dine-in table
--       * SHA-256 client fingerprint hashing
--       * deadlock-safe ascending transaction-scoped advisory locks
--       * 90-second per-table cooldown
--       * 60-second per-device cooldown + 5 requests / 10 min per device cap
--   - Safely adds public.waiter_calls to supabase_realtime publication if missing.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. PREREQUISITE CHECKS (FAIL FAST BEFORE ANY CHANGES)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_missing text[] := ARRAY[]::text[];
BEGIN
  IF to_regclass('public.restaurants') IS NULL THEN v_missing := array_append(v_missing, 'public.restaurants'); END IF;
  IF to_regclass('public.restaurant_settings') IS NULL THEN v_missing := array_append(v_missing, 'public.restaurant_settings'); END IF;
  IF to_regclass('public.restaurant_tables') IS NULL THEN v_missing := array_append(v_missing, 'public.restaurant_tables'); END IF;
  IF to_regclass('public.orders') IS NULL THEN v_missing := array_append(v_missing, 'public.orders'); END IF;

  IF array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'Missing prerequisite table(s): %. Aborting safely without changes.',
      array_to_string(v_missing, ', ');
  END IF;

  IF to_regprocedure('public.is_active_staff(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Required helper function public.is_active_staff(uuid) is missing. Aborting safely.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto') THEN
    RAISE EXCEPTION 'Extension pgcrypto is not installed. Enable pgcrypto in Supabase Extensions before running this migration.';
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. ADDITIVE FEATURE FLAG ON public.restaurant_settings (NO EXISTING ROWS CHANGED)
-- -----------------------------------------------------------------------------
ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS waiter_calls_enabled boolean NOT NULL DEFAULT true;

-- -----------------------------------------------------------------------------
-- 2. CREATE OR SAFELY UPGRADE public.waiter_calls
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.waiter_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  table_id uuid REFERENCES public.restaurant_tables(id) ON DELETE SET NULL,
  table_code_snapshot text NOT NULL,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  order_number text,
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

-- Safely add any missing columns if an older partial waiter_calls table already exists
ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS table_id uuid REFERENCES public.restaurant_tables(id) ON DELETE SET NULL;

ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL;

ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS order_number text;

ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS note text;

ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS client_fp_hash text;

ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS acknowledged_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz;

ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS resolved_at timestamptz;

-- Ensure status CHECK constraint allows ('pending', 'acknowledged', 'resolved')
DO $$
DECLARE
  v_bad_status text;
  v_has_status_check boolean := false;
BEGIN
  SELECT string_agg(DISTINCT coalesce(quote_literal(status), '<NULL>'), ', ')
  INTO v_bad_status
  FROM public.waiter_calls
  WHERE status IS NULL OR status NOT IN ('pending', 'acknowledged', 'resolved');

  IF v_bad_status IS NOT NULL THEN
    RAISE EXCEPTION 'Existing public.waiter_calls rows contain unsupported status value(s): %. Aborting safely.', v_bad_status;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = 'status' AND NOT a.attisdropped
    WHERE c.conrelid = 'public.waiter_calls'::regclass
      AND c.contype = 'c'
      AND a.attnum = ANY(c.conkey)
  ) INTO v_has_status_check;

  IF NOT v_has_status_check THEN
    ALTER TABLE public.waiter_calls
      ADD CONSTRAINT waiter_calls_status_check
      CHECK (status IN ('pending', 'acknowledged', 'resolved'));
  END IF;
END;
$$;

-- Indexes for staff queries, cooldown lookups, and order association
CREATE INDEX IF NOT EXISTS idx_waiter_calls_restaurant_status
  ON public.waiter_calls (restaurant_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_waiter_calls_restaurant_table_created
  ON public.waiter_calls (restaurant_id, lower(table_code_snapshot), created_at DESC);

CREATE INDEX IF NOT EXISTS idx_waiter_calls_restaurant_fp_created
  ON public.waiter_calls (restaurant_id, client_fp_hash, created_at DESC)
  WHERE client_fp_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_waiter_calls_order_id
  ON public.waiter_calls (order_id)
  WHERE order_id IS NOT NULL;

-- Ensure Realtime UPDATE filters on restaurant_id always receive the full row
ALTER TABLE public.waiter_calls REPLICA IDENTITY FULL;

-- -----------------------------------------------------------------------------
-- 3. STRICT RLS, COLUMN-LEVEL GRANTS & IMMUTABILITY/LIFECYCLE TRIGGER
--    - Anonymous users have NO direct SELECT, INSERT, UPDATE, or DELETE access.
--    - Authenticated active staff can ONLY read rows for their restaurant and
--      update (status, acknowledged_by, acknowledged_at, resolved_by, resolved_at).
--    - Direct INSERT / DELETE is blocked for both anon and authenticated;
--      all creations go through public.request_waiter_call().
-- -----------------------------------------------------------------------------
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

-- Remove any overly permissive legacy policies if present
DROP POLICY IF EXISTS waiter_calls_public_insert ON public.waiter_calls;
DROP POLICY IF EXISTS waiter_calls_anon_insert ON public.waiter_calls;
DROP POLICY IF EXISTS waiter_calls_public_read ON public.waiter_calls;

REVOKE ALL ON public.waiter_calls FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.waiter_calls TO authenticated;
GRANT UPDATE (status, acknowledged_by, acknowledged_at, resolved_by, resolved_at)
  ON public.waiter_calls TO authenticated;

CREATE OR REPLACE FUNCTION public.trg_protect_waiter_calls()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id
     OR NEW.table_id IS DISTINCT FROM OLD.table_id
     OR NEW.table_code_snapshot IS DISTINCT FROM OLD.table_code_snapshot
     OR NEW.order_id IS DISTINCT FROM OLD.order_id
     OR NEW.order_number IS DISTINCT FROM OLD.order_number
     OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.client_fp_hash IS DISTINCT FROM OLD.client_fp_hash
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Waiter call identity, table, order, and note fields cannot be modified.';
  END IF;

  -- Enforce forward-only lifecycle: pending -> acknowledged/resolved, acknowledged -> resolved
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'resolved' THEN
      RAISE EXCEPTION 'Resolved waiter calls cannot be reopened.';
    END IF;
    IF OLD.status = 'acknowledged' AND NEW.status = 'pending' THEN
      RAISE EXCEPTION 'Acknowledged waiter calls cannot move back to pending.';
    END IF;
  END IF;

  -- Bind actor fields and timestamps server-side to prevent spoofing
  IF current_user IN ('anon', 'authenticated') THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Unauthorized: authentication required.';
    END IF;

    IF NEW.status = 'acknowledged' AND OLD.status = 'pending' THEN
      NEW.acknowledged_by := auth.uid();
      NEW.acknowledged_at := now();
      NEW.resolved_by := NULL;
      NEW.resolved_at := NULL;
    ELSIF NEW.status = 'resolved' AND OLD.status IN ('pending', 'acknowledged') THEN
      NEW.acknowledged_by := OLD.acknowledged_by;
      NEW.acknowledged_at := OLD.acknowledged_at;
      NEW.resolved_by := auth.uid();
      NEW.resolved_at := now();
    ELSE
      -- Same-status update: preserve original actor/timestamps
      NEW.acknowledged_by := OLD.acknowledged_by;
      NEW.acknowledged_at := OLD.acknowledged_at;
      NEW.resolved_by := OLD.resolved_by;
      NEW.resolved_at := OLD.resolved_at;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_protect_waiter_calls() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_waiter_calls_protect ON public.waiter_calls;
CREATE TRIGGER trg_waiter_calls_protect
  BEFORE UPDATE ON public.waiter_calls
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_protect_waiter_calls();

-- -----------------------------------------------------------------------------
-- 4. SAFELY ENABLE SUPABASE REALTIME FOR public.waiter_calls
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'waiter_calls'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.waiter_calls;
    END IF;
  ELSE
    RAISE NOTICE 'Publication supabase_realtime does not exist in this environment; skipped Realtime registration.';
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. HARDENED 6-ARG SECURITY DEFINER RPC: public.request_waiter_call
--    Removes any older 4-arg overload to prevent PostgREST overload ambiguity.
-- -----------------------------------------------------------------------------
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
SET search_path = public, extensions
AS $$
DECLARE
  v_restaurant public.restaurants%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_table public.restaurant_tables%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_resolved_order_id uuid := NULL;
  v_resolved_order_number text := NULL;
  v_clean_tracking text := upper(trim(coalesce(p_tracking_code, '')));
  v_clean_note text := left(NULLIF(trim(coalesce(p_note, '')), ''), 200);
  v_clean_fp text := left(NULLIF(trim(coalesce(p_client_fingerprint, '')), ''), 128);
  v_fp_hash text := NULL;
  v_table_lock_key bigint;
  v_fp_lock_key bigint := NULL;
  v_now_ts timestamptz;
  v_last_table_call timestamptz;
  v_last_fp_call timestamptz;
  v_recent_fp_count integer := 0;
  v_seconds_left integer;
  v_call public.waiter_calls%ROWTYPE;
BEGIN
  -- 1. Validate active restaurant
  SELECT * INTO v_restaurant
  FROM public.restaurants
  WHERE lower(slug) = lower(trim(coalesce(p_restaurant_slug, '')))
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found or currently inactive.';
  END IF;

  -- 2. Check restaurant waiter-call feature flag
  SELECT * INTO v_settings
  FROM public.restaurant_settings
  WHERE restaurant_id = v_restaurant.id;

  IF NOT coalesce(v_settings.waiter_calls_enabled, true) THEN
    RAISE EXCEPTION 'Waiter calling is currently disabled for this restaurant.';
  END IF;

  -- 3. Validate active dine-in table for this restaurant
  IF trim(coalesce(p_table_code, '')) = '' THEN
    RAISE EXCEPTION 'A valid dine-in table number is required to call a waiter.';
  END IF;

  SELECT * INTO v_table
  FROM public.restaurant_tables
  WHERE restaurant_id = v_restaurant.id
    AND lower(table_code) = lower(trim(p_table_code))
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Table "%" is invalid or inactive. Please scan your table QR code or ask a staff member.', trim(p_table_code);
  END IF;

  -- 4. Strictly validate optional order association belongs to this restaurant & table
  IF v_clean_tracking <> '' THEN
    IF v_clean_tracking !~ '^DF-[0-9]+-[A-F0-9]{6,}$' THEN
      RAISE EXCEPTION 'The provided order tracking code is invalid.';
    END IF;

    SELECT * INTO v_order
    FROM public.orders
    WHERE restaurant_id = v_restaurant.id
      AND upper(tracking_code) = v_clean_tracking
      AND order_type = 'dine_in'
      AND lower(coalesce(table_code_snapshot, '')) = lower(v_table.table_code)
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The referenced order does not belong to Table % at this restaurant.', v_table.table_code;
    END IF;

    IF p_order_id IS NOT NULL AND v_order.id <> p_order_id THEN
      RAISE EXCEPTION 'Order ID and tracking code do not match.';
    END IF;

    v_resolved_order_id := v_order.id;
    v_resolved_order_number := v_order.order_number;
  ELSIF p_order_id IS NOT NULL THEN
    SELECT * INTO v_order
    FROM public.orders
    WHERE id = p_order_id
      AND restaurant_id = v_restaurant.id
      AND order_type = 'dine_in'
      AND lower(coalesce(table_code_snapshot, '')) = lower(v_table.table_code)
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The referenced order does not belong to Table % at this restaurant.', v_table.table_code;
    END IF;

    v_resolved_order_id := v_order.id;
    v_resolved_order_number := v_order.order_number;
  END IF;

  -- 5. Transaction-scoped advisory locks in ascending key order (deadlock-free)
  v_table_lock_key := hashtextextended(
    'waiter_call_table:' || v_restaurant.id::text || ':' || lower(v_table.table_code),
    0
  );

  IF v_clean_fp IS NOT NULL THEN
    v_fp_hash := 'sha256:' || encode(digest(v_clean_fp, 'sha256'), 'hex');
    v_fp_lock_key := hashtextextended(
      'waiter_call_fp:' || v_restaurant.id::text || ':' || v_fp_hash,
      0
    );
  END IF;

  IF v_fp_lock_key IS NOT NULL THEN
    IF v_table_lock_key <= v_fp_lock_key THEN
      PERFORM pg_advisory_xact_lock(v_table_lock_key);
      IF v_fp_lock_key <> v_table_lock_key THEN
        PERFORM pg_advisory_xact_lock(v_fp_lock_key);
      END IF;
    ELSE
      PERFORM pg_advisory_xact_lock(v_fp_lock_key);
      PERFORM pg_advisory_xact_lock(v_table_lock_key);
    END IF;
  ELSE
    PERFORM pg_advisory_xact_lock(v_table_lock_key);
  END IF;

  -- Use clock_timestamp() after acquiring locks so concurrent callers cannot bypass cooldown
  v_now_ts := clock_timestamp();

  -- 6. 90-second per-table cooldown
  SELECT max(created_at) INTO v_last_table_call
  FROM public.waiter_calls
  WHERE restaurant_id = v_restaurant.id
    AND lower(table_code_snapshot) = lower(v_table.table_code)
    AND created_at >= v_now_ts - interval '90 seconds';

  IF v_last_table_call IS NOT NULL THEN
    v_seconds_left := greatest(1, ceil(90 - extract(epoch FROM (v_now_ts - v_last_table_call)))::integer);
    RAISE EXCEPTION 'A waiter has already been notified for Table %. Please wait % seconds before calling again.',
      v_table.table_code, v_seconds_left;
  END IF;

  -- 7. Fingerprint-based rate limiting (60s cooldown + max 5 requests per 10 minutes)
  IF v_fp_hash IS NOT NULL THEN
    SELECT max(created_at) INTO v_last_fp_call
    FROM public.waiter_calls
    WHERE restaurant_id = v_restaurant.id
      AND client_fp_hash = v_fp_hash
      AND created_at >= v_now_ts - interval '60 seconds';

    IF v_last_fp_call IS NOT NULL THEN
      v_seconds_left := greatest(1, ceil(60 - extract(epoch FROM (v_now_ts - v_last_fp_call)))::integer);
      RAISE EXCEPTION 'Please wait % seconds before sending another waiter request.', v_seconds_left;
    END IF;

    SELECT count(*) INTO v_recent_fp_count
    FROM public.waiter_calls
    WHERE restaurant_id = v_restaurant.id
      AND client_fp_hash = v_fp_hash
      AND created_at >= v_now_ts - interval '10 minutes';

    IF v_recent_fp_count >= 5 THEN
      RAISE EXCEPTION 'Too many waiter requests sent from this device recently. Please speak directly with a nearby staff member.';
    END IF;
  END IF;

  -- 8. Persist waiter call
  INSERT INTO public.waiter_calls (
    restaurant_id,
    table_id,
    table_code_snapshot,
    order_id,
    order_number,
    status,
    note,
    client_fp_hash,
    created_at
  )
  VALUES (
    v_restaurant.id,
    v_table.id,
    v_table.table_code,
    v_resolved_order_id,
    v_resolved_order_number,
    'pending',
    v_clean_note,
    v_fp_hash,
    v_now_ts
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
    'note', v_call.note,
    'created_at', v_call.created_at,
    'cooldown_seconds', 90
  );
END;
$$;

REVOKE ALL ON FUNCTION public.request_waiter_call(text, text, text, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_waiter_call(text, text, text, text, uuid, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- =============================================================================
-- POST-RUN READ-ONLY VERIFICATION QUERIES (run separately after COMMIT)
-- =============================================================================
-- 1. Confirm table exists with RLS enabled:
--    SELECT relname, relrowsecurity, relreplident
--    FROM pg_class WHERE relname = 'waiter_calls';
--
-- 2. Confirm only the 6-arg request_waiter_call overload exists:
--    SELECT p.proname, oidvectortypes(p.proargtypes) AS arg_types, p.prosecdef, p.proconfig
--    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname = 'request_waiter_call';
--
-- 3. Confirm PUBLIC has NO execute grant (only anon & authenticated):
--    SELECT routine_name, grantee, privilege_type
--    FROM information_schema.role_routine_grants
--    WHERE routine_schema = 'public' AND routine_name = 'request_waiter_call';
--
-- 4. Confirm column-level UPDATE privileges (only status & actor/timestamp cols):
--    SELECT column_name, grantee, privilege_type
--    FROM information_schema.column_privileges
--    WHERE table_schema = 'public' AND table_name = 'waiter_calls'
--      AND privilege_type = 'UPDATE'
--    ORDER BY column_name, grantee;
--
-- 5. Confirm public.waiter_calls is in supabase_realtime:
--    SELECT pubname, schemaname, tablename
--    FROM pg_publication_tables
--    WHERE pubname = 'supabase_realtime' AND tablename = 'waiter_calls';
-- =============================================================================
