-- =============================================================================
-- KARACHI FOODS — Consolidated Production-Safe Additive Migration (Final Audit)
-- File: supabase/migrations/20261226_production_consolidated_upgrade.sql
--
-- Target State (verified live database baseline):
--   - Existing orders preserved (9 orders; order_number_seq at 1009, is_called=true)
--   - Existing public.customers & marketing opt-in columns preserved
--   - Existing public.table_verification_secrets, public.order_rate_limits,
--     and public.order_status_history preserved
--   - Existing schema.sql, seed.sql, and 20261224_security_hardening.sql are
--     ALREADY applied — DO NOT rerun them
--   - Drops insecure 9-arg place_order overload (confirmed unused in src/)
--   - Retains & hardens 11-arg place_order overload
--
-- Security & Safety Corrections Included:
--   1. Table PIN fail-closed security (place_order rejects dine-in orders if
--      require_table_pin=true and PIN secret is missing, empty, or malformed;
--      set_table_pin & get_table_pin are strictly admin-only and fail-closed)
--   2. Tracking code security (new codes use 20 uppercase hex CSPRNG chars /
--      80 bits via gen_random_bytes(10); legacy 6+ hex codes remain valid;
--      server-side rate limiting added to VOLATILE get_order_by_code with
--      SHA-256 hashed IP/code buckets and zero order detail leakage)
--   3. Waiter Calls column-level privileges + immutability/actor trigger
--      (staff may update ONLY status, acknowledged_by, acknowledged_at,
--      resolved_by, resolved_at; Realtime preserved)
--   4. Customer Reviews column-level privileges + immutability/actor trigger
--      (admins may update ONLY admin_response, responded_by, responded_at;
--      direct edits to rating/feedback/order_id/restaurant_id blocked;
--      update_customer_review hardened with rate limit, 24h edit window, and
--      lock once an admin has responded)
--   5. Payment constraints (inspects EVERY CHECK constraint referencing
--      payment_method or payment_status including custom-named and
--      multi-column constraints; preserves only exact compatible constraints,
--      drops only exact legacy cash-only orders_payment_method_check, and
--      aborts loudly on any unknown/ambiguous/conflicting constraint)
--   6. Immutable public.payment_verifications audit log (append-only via
--      SECURITY DEFINER RPCs + BEFORE UPDATE/DELETE immutability trigger)
--   7. Private order-scoped payment-receipts storage bucket & strict policies
--   8. KDS pending -> preparing transition fix in update_order_status
--   9. Explicit REVOKE ALL FROM PUBLIC on every SECURITY DEFINER function
--  10. Single transaction (BEGIN ... COMMIT): rolls back cleanly on any error
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. PREREQUISITE & SCHEMA-CONFLICT GUARDS
--    Fail fast with a clear diagnostic error before changing anything.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_missing text[] := ARRAY[]::text[];
  v_col_type text;
BEGIN
  IF to_regclass('public.restaurants') IS NULL THEN v_missing := array_append(v_missing, 'public.restaurants'); END IF;
  IF to_regclass('public.profiles') IS NULL THEN v_missing := array_append(v_missing, 'public.profiles'); END IF;
  IF to_regclass('public.restaurant_settings') IS NULL THEN v_missing := array_append(v_missing, 'public.restaurant_settings'); END IF;
  IF to_regclass('public.restaurant_tables') IS NULL THEN v_missing := array_append(v_missing, 'public.restaurant_tables'); END IF;
  IF to_regclass('public.categories') IS NULL THEN v_missing := array_append(v_missing, 'public.categories'); END IF;
  IF to_regclass('public.menu_items') IS NULL THEN v_missing := array_append(v_missing, 'public.menu_items'); END IF;
  IF to_regclass('public.orders') IS NULL THEN v_missing := array_append(v_missing, 'public.orders'); END IF;
  IF to_regclass('public.order_items') IS NULL THEN v_missing := array_append(v_missing, 'public.order_items'); END IF;
  IF to_regclass('public.order_status_history') IS NULL THEN v_missing := array_append(v_missing, 'public.order_status_history'); END IF;
  IF to_regclass('public.table_verification_secrets') IS NULL THEN v_missing := array_append(v_missing, 'public.table_verification_secrets'); END IF;
  IF to_regclass('public.order_rate_limits') IS NULL THEN v_missing := array_append(v_missing, 'public.order_rate_limits'); END IF;
  IF to_regclass('public.order_number_seq') IS NULL THEN v_missing := array_append(v_missing, 'public.order_number_seq'); END IF;

  IF array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'Missing prerequisite database object(s): %. Aborting safely without changes.',
      array_to_string(v_missing, ', ');
  END IF;

  IF to_regprocedure('public.is_active_staff(uuid)') IS NULL
     OR to_regprocedure('public.is_restaurant_admin(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Required helper functions public.is_active_staff(uuid) and public.is_restaurant_admin(uuid) are missing. Aborting safely.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto') THEN
    RAISE EXCEPTION 'Extension pgcrypto is not installed. Enable pgcrypto before running this migration.';
  END IF;

  -- Verify existing orders column types
  SELECT format_type(a.atttypid, a.atttypmod) INTO v_col_type
  FROM pg_attribute a
  WHERE a.attrelid = 'public.orders'::regclass
    AND a.attname = 'payment_method'
    AND NOT a.attisdropped;
  IF v_col_type IS DISTINCT FROM 'text' THEN
    RAISE EXCEPTION 'Unexpected type for public.orders.payment_method: %. Expected text. Aborting safely.', coalesce(v_col_type, '<MISSING>');
  END IF;

  SELECT format_type(a.atttypid, a.atttypmod) INTO v_col_type
  FROM pg_attribute a
  WHERE a.attrelid = 'public.orders'::regclass
    AND a.attname = 'payment_status'
    AND NOT a.attisdropped;
  IF v_col_type IS NOT NULL AND v_col_type <> 'text' THEN
    RAISE EXCEPTION 'Unexpected existing type for public.orders.payment_status: %. Expected text. Aborting safely.', v_col_type;
  END IF;

  -- Abort if any unexpected place_order overload exists (only 9-arg and 11-arg allowed)
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'place_order'
      AND oidvectortypes(p.proargtypes) NOT IN (
        'text, text, text, text, text, text, text, jsonb, text',
        'text, text, text, text, text, text, text, jsonb, text, text, text'
      )
  ) THEN
    RAISE EXCEPTION 'Unexpected public.place_order overload signature detected. Inspect pg_proc before running this migration; aborting safely.';
  END IF;
END;
$$;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS idempotency_key text;

-- -----------------------------------------------------------------------------
-- 1. TABLE VERIFICATION PIN (FAIL-CLOSED, ADMIN-ONLY) & RATE-LIMIT TABLES
--    Preserves all existing PIN rows and rate-limit records.
--    Removes general active-staff SELECT access to table_verification_secrets.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_bad_pin_count integer;
BEGIN
  SELECT count(*) INTO v_bad_pin_count
  FROM public.table_verification_secrets
  WHERE pin_code IS NULL
     OR length(trim(pin_code)) < 4
     OR length(trim(pin_code)) > 12;

  IF v_bad_pin_count > 0 THEN
    RAISE WARNING
      'Found % existing table_verification_secrets row(s) with malformed pin_code (preserved untouched). Dine-in ordering will fail closed while require_table_pin=true until an admin sets a valid 4-12 character PIN.',
      v_bad_pin_count;
  END IF;
END;
$$;

ALTER TABLE public.table_verification_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS table_pin_staff_read ON public.table_verification_secrets;
DROP POLICY IF EXISTS table_pin_admin_write ON public.table_verification_secrets;
DROP POLICY IF EXISTS table_pin_admin_all ON public.table_verification_secrets;

CREATE POLICY table_pin_admin_all ON public.table_verification_secrets
  FOR ALL
  TO authenticated
  USING (public.is_restaurant_admin(restaurant_id))
  WITH CHECK (public.is_restaurant_admin(restaurant_id));

REVOKE ALL ON public.table_verification_secrets FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.table_verification_secrets TO authenticated;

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
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: authentication required.';
  END IF;

  IF NOT public.is_restaurant_admin(p_restaurant_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required.';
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

REVOKE ALL ON FUNCTION public.get_table_pin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_table_pin(uuid) TO authenticated;

-- Fail-closed set_table_pin RPC: admin-only and refuses to enable require_table_pin
-- unless a valid 4-12 character PIN is supplied or already stored.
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
  v_effective_pin text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: authentication required.';
  END IF;

  IF NOT public.is_restaurant_admin(p_restaurant_id) THEN
    RAISE EXCEPTION 'Unauthorized: admin role required.';
  END IF;

  IF v_clean_pin <> '' THEN
    IF length(v_clean_pin) < 4 OR length(v_clean_pin) > 12 THEN
      RAISE EXCEPTION 'Table verification PIN must be 4 to 12 characters.';
    END IF;

    INSERT INTO public.table_verification_secrets (restaurant_id, pin_code, updated_at)
    VALUES (p_restaurant_id, v_clean_pin, now())
    ON CONFLICT (restaurant_id) DO UPDATE
      SET pin_code = EXCLUDED.pin_code,
          updated_at = now();

    v_effective_pin := v_clean_pin;
  ELSE
    SELECT upper(trim(pin_code)) INTO v_effective_pin
    FROM public.table_verification_secrets
    WHERE restaurant_id = p_restaurant_id;
  END IF;

  IF coalesce(p_require, false)
     AND (v_effective_pin IS NULL OR length(v_effective_pin) < 4 OR length(v_effective_pin) > 12) THEN
    RAISE EXCEPTION 'Cannot enable table PIN verification without a valid 4 to 12 character PIN.';
  END IF;

  UPDATE public.restaurant_settings
  SET require_table_pin = coalesce(p_require, false),
      updated_at = now()
  WHERE restaurant_id = p_restaurant_id;

  RETURN jsonb_build_object(
    'require_table_pin', coalesce(p_require, false),
    'pin_code', v_effective_pin
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_table_pin(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_table_pin(uuid, boolean, text) TO authenticated;

-- Private order rate-limit table (SECURITY DEFINER RPC access only)
ALTER TABLE public.order_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_rate_limits FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_order_rate_limits_lookup
  ON public.order_rate_limits (restaurant_id, scope_key, created_at DESC);

-- Dedicated private rate-limit table for public tracking lookups, review edits,
-- and post-order payment proof submissions (stores SHA-256 hashes, never raw IPs).
CREATE TABLE IF NOT EXISTS public.tracking_lookup_rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tracking_lookup_rate_limits_lookup
  ON public.tracking_lookup_rate_limits (bucket_key, created_at DESC);

ALTER TABLE public.tracking_lookup_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tracking_lookup_rate_limits FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. EXTEND public.restaurant_settings (ADDITIVE; EXISTING ROWS UNCHANGED)
-- -----------------------------------------------------------------------------
ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS tagline text NOT NULL DEFAULT 'Fresh charcoal BBQ, karahi, and tandoor specialties.';

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS accent_color text NOT NULL DEFAULT '#548B55';

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS require_table_pin boolean NOT NULL DEFAULT false;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS google_review_url text;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS easypaisa_account_title text;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS easypaisa_account_number text;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS bank_name text;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS bank_account_title text;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS bank_account_number text;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS bank_iban text;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS payment_instructions text
    DEFAULT 'After sending your transfer, enter the transaction/reference ID and upload a screenshot of your receipt. Our team will verify and confirm your payment shortly.';

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS online_payments_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS reviews_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS waiter_calls_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS marketing_consent_label text
    DEFAULT 'Yes, I agree to receive occasional offers, new menu updates, and greetings on WhatsApp from Karachi Foods. You can opt out anytime.';

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS whatsapp_cloud_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS whatsapp_default_template_name text;

ALTER TABLE public.restaurant_settings
  ALTER COLUMN accent_color SET DEFAULT '#548B55';

-- -----------------------------------------------------------------------------
-- 3. PHONE NORMALIZATION & INTERNAL RATE-LIMIT HELPER
--    Preserves all existing customer records and marketing consent values.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_pk_phone(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_digits text;
BEGIN
  IF p_raw IS NULL THEN
    RETURN NULL;
  END IF;
  v_digits := regexp_replace(p_raw, '[^0-9]', '', 'g');
  IF v_digits = '' THEN
    RETURN NULL;
  END IF;

  IF length(v_digits) = 14 AND v_digits LIKE '00923%' THEN
    v_digits := '0' || substr(v_digits, 5);
  ELSIF length(v_digits) = 12 AND v_digits LIKE '923%' THEN
    v_digits := '0' || substr(v_digits, 3);
  ELSIF length(v_digits) = 10 AND v_digits LIKE '3%' THEN
    v_digits := '0' || v_digits;
  END IF;

  IF length(v_digits) < 10 THEN
    RETURN NULL;
  END IF;

  RETURN v_digits;
END;
$$;

CREATE OR REPLACE FUNCTION public.normalize_pk_phone_e164(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_local text;
BEGIN
  v_local := public.normalize_pk_phone(p_raw);
  IF v_local IS NULL THEN
    RETURN NULL;
  END IF;
  IF v_local ~ '^03[0-9]{9}$' THEN
    RETURN '+92' || substr(v_local, 2);
  ELSIF v_local ~ '^923[0-9]{9}$' THEN
    RETURN '+' || v_local;
  END IF;
  RETURN '+' || v_local;
END;
$$;

-- Internal helper: extract and SHA-256 hash the best available client IP header.
-- Never stores raw IP addresses and never fails when called outside PostgREST.
CREATE OR REPLACE FUNCTION public.get_request_ip_hash()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_headers jsonb;
  v_ip text;
BEGIN
  BEGIN
    v_headers := NULLIF(current_setting('request.headers', true), '')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v_headers := NULL;
  END;

  IF v_headers IS NOT NULL THEN
    v_ip := NULLIF(trim(split_part(coalesce(v_headers->>'cf-connecting-ip', ''), ',', 1)), '');
    IF v_ip IS NULL THEN
      v_ip := NULLIF(trim(split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)), '');
    END IF;
    IF v_ip IS NULL THEN
      v_ip := NULLIF(trim(coalesce(v_headers->>'x-real-ip', '')), '');
    END IF;
  END IF;

  v_ip := coalesce(left(v_ip, 64), 'unknown');
  RETURN encode(digest('kf_ip:' || v_ip, 'sha256'), 'hex');
END;
$$;

REVOKE ALL ON FUNCTION public.get_request_ip_hash() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.customers') IS NOT NULL THEN
    ALTER TABLE public.customers
      ADD COLUMN IF NOT EXISTS phone_e164 text;

    UPDATE public.customers
    SET phone_e164 = public.normalize_pk_phone_e164(phone_normalized)
    WHERE phone_e164 IS NULL
      AND public.normalize_pk_phone_e164(phone_normalized) IS NOT NULL;

    CREATE OR REPLACE FUNCTION public.trg_set_customer_phone_e164()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public
    AS $fn$
    BEGIN
      NEW.phone_e164 := public.normalize_pk_phone_e164(NEW.phone_normalized);
      RETURN NEW;
    END;
    $fn$;

    REVOKE ALL ON FUNCTION public.trg_set_customer_phone_e164() FROM PUBLIC, anon;

    DROP TRIGGER IF EXISTS trg_customers_phone_e164 ON public.customers;
    CREATE TRIGGER trg_customers_phone_e164
      BEFORE INSERT OR UPDATE OF phone_normalized ON public.customers
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_set_customer_phone_e164();
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. EXHAUSTIVE PAYMENT CONSTRAINT SAFETY, COLUMNS, IDEMPOTENCY & SEQUENCE
--    - Inspects EVERY CHECK constraint referencing payment_method or
--      payment_status (custom-named AND multi-column included).
--    - Preserves only exact known compatible constraints.
--    - Drops ONLY the exact known legacy cash-only orders_payment_method_check.
--    - Aborts loudly on ANY unknown, ambiguous, or blocking constraint without
--      dropping constraints or altering any existing rows.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_bad_methods text;
  v_pm_attnum smallint;
  v_con record;
  v_def text;
  v_body text;
  v_is_single_col boolean;
  v_is_known_legacy_cash_only boolean;
  v_is_target_allowlist boolean;
  v_has_target_constraint boolean := false;
  v_drop_legacy_name text := NULL;
BEGIN
  SELECT string_agg(DISTINCT coalesce(quote_literal(payment_method), '<NULL>'), ', ')
  INTO v_bad_methods
  FROM public.orders
  WHERE payment_method IS NULL
     OR payment_method NOT IN ('cash', 'easypaisa', 'bank_transfer');

  IF v_bad_methods IS NOT NULL THEN
    RAISE EXCEPTION
      'Existing public.orders rows contain unsupported payment_method value(s): %. Review manually before migrating; no rows were modified.',
      v_bad_methods;
  END IF;

  SELECT a.attnum INTO v_pm_attnum
  FROM pg_attribute a
  WHERE a.attrelid = 'public.orders'::regclass
    AND a.attname = 'payment_method'
    AND NOT a.attisdropped;

  IF v_pm_attnum IS NULL THEN
    RAISE EXCEPTION 'Column public.orders.payment_method is missing.';
  END IF;

  FOR v_con IN
    SELECT c.oid, c.conname, c.conkey
    FROM pg_constraint c
    WHERE c.conrelid = 'public.orders'::regclass
      AND c.contype = 'c'
      AND (
        v_pm_attnum = ANY(c.conkey)
        OR pg_get_constraintdef(c.oid) ILIKE '%payment_method%'
      )
    ORDER BY c.conname
  LOOP
    v_def := pg_get_constraintdef(v_con.oid);
    v_body := lower(regexp_replace(regexp_replace(v_def, '^\s*CHECK\s*', '', 'i'), '\s+', ' ', 'g'));
    v_is_single_col := (v_con.conkey = ARRAY[v_pm_attnum]);

    v_is_known_legacy_cash_only := (
      v_con.conname = 'orders_payment_method_check'
      AND v_is_single_col
      AND (
        v_body ~ '^\(+\s*payment_method\s*=\s*''cash''(?:::text)?\s*\)+\s*$'
        OR v_body ~ '^\(+\s*payment_method\s*=\s*any\s*\(\s*\(?\s*array\s*\[\s*''cash''(?:::text)?\s*\]\s*\)?\s*(?:::text\[\])?\s*\)+\s*$'
      )
    );

    v_is_target_allowlist := (
      v_is_single_col
      AND v_body ~ '^\(+\s*payment_method\s*=\s*any\s*\(\s*\(?\s*array\s*\[[^\]]+\]\s*\)?\s*(?:::text\[\])?\s*\)+\s*$'
      AND v_body ~ '''cash''(?:::text)?'
      AND v_body ~ '''easypaisa''(?:::text)?'
      AND v_body ~ '''bank_transfer''(?:::text)?'
    );

    IF v_is_target_allowlist THEN
      v_has_target_constraint := true;
      IF v_con.conname <> 'orders_payment_method_check' THEN
        RAISE NOTICE 'Preserving compatible constraint % on public.orders: %', v_con.conname, v_def;
      END IF;
    ELSIF v_is_known_legacy_cash_only THEN
      v_drop_legacy_name := v_con.conname;
    ELSE
      -- Fail closed on ANY unknown single-column or multi-column constraint whose
      -- compatibility with ('cash', 'easypaisa', 'bank_transfer') cannot be proven.
      RAISE EXCEPTION
        'Cannot safely verify CHECK constraint % (conkey=%) referencing payment_method on public.orders: %. Review manually before running this migration; no constraints were dropped.',
        v_con.conname, v_con.conkey, v_def;
    END IF;
  END LOOP;

  IF v_drop_legacy_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.orders DROP CONSTRAINT %I', v_drop_legacy_name);
  END IF;

  IF NOT v_has_target_constraint THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_payment_method_check
      CHECK (payment_method IN ('cash', 'easypaisa', 'bank_transfer'));
  END IF;
END;
$$;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';

DO $$
DECLARE
  v_bad_statuses text;
  v_ps_attnum smallint;
  v_con record;
  v_def text;
  v_body text;
  v_is_single_col boolean;
  v_is_target_allowlist boolean;
  v_has_target_constraint boolean := false;
BEGIN
  SELECT string_agg(DISTINCT coalesce(quote_literal(payment_status), '<NULL>'), ', ')
  INTO v_bad_statuses
  FROM public.orders
  WHERE payment_status IS NULL
     OR payment_status NOT IN ('unpaid', 'pending_verification', 'paid', 'rejected');

  IF v_bad_statuses IS NOT NULL THEN
    RAISE EXCEPTION
      'Existing public.orders rows contain unsupported payment_status value(s): %. Aborting safely; no rows were modified.',
      v_bad_statuses;
  END IF;

  SELECT a.attnum INTO v_ps_attnum
  FROM pg_attribute a
  WHERE a.attrelid = 'public.orders'::regclass
    AND a.attname = 'payment_status'
    AND NOT a.attisdropped;

  IF v_ps_attnum IS NULL THEN
    RAISE EXCEPTION 'Column public.orders.payment_status is missing.';
  END IF;

  -- Inspect EVERY CHECK constraint referencing payment_status (custom-named and multi-column)
  FOR v_con IN
    SELECT c.oid, c.conname, c.conkey
    FROM pg_constraint c
    WHERE c.conrelid = 'public.orders'::regclass
      AND c.contype = 'c'
      AND (
        v_ps_attnum = ANY(c.conkey)
        OR pg_get_constraintdef(c.oid) ILIKE '%payment_status%'
      )
    ORDER BY c.conname
  LOOP
    v_def := pg_get_constraintdef(v_con.oid);
    v_body := lower(regexp_replace(regexp_replace(v_def, '^\s*CHECK\s*', '', 'i'), '\s+', ' ', 'g'));
    v_is_single_col := (v_con.conkey = ARRAY[v_ps_attnum]);

    v_is_target_allowlist := (
      v_is_single_col
      AND v_body ~ '^\(+\s*payment_status\s*=\s*any\s*\(\s*\(?\s*array\s*\[[^\]]+\]\s*\)?\s*(?:::text\[\])?\s*\)+\s*$'
      AND v_body ~ '''unpaid''(?:::text)?'
      AND v_body ~ '''pending_verification''(?:::text)?'
      AND v_body ~ '''paid''(?:::text)?'
      AND v_body ~ '''rejected''(?:::text)?'
    );

    IF v_is_target_allowlist THEN
      v_has_target_constraint := true;
      IF v_con.conname <> 'orders_payment_status_check' THEN
        RAISE NOTICE 'Preserving compatible constraint % on public.orders: %', v_con.conname, v_def;
      END IF;
    ELSE
      RAISE EXCEPTION
        'Cannot safely verify CHECK constraint % (conkey=%) referencing payment_status on public.orders: %. Review manually before running this migration; no constraints were dropped.',
        v_con.conname, v_con.conkey, v_def;
    END IF;
  END LOOP;

  IF NOT v_has_target_constraint THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_payment_status_check
      CHECK (payment_status IN ('unpaid', 'pending_verification', 'paid', 'rejected'));
  END IF;
END;
$$;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_reference text;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_receipt_path text;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_verified_at timestamptz;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_rejection_reason text;

CREATE INDEX IF NOT EXISTS idx_orders_payment_status
  ON public.orders (restaurant_id, payment_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_tracking_code_upper
  ON public.orders (upper(tracking_code));

-- Database-level idempotency index (aborts loudly if duplicates exist)
DO $$
DECLARE
  v_dup_keys text;
BEGIN
  SELECT string_agg(quote_literal(idempotency_key), ', ')
  INTO v_dup_keys
  FROM (
    SELECT restaurant_id, idempotency_key
    FROM public.orders
    WHERE idempotency_key IS NOT NULL
      AND length(trim(idempotency_key)) > 0
    GROUP BY restaurant_id, idempotency_key
    HAVING count(*) > 1
    LIMIT 10
  ) d;

  IF v_dup_keys IS NOT NULL THEN
    RAISE EXCEPTION
      'Duplicate public.orders.idempotency_key values found (%). Resolve manually before running this migration.',
      v_dup_keys;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_restaurant_idempotency_unique
  ON public.orders (restaurant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL AND length(trim(idempotency_key)) > 0;

-- Forward-only safety check for public.order_number_seq (never resets backwards).
-- Live baseline: last_value=1009, is_called=true (next DF-1010).
DO $$
DECLARE
  v_max_order_num bigint;
  v_nonstandard_count bigint;
  v_seq_last bigint;
  v_seq_called boolean;
BEGIN
  LOCK TABLE public.orders IN SHARE MODE;

  SELECT max(substring(upper(order_number) FROM '^DF-([0-9]{1,18})$')::bigint)
  INTO v_max_order_num
  FROM public.orders
  WHERE upper(order_number) ~ '^DF-[0-9]{1,18}$';

  SELECT count(*)
  INTO v_nonstandard_count
  FROM public.orders
  WHERE order_number IS NULL
     OR upper(order_number) !~ '^DF-[0-9]{1,18}$';

  IF v_nonstandard_count > 0 THEN
    RAISE NOTICE
      'Found % existing order(s) with non-standard order_number format (preserved untouched and excluded from sequence check).',
      v_nonstandard_count;
  END IF;

  IF v_max_order_num IS NOT NULL THEN
    SELECT last_value, is_called
    INTO v_seq_last, v_seq_called
    FROM public.order_number_seq;

    IF v_max_order_num > v_seq_last
       OR (v_max_order_num = v_seq_last AND NOT coalesce(v_seq_called, false)) THEN
      PERFORM setval('public.order_number_seq', v_max_order_num, true);
      RAISE NOTICE 'Advanced public.order_number_seq forward to % (next DF-%).',
        v_max_order_num, v_max_order_num + 1;
    ELSE
      RAISE NOTICE 'Preserved public.order_number_seq untouched (last_value=%, is_called=%).',
        v_seq_last, v_seq_called;
    END IF;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. IMMUTABLE PAYMENT VERIFICATIONS AUDIT TABLE
--    Append-only via SECURITY DEFINER RPCs; admins have SELECT-only access.
--    BEFORE UPDATE/DELETE trigger enforces immutability even on schema drift.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_number text NOT NULL,
  payment_method text NOT NULL CHECK (payment_method IN ('cash', 'easypaisa', 'bank_transfer')),
  payment_reference text,
  receipt_path text,
  previous_status text NOT NULL CHECK (previous_status IN ('unpaid', 'pending_verification', 'paid', 'rejected')),
  new_status text NOT NULL CHECK (new_status IN ('unpaid', 'pending_verification', 'paid', 'rejected')),
  decision text NOT NULL CHECK (decision IN ('submitted', 'paid', 'rejected', 'unpaid')),
  note text,
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_verifications_restaurant
  ON public.payment_verifications (restaurant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_verifications_order
  ON public.payment_verifications (order_id, created_at DESC);

ALTER TABLE public.payment_verifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_verifications_admin_read ON public.payment_verifications;
CREATE POLICY payment_verifications_admin_read ON public.payment_verifications
  FOR SELECT
  TO authenticated
  USING (public.is_restaurant_admin(restaurant_id));

REVOKE ALL ON public.payment_verifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.payment_verifications TO authenticated;

CREATE OR REPLACE FUNCTION public.trg_payment_verifications_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'payment_verifications audit records are immutable and cannot be modified or deleted.';
END;
$$;

REVOKE ALL ON FUNCTION public.trg_payment_verifications_immutable() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_payment_verifications_no_mutate ON public.payment_verifications;
CREATE TRIGGER trg_payment_verifications_no_mutate
  BEFORE UPDATE OR DELETE ON public.payment_verifications
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_payment_verifications_immutable();

-- -----------------------------------------------------------------------------
-- 6. PRIVATE STORAGE BUCKET FOR PAYMENT RECEIPTS (ORDER & TENANT SCOPED)
--    Upload path: receipts/<restaurant_id>/<tracking_code>/<filename>.(jpg|jpeg|png|webp)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-receipts',
  'payment-receipts',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

CREATE OR REPLACE FUNCTION public.can_upload_payment_receipt(p_object_name text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_parts text[];
  v_restaurant_id uuid;
  v_tracking_code text;
  v_filename text;
BEGIN
  IF p_object_name IS NULL OR length(trim(p_object_name)) = 0 THEN
    RETURN false;
  END IF;

  IF p_object_name LIKE '%..%'
     OR p_object_name LIKE '/%'
     OR position('\' IN p_object_name) > 0
     OR p_object_name ~ '[[:space:][:cntrl:]]' THEN
    RETURN false;
  END IF;

  v_parts := string_to_array(p_object_name, '/');
  IF array_length(v_parts, 1) <> 4 THEN
    RETURN false;
  END IF;

  IF v_parts[1] <> 'receipts' THEN
    RETURN false;
  END IF;

  IF v_parts[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN false;
  END IF;

  -- Accepts both existing 6+ hex codes and new 20-hex codes
  v_tracking_code := upper(v_parts[3]);
  IF v_tracking_code !~ '^DF-[0-9]+-[A-F0-9]{6,}$' THEN
    RETURN false;
  END IF;

  v_filename := v_parts[4];
  IF v_filename !~* '^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(jpg|jpeg|png|webp)$' THEN
    RETURN false;
  END IF;

  v_restaurant_id := v_parts[2]::uuid;

  RETURN EXISTS (
    SELECT 1
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id AND r.is_active = true
    LEFT JOIN public.restaurant_settings rs ON rs.restaurant_id = o.restaurant_id
    WHERE o.restaurant_id = v_restaurant_id
      AND upper(o.tracking_code) = v_tracking_code
      AND o.payment_method IN ('easypaisa', 'bank_transfer')
      AND coalesce(rs.online_payments_enabled, true) = true
      AND o.payment_status IN ('unpaid', 'pending_verification', 'rejected')
      AND o.status NOT IN ('completed', 'cancelled')
      AND o.created_at >= now() - interval '24 hours'
      AND (o.payment_receipt_path IS NULL OR o.payment_status = 'rejected')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.can_upload_payment_receipt(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_upload_payment_receipt(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_admin_access_payment_receipt(p_object_name text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_parts text[];
  v_restaurant_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  IF p_object_name IS NULL OR length(trim(p_object_name)) = 0 THEN
    RETURN false;
  END IF;

  IF p_object_name LIKE '%..%'
     OR p_object_name LIKE '/%'
     OR position('\' IN p_object_name) > 0
     OR p_object_name ~ '[[:space:][:cntrl:]]' THEN
    RETURN false;
  END IF;

  v_parts := string_to_array(p_object_name, '/');

  IF array_length(v_parts, 1) = 4
     AND v_parts[1] = 'receipts'
     AND v_parts[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_restaurant_id := v_parts[2]::uuid;
    RETURN public.is_restaurant_admin(v_restaurant_id);
  END IF;

  IF array_length(v_parts, 1) = 2 AND v_parts[1] = 'receipts' THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.payment_receipt_path = p_object_name
        AND public.is_restaurant_admin(o.restaurant_id)
    );
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.can_admin_access_payment_receipt(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_admin_access_payment_receipt(text) TO authenticated;

DROP POLICY IF EXISTS payment_receipts_public_upload ON storage.objects;
DROP POLICY IF EXISTS payment_receipts_verified_order_upload ON storage.objects;
CREATE POLICY payment_receipts_verified_order_upload ON storage.objects
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    bucket_id = 'payment-receipts'
    AND public.can_upload_payment_receipt(name)
  );

DROP POLICY IF EXISTS payment_receipts_admin_read ON storage.objects;
CREATE POLICY payment_receipts_admin_read ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'payment-receipts'
    AND public.can_admin_access_payment_receipt(name)
  );

DROP POLICY IF EXISTS payment_receipts_admin_delete ON storage.objects;
CREATE POLICY payment_receipts_admin_delete ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'payment-receipts'
    AND public.can_admin_access_payment_receipt(name)
  );

DROP POLICY IF EXISTS payment_receipts_update ON storage.objects;

-- -----------------------------------------------------------------------------
-- 7. CUSTOMER REVIEWS TABLE (COLUMN-SCOPED ADMIN UPDATES + PROTECT TRIGGER)
--    - Admins can update ONLY: admin_response, responded_by, responded_at.
--    - Nobody (staff or admin) can directly mutate rating, feedback, order_id,
--      order_number, customer_name, restaurant_id, or created_at.
--    - update_customer_review RPC is retained for customers fixing their own
--      review within 24 hours BEFORE an admin responds (rate-limited).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  order_number text NOT NULL,
  customer_name text NOT NULL DEFAULT 'Guest',
  rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  feedback text,
  admin_response text,
  responded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customer_reviews_restaurant
  ON public.customer_reviews (restaurant_id, created_at DESC);

ALTER TABLE public.customer_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customer_reviews_staff_read ON public.customer_reviews;
CREATE POLICY customer_reviews_staff_read ON public.customer_reviews
  FOR SELECT
  TO authenticated
  USING (public.is_active_staff(restaurant_id));

DROP POLICY IF EXISTS customer_reviews_admin_respond ON public.customer_reviews;
CREATE POLICY customer_reviews_admin_respond ON public.customer_reviews
  FOR UPDATE
  TO authenticated
  USING (public.is_restaurant_admin(restaurant_id))
  WITH CHECK (public.is_restaurant_admin(restaurant_id));

-- Strict column-level grants: admins can update response columns only
REVOKE ALL ON public.customer_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.customer_reviews TO authenticated;
GRANT UPDATE (admin_response, responded_by, responded_at)
  ON public.customer_reviews TO authenticated;

CREATE OR REPLACE FUNCTION public.trg_protect_customer_reviews()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id
     OR NEW.order_id IS DISTINCT FROM OLD.order_id
     OR NEW.order_number IS DISTINCT FROM OLD.order_number
     OR NEW.customer_name IS DISTINCT FROM OLD.customer_name
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Review identity fields are immutable and cannot be modified.';
  END IF;

  -- Direct authenticated/anon updates cannot modify customer rating or feedback.
  -- Authorized edits run exclusively inside SECURITY DEFINER update_customer_review().
  IF current_user IN ('anon', 'authenticated') THEN
    IF NEW.rating IS DISTINCT FROM OLD.rating
       OR NEW.feedback IS DISTINCT FROM OLD.feedback THEN
      RAISE EXCEPTION 'Staff and administrators cannot modify customer ratings or feedback.';
    END IF;

    -- Prevent impersonating another admin in responded_by
    IF NEW.admin_response IS DISTINCT FROM OLD.admin_response
       OR NEW.responded_by IS DISTINCT FROM OLD.responded_by
       OR NEW.responded_at IS DISTINCT FROM OLD.responded_at THEN
      IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: authentication required.';
      END IF;
      NEW.responded_by := auth.uid();
      NEW.responded_at := coalesce(NEW.responded_at, now());
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_protect_customer_reviews() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_customer_reviews_protect ON public.customer_reviews;
CREATE TRIGGER trg_customer_reviews_protect
  BEFORE UPDATE ON public.customer_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_protect_customer_reviews();

CREATE OR REPLACE FUNCTION public.submit_customer_review(
  p_tracking_code text,
  p_rating integer,
  p_feedback text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_clean_code text := upper(trim(coalesce(p_tracking_code, '')));
  v_clean_feedback text := left(NULLIF(trim(coalesce(p_feedback, '')), ''), 1000);
  v_review public.customer_reviews%ROWTYPE;
  v_ip_hash text;
  v_bucket_ip text;
  v_lock_key bigint;
  v_now_ts timestamptz;
  v_recent integer;
BEGIN
  IF v_clean_code !~ '^DF-[0-9]+-[A-F0-9]{6,}$' THEN
    RAISE EXCEPTION 'Invalid order tracking code.';
  END IF;

  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'Please select a star rating between 1 and 5.';
  END IF;

  -- Lightweight IP rate limit (max 10 submissions/10 min) against probing/spam
  v_ip_hash := public.get_request_ip_hash();
  v_bucket_ip := 'review_sub_ip:' || v_ip_hash;
  v_lock_key := hashtextextended(v_bucket_ip, 0);
  PERFORM pg_advisory_xact_lock(v_lock_key);
  v_now_ts := clock_timestamp();

  DELETE FROM public.tracking_lookup_rate_limits
  WHERE created_at < v_now_ts - interval '15 minutes';

  SELECT count(*) INTO v_recent
  FROM public.tracking_lookup_rate_limits
  WHERE bucket_key = v_bucket_ip
    AND created_at >= v_now_ts - interval '10 minutes';

  IF v_recent >= 10 THEN
    RAISE EXCEPTION 'Too many review submissions. Please wait a few minutes and try again.';
  END IF;

  INSERT INTO public.tracking_lookup_rate_limits (bucket_key, created_at)
  VALUES (v_bucket_ip, v_now_ts);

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
    RAISE EXCEPTION 'Reviews can only be submitted once your order is completed.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.customer_reviews WHERE order_id = v_order.id) THEN
    RAISE EXCEPTION 'A review has already been submitted for this order.';
  END IF;

  BEGIN
    INSERT INTO public.customer_reviews (
      restaurant_id,
      order_id,
      order_number,
      customer_name,
      rating,
      feedback
    )
    VALUES (
      v_order.restaurant_id,
      v_order.id,
      v_order.order_number,
      coalesce(NULLIF(trim(v_order.customer_name), ''), 'Guest'),
      p_rating,
      v_clean_feedback
    )
    RETURNING * INTO v_review;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'A review has already been submitted for this order.';
  END;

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

REVOKE ALL ON FUNCTION public.submit_customer_review(text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_customer_review(text, integer, text) TO anon, authenticated;

-- Retained for customers correcting their own review on TrackOrderPage:
--   - Keyed by secret tracking code (supports existing 6+ hex & new 20-hex codes)
--   - Rate-limited (max 5 edits/min per IP and per code hash)
--   - Allowed ONLY within 24 hours of submission AND before an admin responds
--   - Modifies ONLY rating and feedback (never admin_response/identity fields)
CREATE OR REPLACE FUNCTION public.update_customer_review(
  p_tracking_code text,
  p_rating integer,
  p_feedback text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_clean_code text := upper(trim(coalesce(p_tracking_code, '')));
  v_clean_feedback text := left(NULLIF(trim(coalesce(p_feedback, '')), ''), 1000);
  v_review public.customer_reviews%ROWTYPE;
  v_ip_hash text;
  v_code_hash text;
  v_bucket_ip text;
  v_bucket_code text;
  v_lock_key bigint;
  v_now_ts timestamptz;
  v_recent integer;
BEGIN
  IF v_clean_code !~ '^DF-[0-9]+-[A-F0-9]{6,}$' THEN
    RAISE EXCEPTION 'Invalid order tracking code.';
  END IF;

  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'Please select a star rating between 1 and 5.';
  END IF;

  v_ip_hash := public.get_request_ip_hash();
  v_code_hash := encode(digest('kf_code:' || v_clean_code, 'sha256'), 'hex');
  v_bucket_ip := 'review_upd_ip:' || v_ip_hash;
  v_bucket_code := 'review_upd_code:' || v_code_hash;

  FOR v_lock_key IN
    SELECT DISTINCT k
    FROM unnest(ARRAY[hashtextextended(v_bucket_ip, 0), hashtextextended(v_bucket_code, 0)]) AS k
    ORDER BY k ASC
  LOOP
    PERFORM pg_advisory_xact_lock(v_lock_key);
  END LOOP;

  v_now_ts := clock_timestamp();

  DELETE FROM public.tracking_lookup_rate_limits
  WHERE created_at < v_now_ts - interval '15 minutes';

  SELECT count(*) INTO v_recent
  FROM public.tracking_lookup_rate_limits
  WHERE bucket_key = v_bucket_ip
    AND created_at >= v_now_ts - interval '1 minute';
  IF v_recent >= 5 THEN
    RAISE EXCEPTION 'Too many review update requests. Please wait a minute and try again.';
  END IF;

  SELECT count(*) INTO v_recent
  FROM public.tracking_lookup_rate_limits
  WHERE bucket_key = v_bucket_code
    AND created_at >= v_now_ts - interval '1 minute';
  IF v_recent >= 5 THEN
    RAISE EXCEPTION 'Too many review update requests for this order. Please wait a minute and try again.';
  END IF;

  INSERT INTO public.tracking_lookup_rate_limits (bucket_key, created_at)
  VALUES (v_bucket_ip, v_now_ts), (v_bucket_code, v_now_ts);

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

  SELECT * INTO v_review
  FROM public.customer_reviews
  WHERE order_id = v_order.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existing review found for this order.';
  END IF;

  IF v_review.admin_response IS NOT NULL THEN
    RAISE EXCEPTION 'This review can no longer be edited after the restaurant has responded.';
  END IF;

  IF v_review.created_at < v_now_ts - interval '24 hours' THEN
    RAISE EXCEPTION 'Reviews can only be edited within 24 hours of submission.';
  END IF;

  UPDATE public.customer_reviews
  SET rating = p_rating,
      feedback = v_clean_feedback
  WHERE id = v_review.id
  RETURNING * INTO v_review;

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
-- 8. WAITER CALLS TABLE (COLUMN-SCOPED STAFF UPDATES + PROTECT TRIGGER)
--    - Staff may update ONLY: status, acknowledged_by, acknowledged_at,
--      resolved_by, resolved_at.
--    - restaurant_id, table_id, order_id, order_number, table_code_snapshot,
--      note, client_fp_hash, and created_at are immutable.
--    - Realtime publication preserved.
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

ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL;

ALTER TABLE public.waiter_calls
  ADD COLUMN IF NOT EXISTS order_number text;

CREATE INDEX IF NOT EXISTS idx_waiter_calls_restaurant_status
  ON public.waiter_calls (restaurant_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_waiter_calls_order_id
  ON public.waiter_calls (order_id)
  WHERE order_id IS NOT NULL;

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

-- Strict column-level grants: staff cannot modify identity/metadata columns
REVOKE ALL ON public.waiter_calls FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.waiter_calls TO authenticated;
GRANT UPDATE (status, acknowledged_by, acknowledged_at, resolved_by, resolved_at)
  ON public.waiter_calls TO authenticated;

CREATE OR REPLACE FUNCTION public.trg_protect_waiter_calls()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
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
    RAISE EXCEPTION 'Waiter call identity and metadata fields are immutable.';
  END IF;

  -- Enforce forward status lifecycle: pending -> acknowledged/resolved, acknowledged -> resolved
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'resolved' THEN
      RAISE EXCEPTION 'Resolved waiter calls cannot be reopened.';
    END IF;
    IF OLD.status = 'acknowledged' AND NEW.status = 'pending' THEN
      RAISE EXCEPTION 'Acknowledged waiter calls cannot move back to pending.';
    END IF;
  END IF;

  -- Bind actor fields to authenticated user to prevent spoofing
  IF current_user IN ('anon', 'authenticated') THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Unauthorized: authentication required.';
    END IF;
    IF NEW.status = 'acknowledged' AND OLD.status <> 'acknowledged' THEN
      NEW.acknowledged_by := auth.uid();
      NEW.acknowledged_at := coalesce(NEW.acknowledged_at, now());
    END IF;
    IF NEW.status = 'resolved' AND OLD.status <> 'resolved' THEN
      NEW.resolved_by := auth.uid();
      NEW.resolved_at := coalesce(NEW.resolved_at, now());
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

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'orders'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'waiter_calls'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.waiter_calls;
    END IF;
  END IF;
END;
$$;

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
  v_table_lock_key bigint;
  v_fp_lock_key bigint := NULL;
  v_now_ts timestamptz;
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

  -- Accepts both existing 6+ hex codes and new 20-hex codes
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

  v_table_lock_key := hashtextextended(
    'waiter_call_table:' || v_restaurant.id::text || ':' || lower(v_table.table_code),
    0
  );

  IF p_client_fingerprint IS NOT NULL AND length(trim(p_client_fingerprint)) > 0 THEN
    v_fp_hash := md5(left(trim(p_client_fingerprint), 120));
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

  v_now_ts := clock_timestamp();

  SELECT max(created_at) INTO v_last_call
  FROM public.waiter_calls
  WHERE restaurant_id = v_restaurant.id
    AND lower(table_code_snapshot) = lower(v_table.table_code)
    AND created_at >= v_now_ts - interval '90 seconds';

  IF v_last_call IS NOT NULL THEN
    v_seconds_left := greatest(1, ceil(90 - extract(epoch from (v_now_ts - v_last_call)))::integer);
    RAISE EXCEPTION 'A waiter has already been notified for this table. Please wait % seconds before calling again.', v_seconds_left;
  END IF;

  IF v_fp_hash IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.waiter_calls
      WHERE restaurant_id = v_restaurant.id
        AND client_fp_hash = v_fp_hash
        AND created_at >= v_now_ts - interval '60 seconds'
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
    left(NULLIF(trim(coalesce(p_note, '')), ''), 200),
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
    'created_at', v_call.created_at,
    'cooldown_seconds', 90
  );
END;
$$;

REVOKE ALL ON FUNCTION public.request_waiter_call(text, text, text, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_waiter_call(text, text, text, text, uuid, text) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 9. PAYMENT PROOF SUBMISSION & ADMIN VERIFICATION RPCs (AUDITED)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_order_payment(
  p_order_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_prev_payment_status text;
  v_clean_decision text := lower(trim(coalesce(p_decision, '')));
  v_clean_note text := left(NULLIF(trim(coalesce(p_note, '')), ''), 300);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: authentication required.';
  END IF;

  IF v_clean_decision NOT IN ('paid', 'rejected', 'unpaid') THEN
    RAISE EXCEPTION 'Invalid payment verification decision.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF NOT public.is_restaurant_admin(v_order.restaurant_id) THEN
    RAISE EXCEPTION 'Unauthorized: only restaurant administrators can verify payments.';
  END IF;

  v_prev_payment_status := coalesce(v_order.payment_status, 'unpaid');

  UPDATE public.orders
  SET payment_status = v_clean_decision,
      payment_verified_by = CASE WHEN v_clean_decision IN ('paid', 'rejected') THEN auth.uid() ELSE NULL END,
      payment_verified_at = CASE WHEN v_clean_decision IN ('paid', 'rejected') THEN now() ELSE NULL END,
      payment_rejection_reason = CASE WHEN v_clean_decision = 'rejected' THEN v_clean_note ELSE NULL END,
      updated_at = now()
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  INSERT INTO public.payment_verifications (
    restaurant_id,
    order_id,
    order_number,
    payment_method,
    payment_reference,
    receipt_path,
    previous_status,
    new_status,
    decision,
    note,
    verified_by
  )
  VALUES (
    v_order.restaurant_id,
    v_order.id,
    v_order.order_number,
    v_order.payment_method,
    v_order.payment_reference,
    v_order.payment_receipt_path,
    v_prev_payment_status,
    v_order.payment_status,
    v_clean_decision,
    v_clean_note,
    auth.uid()
  );

  INSERT INTO public.order_status_history (order_id, previous_status, new_status, changed_by, note)
  VALUES (
    v_order.id,
    v_order.status,
    v_order.status,
    auth.uid(),
    CASE
      WHEN v_clean_decision = 'paid' THEN 'Payment verified and marked Paid' || coalesce(': ' || v_clean_note, '')
      WHEN v_clean_decision = 'rejected' THEN 'Payment rejected' || coalesce(': ' || v_clean_note, '')
      ELSE 'Payment status reset to Unpaid'
    END
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'payment_status', v_order.payment_status,
    'payment_verified_at', v_order.payment_verified_at,
    'payment_rejection_reason', v_order.payment_rejection_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_order_payment(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_order_payment(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_order_payment_details(
  p_tracking_code text,
  p_payment_method text,
  p_payment_reference text DEFAULT NULL,
  p_receipt_path text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_prev_payment_status text;
  v_clean_code text := upper(trim(coalesce(p_tracking_code, '')));
  v_clean_method text := lower(trim(coalesce(p_payment_method, 'cash')));
  v_clean_ref text := left(NULLIF(trim(coalesce(p_payment_reference, '')), ''), 120);
  v_clean_path text := left(NULLIF(trim(coalesce(p_receipt_path, '')), ''), 300);
  v_path_parts text[];
  v_ip_hash text;
  v_bucket_ip text;
  v_now_ts timestamptz;
  v_recent integer;
BEGIN
  IF v_clean_code !~ '^DF-[0-9]+-[A-F0-9]{6,}$' THEN
    RAISE EXCEPTION 'Invalid tracking code.';
  END IF;

  IF v_clean_method NOT IN ('cash', 'easypaisa', 'bank_transfer') THEN
    RAISE EXCEPTION 'Unsupported payment method.';
  END IF;

  -- Rate-limit payment-proof submissions (max 15 per 10 min per hashed IP)
  v_ip_hash := public.get_request_ip_hash();
  v_bucket_ip := 'pay_sub_ip:' || v_ip_hash;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_bucket_ip, 0));
  v_now_ts := clock_timestamp();

  DELETE FROM public.tracking_lookup_rate_limits
  WHERE created_at < v_now_ts - interval '15 minutes';

  SELECT count(*) INTO v_recent
  FROM public.tracking_lookup_rate_limits
  WHERE bucket_key = v_bucket_ip
    AND created_at >= v_now_ts - interval '10 minutes';

  IF v_recent >= 15 THEN
    RAISE EXCEPTION 'Too many payment submission attempts. Please wait a few minutes and try again.';
  END IF;

  INSERT INTO public.tracking_lookup_rate_limits (bucket_key, created_at)
  VALUES (v_bucket_ip, v_now_ts);

  SELECT * INTO v_order
  FROM public.orders
  WHERE upper(tracking_code) = v_clean_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF v_order.payment_status = 'paid' THEN
    RAISE EXCEPTION 'Payment has already been verified for this order.';
  END IF;

  IF v_order.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Payment details cannot be updated for a completed or cancelled order.';
  END IF;

  SELECT * INTO v_settings
  FROM public.restaurant_settings
  WHERE restaurant_id = v_order.restaurant_id;

  IF v_clean_method IN ('easypaisa', 'bank_transfer') AND NOT coalesce(v_settings.online_payments_enabled, true) THEN
    RAISE EXCEPTION 'Online payments are currently disabled.';
  END IF;

  IF v_clean_path IS NOT NULL THEN
    IF v_clean_path LIKE '%..%'
       OR v_clean_path LIKE '/%'
       OR position('\' IN v_clean_path) > 0
       OR v_clean_path ~ '[[:space:][:cntrl:]]' THEN
      RAISE EXCEPTION 'Invalid receipt storage path.';
    END IF;

    v_path_parts := string_to_array(v_clean_path, '/');
    IF array_length(v_path_parts, 1) <> 4
       OR v_path_parts[1] <> 'receipts'
       OR lower(v_path_parts[2]) <> lower(v_order.restaurant_id::text)
       OR upper(v_path_parts[3]) <> upper(v_order.tracking_code)
       OR v_path_parts[4] !~* '^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(jpg|jpeg|png|webp)$' THEN
      RAISE EXCEPTION 'Receipt path does not belong to this order.';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM storage.objects so
      WHERE so.bucket_id = 'payment-receipts'
        AND so.name = v_clean_path
    ) THEN
      RAISE EXCEPTION 'Uploaded payment receipt file was not found.';
    END IF;
  END IF;

  IF v_clean_method IN ('easypaisa', 'bank_transfer') AND v_clean_ref IS NULL AND v_clean_path IS NULL THEN
    RAISE EXCEPTION 'Please provide a transaction reference ID or upload a payment screenshot.';
  END IF;

  v_prev_payment_status := coalesce(v_order.payment_status, 'unpaid');

  UPDATE public.orders
  SET payment_method = v_clean_method,
      payment_status = CASE WHEN v_clean_method = 'cash' THEN 'unpaid' ELSE 'pending_verification' END,
      payment_reference = CASE WHEN v_clean_method = 'cash' THEN NULL ELSE coalesce(v_clean_ref, payment_reference) END,
      payment_receipt_path = CASE WHEN v_clean_method = 'cash' THEN NULL ELSE coalesce(v_clean_path, payment_receipt_path) END,
      payment_rejection_reason = NULL,
      updated_at = now()
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  INSERT INTO public.payment_verifications (
    restaurant_id,
    order_id,
    order_number,
    payment_method,
    payment_reference,
    receipt_path,
    previous_status,
    new_status,
    decision,
    note,
    verified_by
  )
  VALUES (
    v_order.restaurant_id,
    v_order.id,
    v_order.order_number,
    v_order.payment_method,
    v_order.payment_reference,
    v_order.payment_receipt_path,
    v_prev_payment_status,
    v_order.payment_status,
    'submitted',
    CASE
      WHEN v_clean_method = 'cash' THEN 'Switched payment method to Cash'
      ELSE 'Customer submitted payment proof for verification'
    END,
    NULL
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'payment_method', v_order.payment_method,
    'payment_status', v_order.payment_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_order_payment_details(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_order_payment_details(text, text, text, text) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 10. KDS STATUS TRANSITION FIX (pending -> preparing allowed directly)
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

REVOKE ALL ON FUNCTION public.update_order_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_order_status(uuid, text, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 11. REMOVE INSECURE 9-ARG place_order; RETAIN & HARDEN 11-ARG OVERLOAD
--     - Fail-closed table PIN check (missing/malformed secret rejects order)
--     - 20 uppercase hex random tracking-code suffix (80 bits CSPRNG entropy)
--     - Deadlock-safe advisory-locked rate limits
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
  v_clean_method text;
  v_idempotency_key text;
  v_scope_key text;
  v_fp_key text := NULL;
  v_global_lock_key bigint;
  v_scope_lock_key bigint := NULL;
  v_fp_lock_key bigint := NULL;
  v_lock_key bigint;
  v_now_ts timestamptz;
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
  SELECT * INTO v_restaurant
  FROM public.restaurants
  WHERE lower(slug) = lower(trim(coalesce(p_restaurant_slug, '')))
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found or currently inactive.';
  END IF;

  v_idempotency_key := NULLIF(trim(coalesce(p_idempotency_key, '')), '');

  IF v_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.orders
    WHERE restaurant_id = v_restaurant.id
      AND idempotency_key = v_idempotency_key
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'restaurant_id', v_existing.restaurant_id,
        'order_id', v_existing.id,
        'order_number', v_existing.order_number,
        'tracking_code', v_existing.tracking_code,
        'subtotal', v_existing.subtotal,
        'tax_amount', v_existing.tax_amount,
        'service_charge_amount', v_existing.service_charge_amount,
        'total_amount', v_existing.total_amount,
        'payment_method', v_existing.payment_method,
        'payment_status', coalesce(v_existing.payment_status, 'unpaid'),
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

  IF p_order_type NOT IN ('dine_in', 'takeaway') THEN
    RAISE EXCEPTION 'Invalid order type.';
  END IF;

  IF p_order_type = 'dine_in' AND NOT v_settings.dine_in_enabled THEN
    RAISE EXCEPTION 'Dine-in ordering is currently disabled.';
  END IF;

  IF p_order_type = 'takeaway' AND NOT v_settings.takeaway_enabled THEN
    RAISE EXCEPTION 'Takeaway ordering is currently disabled.';
  END IF;

  v_clean_method := lower(trim(coalesce(p_payment_method, 'cash')));
  IF v_clean_method NOT IN ('cash', 'easypaisa', 'bank_transfer') THEN
    RAISE EXCEPTION 'Unsupported payment method.';
  END IF;

  IF v_clean_method IN ('easypaisa', 'bank_transfer') AND NOT coalesce(v_settings.online_payments_enabled, true) THEN
    RAISE EXCEPTION 'Online payments are currently disabled. Please pay at the restaurant or choose cash.';
  END IF;

  IF p_order_type = 'dine_in' THEN
    IF p_table_code IS NULL OR length(trim(p_table_code)) = 0 THEN
      RAISE EXCEPTION 'Table number is required for dine-in orders.';
    END IF;
    SELECT * INTO v_table
    FROM public.restaurant_tables
    WHERE restaurant_id = v_restaurant.id
      AND lower(table_code) = lower(trim(p_table_code))
      AND is_active = true
    LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected table is invalid or inactive.';
    END IF;

    -- Fail-closed table PIN enforcement: missing, empty, or malformed secret
    -- MUST reject dine-in orders whenever require_table_pin = true.
    IF coalesce(v_settings.require_table_pin, false) THEN
      v_clean_pin := upper(trim(coalesce(p_table_pin, '')));
      SELECT pin_code INTO v_expected_pin
      FROM public.table_verification_secrets
      WHERE restaurant_id = v_restaurant.id;

      IF NOT FOUND
         OR v_expected_pin IS NULL
         OR length(trim(v_expected_pin)) < 4
         OR length(trim(v_expected_pin)) > 12 THEN
        RAISE EXCEPTION 'Table verification PIN is not configured. Please ask restaurant staff for assistance.';
      END IF;

      IF v_clean_pin = ''
         OR length(v_clean_pin) < 4
         OR length(v_clean_pin) > 12
         OR v_clean_pin <> upper(trim(v_expected_pin)) THEN
        RAISE EXCEPTION 'Invalid table verification PIN. Please ask your server for today''s dine-in PIN.';
      END IF;
    END IF;
  END IF;

  v_clean_name := left(coalesce(NULLIF(trim(p_customer_name), ''), 'Guest'), 120);
  v_clean_phone := public.normalize_pk_phone(p_customer_phone);

  IF p_order_type = 'takeaway' THEN
    IF length(v_clean_name) < 2 OR v_clean_name = 'Guest' THEN
      RAISE EXCEPTION 'Please enter your name for takeaway orders.';
    END IF;
    IF v_clean_phone IS NULL OR v_clean_phone !~ '^03[0-9]{9}$' THEN
      RAISE EXCEPTION 'Please enter a valid Pakistani mobile number (03XXXXXXXXX or +923XXXXXXXXX).';
    END IF;
  ELSIF p_customer_phone IS NOT NULL AND trim(p_customer_phone) <> '' AND (v_clean_phone IS NULL OR v_clean_phone !~ '^03[0-9]{9}$') THEN
    RAISE EXCEPTION 'Invalid Pakistani mobile number format (03XXXXXXXXX or +923XXXXXXXXX).';
  END IF;

  IF p_order_type = 'takeaway' AND v_clean_phone IS NOT NULL THEN
    v_scope_key := 'phone:' || md5(v_clean_phone);
  ELSIF p_order_type = 'dine_in' AND v_table.table_code IS NOT NULL THEN
    v_scope_key := 'table:' || lower(v_table.table_code);
  ELSE
    v_scope_key := NULL;
  END IF;

  IF p_client_fingerprint IS NOT NULL AND length(trim(p_client_fingerprint)) > 0 THEN
    v_fp_key := 'fp:' || md5(left(trim(p_client_fingerprint), 120));
  END IF;

  v_global_lock_key := hashtextextended('place_order_global:' || v_restaurant.id::text, 0);
  IF v_scope_key IS NOT NULL THEN
    v_scope_lock_key := hashtextextended('place_order_scope:' || v_restaurant.id::text || ':' || v_scope_key, 0);
  END IF;
  IF v_fp_key IS NOT NULL THEN
    v_fp_lock_key := hashtextextended('place_order_fp:' || v_restaurant.id::text || ':' || v_fp_key, 0);
  END IF;

  FOR v_lock_key IN
    SELECT DISTINCT k
    FROM unnest(ARRAY[v_global_lock_key, v_scope_lock_key, v_fp_lock_key]) AS k
    WHERE k IS NOT NULL
    ORDER BY k ASC
  LOOP
    PERFORM pg_advisory_xact_lock(v_lock_key);
  END LOOP;

  v_now_ts := clock_timestamp();

  DELETE FROM public.order_rate_limits
  WHERE restaurant_id = v_restaurant.id
    AND created_at < v_now_ts - interval '1 hour';

  SELECT count(*) INTO v_recent_global
  FROM public.order_rate_limits
  WHERE restaurant_id = v_restaurant.id
    AND created_at >= v_now_ts - interval '1 minute';

  IF v_recent_global >= 30 THEN
    RAISE EXCEPTION 'Too many orders are being placed right now. Please wait a moment and try again.';
  END IF;

  IF v_scope_key IS NOT NULL THEN
    SELECT count(*) INTO v_recent_scoped
    FROM public.order_rate_limits
    WHERE restaurant_id = v_restaurant.id
      AND scope_key = v_scope_key
      AND created_at >= v_now_ts - interval '10 minutes';

    IF v_recent_scoped >= 4 THEN
      RAISE EXCEPTION 'Order limit reached for this table/phone. Please wait a few minutes or ask staff for assistance.';
    END IF;
  END IF;

  IF v_fp_key IS NOT NULL THEN
    SELECT count(*) INTO v_recent_scoped
    FROM public.order_rate_limits
    WHERE restaurant_id = v_restaurant.id
      AND scope_key = v_fp_key
      AND created_at >= v_now_ts - interval '10 minutes';

    IF v_recent_scoped >= 4 THEN
      RAISE EXCEPTION 'Too many orders from this device. Please wait a few minutes before placing another order.';
    END IF;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Your cart is empty.';
  END IF;

  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Too many items in a single order.';
  END IF;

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

  v_tax_amount := round(v_subtotal * (coalesce(v_settings.tax_percent, 0) / 100.0), 2);
  v_service_amount := round(v_subtotal * (coalesce(v_settings.service_charge_percent, 0) / 100.0), 2);
  v_total := round(v_subtotal + v_tax_amount + v_service_amount, 2);

  v_order_number := 'DF-' || nextval('public.order_number_seq')::text;
  -- 10 random bytes = 20 uppercase hexadecimal characters (80 bits of CSPRNG entropy)
  v_tracking_code := v_order_number || '-' || upper(encode(gen_random_bytes(10), 'hex'));

  BEGIN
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
      payment_status,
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
      v_clean_method,
      'unpaid',
      v_subtotal,
      v_tax_amount,
      v_service_amount,
      v_total,
      'pending',
      v_idempotency_key,
      v_now
    ) RETURNING id INTO v_order_id;
  EXCEPTION WHEN unique_violation THEN
    IF v_idempotency_key IS NOT NULL THEN
      SELECT * INTO v_existing
      FROM public.orders
      WHERE restaurant_id = v_restaurant.id
        AND idempotency_key = v_idempotency_key
      LIMIT 1;

      IF FOUND THEN
        RETURN jsonb_build_object(
          'restaurant_id', v_existing.restaurant_id,
          'order_id', v_existing.id,
          'order_number', v_existing.order_number,
          'tracking_code', v_existing.tracking_code,
          'subtotal', v_existing.subtotal,
          'tax_amount', v_existing.tax_amount,
          'service_charge_amount', v_existing.service_charge_amount,
          'total_amount', v_existing.total_amount,
          'payment_method', v_existing.payment_method,
          'payment_status', coalesce(v_existing.payment_status, 'unpaid'),
          'status', v_existing.status,
          'created_at', v_existing.created_at,
          'duplicate', true
        );
      END IF;
    END IF;
    RAISE;
  END;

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
  VALUES (
    v_order_id,
    NULL,
    'pending',
    CASE
      WHEN v_clean_method = 'easypaisa' THEN 'Order placed — awaiting Easypaisa payment proof'
      WHEN v_clean_method = 'bank_transfer' THEN 'Order placed — awaiting Bank transfer payment proof'
      ELSE 'Order placed by customer'
    END
  );

  IF v_scope_key IS NOT NULL THEN
    INSERT INTO public.order_rate_limits (restaurant_id, scope_key, created_at)
    VALUES (v_restaurant.id, v_scope_key, v_now_ts);
  END IF;
  IF v_fp_key IS NOT NULL THEN
    INSERT INTO public.order_rate_limits (restaurant_id, scope_key, created_at)
    VALUES (v_restaurant.id, v_fp_key, v_now_ts);
  END IF;

  RETURN jsonb_build_object(
    'restaurant_id', v_restaurant.id,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'tracking_code', v_tracking_code,
    'subtotal', v_subtotal,
    'tax_amount', v_tax_amount,
    'service_charge_amount', v_service_amount,
    'total_amount', v_total,
    'payment_method', v_clean_method,
    'payment_status', 'unpaid',
    'status', 'pending',
    'created_at', v_now,
    'duplicate', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.place_order(text, text, text, text, text, text, text, jsonb, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_order(text, text, text, text, text, text, text, jsonb, text, text, text) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 12. RATE-LIMITED & MINIMIZED get_order_by_code (VOLATILE, NO LEAKAGE)
--     - Changed from STABLE to VOLATILE to record rate-limit hits server-side.
--     - Uses SHA-256 hashed IP & code buckets (never stores raw IP or raw code).
--     - Limits: 120/min global, 20/min & 60/10min per IP, 30/min per code.
--     - Invalid format & missing orders return NULL without leaking details.
--     - Accepts both legacy 6+ hex codes and new 20-hex codes.
--     - Never exposes payment_reference, payment_rejection_reason, or
--       payment_receipt_path publicly.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_order_by_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_settings public.restaurant_settings%ROWTYPE;
  v_items jsonb;
  v_history jsonb;
  v_review jsonb;
  v_clean_code text;
  v_masked_phone text;
  v_ip_hash text;
  v_bucket_global text := 'track_global';
  v_bucket_ip text;
  v_bucket_code text := NULL;
  v_lock_key bigint;
  v_now_ts timestamptz;
  v_recent integer;
BEGIN
  v_clean_code := upper(trim(coalesce(p_code, '')));
  v_ip_hash := public.get_request_ip_hash();
  v_bucket_ip := 'track_ip:' || v_ip_hash;

  IF v_clean_code ~ '^DF-[0-9]+-[A-F0-9]{6,}$' THEN
    v_bucket_code := 'track_code:' || encode(digest('kf_code:' || v_clean_code, 'sha256'), 'hex');
  END IF;

  -- Serialize lookup buckets in ascending key order (deadlock-free)
  FOR v_lock_key IN
    SELECT DISTINCT k
    FROM unnest(ARRAY[
      hashtextextended(v_bucket_global, 0),
      hashtextextended(v_bucket_ip, 0),
      CASE WHEN v_bucket_code IS NOT NULL THEN hashtextextended(v_bucket_code, 0) ELSE NULL END
    ]) AS k
    WHERE k IS NOT NULL
    ORDER BY k ASC
  LOOP
    PERFORM pg_advisory_xact_lock(v_lock_key);
  END LOOP;

  v_now_ts := clock_timestamp();

  DELETE FROM public.tracking_lookup_rate_limits
  WHERE created_at < v_now_ts - interval '15 minutes';

  -- Enforce global ceiling (120/min)
  SELECT count(*) INTO v_recent
  FROM public.tracking_lookup_rate_limits
  WHERE bucket_key = v_bucket_global
    AND created_at >= v_now_ts - interval '1 minute';
  IF v_recent >= 120 THEN
    RAISE EXCEPTION 'Too many order lookup requests right now. Please wait a minute and try again.';
  END IF;

  -- Enforce per-IP ceiling (20/min and 60/10min)
  SELECT count(*) INTO v_recent
  FROM public.tracking_lookup_rate_limits
  WHERE bucket_key = v_bucket_ip
    AND created_at >= v_now_ts - interval '1 minute';
  IF v_recent >= 20 THEN
    RAISE EXCEPTION 'Too many order lookup requests. Please wait a minute and try again.';
  END IF;

  SELECT count(*) INTO v_recent
  FROM public.tracking_lookup_rate_limits
  WHERE bucket_key = v_bucket_ip
    AND created_at >= v_now_ts - interval '10 minutes';
  IF v_recent >= 60 THEN
    RAISE EXCEPTION 'Too many order lookup requests. Please wait a few minutes and try again.';
  END IF;

  -- Enforce per-code ceiling (30/min) when syntactically valid
  IF v_bucket_code IS NOT NULL THEN
    SELECT count(*) INTO v_recent
    FROM public.tracking_lookup_rate_limits
    WHERE bucket_key = v_bucket_code
      AND created_at >= v_now_ts - interval '1 minute';
    IF v_recent >= 30 THEN
      RAISE EXCEPTION 'Too many lookup requests for this order. Please wait a minute and try again.';
    END IF;
  END IF;

  -- Record the attempt BEFORE checking existence (prevents invalid-code oracle)
  INSERT INTO public.tracking_lookup_rate_limits (bucket_key, created_at)
  VALUES (v_bucket_global, v_now_ts), (v_bucket_ip, v_now_ts);

  IF v_bucket_code IS NOT NULL THEN
    INSERT INTO public.tracking_lookup_rate_limits (bucket_key, created_at)
    VALUES (v_bucket_code, v_now_ts);
  ELSE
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

  IF to_regclass('public.customer_reviews') IS NOT NULL THEN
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

REVOKE ALL ON FUNCTION public.get_order_by_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_order_by_code(text) TO anon, authenticated;

DO $$
BEGIN
  IF to_regprocedure('public.record_order_marketing_consent(text, boolean)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.record_order_marketing_consent(text, boolean) FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.record_order_marketing_consent(text, boolean) TO anon, authenticated';
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- =============================================================================
-- PREFLIGHT READ-ONLY QUERIES (run BEFORE migration)
-- =============================================================================
-- 1. Baseline order count & sequence state:
--    SELECT count(*) AS order_count FROM public.orders;
--    SELECT last_value, is_called FROM public.order_number_seq;
--
-- 2. Inspect ALL CHECK constraints referencing payment_method or payment_status:
--    SELECT c.conname, c.conkey, pg_get_constraintdef(c.oid) AS def
--    FROM pg_constraint c
--    WHERE c.conrelid = 'public.orders'::regclass
--      AND c.contype = 'c'
--      AND (pg_get_constraintdef(c.oid) ILIKE '%payment_method%'
--           OR pg_get_constraintdef(c.oid) ILIKE '%payment_status%')
--    ORDER BY c.conname;
--
-- 3. Check existing payment_method values & duplicate idempotency keys:
--    SELECT coalesce(payment_method, '<NULL>') AS payment_method, count(*)
--    FROM public.orders GROUP BY 1 ORDER BY 1;
--    SELECT restaurant_id, idempotency_key, count(*)
--    FROM public.orders
--    WHERE idempotency_key IS NOT NULL AND length(trim(idempotency_key)) > 0
--    GROUP BY 1, 2 HAVING count(*) > 1;
--
-- 4. Check existing place_order overloads:
--    SELECT oidvectortypes(p.proargtypes) AS arg_types, p.prosecdef, p.proconfig
--    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname = 'place_order';
--
-- 5. Check require_table_pin & whether a valid PIN row already exists:
--    SELECT rs.restaurant_id, rs.require_table_pin,
--           (tvs.pin_code IS NOT NULL AND length(trim(tvs.pin_code)) BETWEEN 4 AND 12) AS has_valid_pin
--    FROM public.restaurant_settings rs
--    LEFT JOIN public.table_verification_secrets tvs ON tvs.restaurant_id = rs.restaurant_id;
--
-- =============================================================================
-- POST-MIGRATION READ-ONLY VERIFICATION QUERIES (run AFTER COMMIT)
-- =============================================================================
-- 1. Orders preserved & sequence untouched:
--    SELECT count(*) AS order_count FROM public.orders;
--    SELECT last_value, is_called FROM public.order_number_seq;
--
-- 2. Only hardened 11-arg place_order exists:
--    SELECT oidvectortypes(p.proargtypes) AS arg_types, p.prosecdef, p.proconfig
--    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname = 'place_order';
--
-- 3. Verify PUBLIC has NO execute grant on any SECURITY DEFINER RPC:
--    SELECT routine_name, grantee, privilege_type
--    FROM information_schema.role_routine_grants
--    WHERE routine_schema = 'public'
--      AND routine_name IN (
--        'place_order', 'get_order_by_code', 'get_request_ip_hash',
--        'get_table_pin', 'set_table_pin', 'update_order_status',
--        'submit_customer_review', 'update_customer_review',
--        'request_waiter_call', 'verify_order_payment',
--        'submit_order_payment_details', 'can_upload_payment_receipt',
--        'can_admin_access_payment_receipt'
--      )
--    ORDER BY routine_name, grantee;
--
-- 4. Verify column-level UPDATE privileges on waiter_calls & customer_reviews:
--    SELECT table_name, grantee, column_name, privilege_type
--    FROM information_schema.column_privileges
--    WHERE table_schema = 'public'
--      AND table_name IN ('waiter_calls', 'customer_reviews', 'payment_verifications')
--      AND grantee IN ('anon', 'authenticated')
--      AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE')
--    ORDER BY table_name, grantee, column_name;
--
-- 5. Verify admin-only RLS on table_verification_secrets & payment_verifications:
--    SELECT tablename, policyname, cmd, roles
--    FROM pg_policies
--    WHERE schemaname = 'public'
--      AND tablename IN ('table_verification_secrets', 'payment_verifications', 'waiter_calls', 'customer_reviews')
--    ORDER BY tablename, policyname;
--
-- 6. Verify tracking_lookup_rate_limits is private (no anon/authenticated grants):
--    SELECT grantee, privilege_type FROM information_schema.role_table_grants
--    WHERE table_schema = 'public' AND table_name = 'tracking_lookup_rate_limits'
--      AND grantee IN ('PUBLIC', 'anon', 'authenticated'); -- expect 0 rows
--
-- 7. Verify private payment-receipts bucket & Realtime tables:
--    SELECT id, public, file_size_limit, allowed_mime_types
--    FROM storage.buckets WHERE id = 'payment-receipts';
--    SELECT tablename FROM pg_publication_tables
--    WHERE pubname = 'supabase_realtime' AND tablename IN ('orders', 'waiter_calls');
--
-- 8. Verify get_order_by_code is VOLATILE, hides private payment fields, and
--    rejects bare order numbers:
--    SELECT provolatile FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname = 'get_order_by_code'; -- expect 'v'
--    SELECT public.get_order_by_code('DF-1001'); -- expect NULL
--    SELECT public.get_order_by_code('<real-tracking-code>') ?|
--           ARRAY['payment_reference', 'payment_rejection_reason', 'payment_receipt_path']; -- expect false
-- =============================================================================
