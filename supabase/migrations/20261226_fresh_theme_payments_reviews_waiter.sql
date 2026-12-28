-- =============================================================================
-- KARACHI FOODS — Hardened Incremental Non-Destructive Migration
-- Features: Online Payments (Easypaisa / Bank Transfer) & Verification,
--           Secure Order-Scoped Private Payment Receipt Storage,
--           Customer Reviews & Google Review URL, Reconciled Waiter Calls,
--           +92 E.164 Phone Normalization, Database-Level Idempotency,
--           and Extended Admin Settings.
--
-- IMPORTANT:
--   - Designed to be safe and idempotent on an existing production Supabase DB.
--   - Does NOT drop tables, truncate data, delete rows, or silently rewrite
--     existing payment/order records. If incompatible legacy values or duplicate
--     idempotency keys exist, this migration stops with a clear diagnostic error.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. PREREQUISITE GUARDS (VERIFY / CREATE MISSING HELPERS & TABLES SAFELY)
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SEQUENCE IF NOT EXISTS public.order_number_seq START 1001;

-- Ensure core prerequisites on existing tables without altering valid data
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS idempotency_key text;

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS tagline text NOT NULL DEFAULT 'Fresh charcoal BBQ, karahi, and tandoor specialties.';

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS accent_color text NOT NULL DEFAULT '#548B55';

ALTER TABLE public.restaurant_settings
  ADD COLUMN IF NOT EXISTS require_table_pin boolean NOT NULL DEFAULT false;

-- Ensure private table verification PIN table exists with admin-only RLS.
-- Removes any legacy general active-staff SELECT policy while preserving all
-- existing PIN rows. Customers verify PINs only inside SECURITY DEFINER place_order().
CREATE TABLE IF NOT EXISTS public.table_verification_secrets (
  restaurant_id uuid PRIMARY KEY REFERENCES public.restaurants(id) ON DELETE CASCADE,
  pin_code text NOT NULL CHECK (length(trim(pin_code)) >= 4 AND length(trim(pin_code)) <= 12),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.table_verification_secrets ENABLE ROW LEVEL SECURITY;

-- Remove general active-staff read policy so only authorized restaurant admins can read PINs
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

-- Ensure private server-side rate-limit table exists (accessed only by SECURITY DEFINER RPCs)
CREATE TABLE IF NOT EXISTS public.order_rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  scope_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_rate_limits_lookup
  ON public.order_rate_limits (restaurant_id, scope_key, created_at DESC);

ALTER TABLE public.order_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_rate_limits FROM PUBLIC, anon, authenticated;

-- Ensure normalize_pk_phone helper exists even if CRM migration has not run yet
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

  -- Strip international prefix 0092 or 92 for Pakistani mobiles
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

-- Fail early with clear diagnostic message if required core schema objects are absent
DO $$
BEGIN
  IF to_regclass('public.restaurants') IS NULL
     OR to_regclass('public.profiles') IS NULL
     OR to_regclass('public.restaurant_settings') IS NULL
     OR to_regclass('public.restaurant_tables') IS NULL
     OR to_regclass('public.categories') IS NULL
     OR to_regclass('public.menu_items') IS NULL
     OR to_regclass('public.orders') IS NULL
     OR to_regclass('public.order_items') IS NULL
     OR to_regclass('public.order_status_history') IS NULL THEN
    RAISE EXCEPTION 'Core DineFlow tables are missing. Apply supabase/schema.sql before running this migration.';
  END IF;

  IF to_regprocedure('public.is_active_staff(uuid)') IS NULL
     OR to_regprocedure('public.is_restaurant_admin(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Required helper functions public.is_active_staff(uuid) and public.is_restaurant_admin(uuid) are missing.';
  END IF;
END;
$$;

-- Tighten get_table_pin RPC (if installed from earlier anti-spam migration) so
-- only authorized restaurant admins can retrieve the dine-in PIN.
-- Preserves existing PIN records and the exact RPC signature/response shape.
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

-- -----------------------------------------------------------------------------
-- 1. EXTEND public.restaurant_settings (NO SECRETS STORED HERE)
-- -----------------------------------------------------------------------------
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

-- Update column default for newly created rows only (does NOT overwrite live rows).
ALTER TABLE public.restaurant_settings
  ALTER COLUMN accent_color SET DEFAULT '#548B55';

-- -----------------------------------------------------------------------------
-- 2. +92 INTERNATIONAL E.164 PHONE NORMALIZATION (COMPATIBLE WITH EXISTING CRM)
-- -----------------------------------------------------------------------------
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

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'customers'
  ) THEN
    ALTER TABLE public.customers
      ADD COLUMN IF NOT EXISTS phone_e164 text;

    UPDATE public.customers
    SET phone_e164 = public.normalize_pk_phone_e164(phone_normalized)
    WHERE phone_e164 IS NULL
      AND public.normalize_pk_phone_e164(phone_normalized) IS NOT NULL;
  END IF;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'customers'
  ) THEN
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
-- 3. ONLINE PAYMENTS, SAFE CHECK CONSTRAINTS & IDEMPOTENCY ON public.orders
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
  v_found_cash boolean;
  v_found_easypaisa boolean;
  v_found_bank boolean;
BEGIN
  -- 1. Inspect existing production rows first; never silently delete or rewrite rows.
  SELECT string_agg(DISTINCT coalesce(quote_literal(payment_method), '<NULL>'), ', ')
  INTO v_bad_methods
  FROM public.orders
  WHERE payment_method IS NULL
     OR payment_method NOT IN ('cash', 'easypaisa', 'bank_transfer');

  IF v_bad_methods IS NOT NULL THEN
    RAISE EXCEPTION
      'Existing public.orders rows contain unsupported payment_method value(s): %. Review and update them explicitly before adding orders_payment_method_check; no rows were modified.',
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

  -- 2. Inspect CHECK constraints mentioning payment_method WITHOUT blindly dropping them.
  --    - Only the exact known legacy cash-only constraint (orders_payment_method_check)
  --      from supabase/schema.sql may be replaced automatically.
  --    - Unrelated custom constraints (e.g. non-empty or cross-column rules) are preserved.
  --    - Unknown/custom constraints that conflict with cash/easypaisa/bank_transfer abort
  --      with a clear diagnostic error instead of being silently dropped.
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

    v_found_cash := v_body ~ '''cash''(?:::text)?';
    v_found_easypaisa := v_body ~ '''easypaisa''(?:::text)?';
    v_found_bank := v_body ~ '''bank_transfer''(?:::text)?';

    v_is_target_allowlist := (
      v_is_single_col
      AND v_body ~ '^\(+\s*payment_method\s*=\s*any\s*\(\s*\(?\s*array\s*\[[^\]]+\]\s*\)?\s*(?:::text\[\])?\s*\)+\s*$'
      AND v_found_cash
      AND v_found_easypaisa
      AND v_found_bank
    );

    IF v_is_target_allowlist THEN
      IF v_con.conname = 'orders_payment_method_check' THEN
        v_has_target_constraint := true;
      ELSE
        -- Custom-named constraint already permits all three methods; preserve it.
        v_has_target_constraint := true;
        RAISE NOTICE 'Preserving existing compatible constraint % on public.orders: %', v_con.conname, v_def;
      END IF;
    ELSIF v_is_known_legacy_cash_only THEN
      v_drop_legacy_name := v_con.conname;
    ELSIF v_is_single_col THEN
      -- Check whether this unknown single-column constraint imposes a conflicting allowlist/ban.
      IF v_body ~ '=\s*any\s*\('
         OR v_body ~ '\bin\s*\('
         OR v_body ~ 'payment_method\s*=\s*'''
         OR v_body ~ 'payment_method\s*(<>|!=)\s*''(cash|easypaisa|bank_transfer)''(?:::text)?' THEN
        RAISE EXCEPTION
          'Unknown CHECK constraint % on public.orders conflicts with allowed payment methods (cash, easypaisa, bank_transfer): %. Review it manually before re-running; no constraints were dropped.',
          v_con.conname, v_def;
      ELSE
        -- Unrelated single-column check (e.g. length/regex/non-blank); preserve untouched.
        RAISE NOTICE 'Preserving unrelated custom constraint % on public.orders: %', v_con.conname, v_def;
      END IF;
    ELSE
      -- Multi-column custom constraint mentioning payment_method.
      IF v_body ~ 'payment_method\s*(<>|!=)\s*''(cash|easypaisa|bank_transfer)''(?:::text)?' THEN
        RAISE EXCEPTION
          'Custom constraint % on public.orders explicitly excludes one of (cash, easypaisa, bank_transfer): %. Review it manually before re-running; no constraints were dropped.',
          v_con.conname, v_def;
      ELSE
        RAISE NOTICE 'Preserving unrelated multi-column constraint % on public.orders: %', v_con.conname, v_def;
      END IF;
    END IF;
  END LOOP;

  -- Drop ONLY the identified known legacy cash-only constraint (if present).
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
  v_existing_def text;
  v_body text;
BEGIN
  SELECT string_agg(DISTINCT coalesce(quote_literal(payment_status), '<NULL>'), ', ')
  INTO v_bad_statuses
  FROM public.orders
  WHERE payment_status IS NULL
     OR payment_status NOT IN ('unpaid', 'pending_verification', 'paid', 'rejected');

  IF v_bad_statuses IS NOT NULL THEN
    RAISE EXCEPTION
      'Existing public.orders rows contain unsupported payment_status value(s): %. Review them explicitly before adding orders_payment_status_check; no rows were modified.',
      v_bad_statuses;
  END IF;

  SELECT pg_get_constraintdef(c.oid)
  INTO v_existing_def
  FROM pg_constraint c
  WHERE c.conrelid = 'public.orders'::regclass
    AND c.contype = 'c'
    AND c.conname = 'orders_payment_status_check';

  IF v_existing_def IS NULL THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_payment_status_check
      CHECK (payment_status IN ('unpaid', 'pending_verification', 'paid', 'rejected'));
  ELSE
    v_body := lower(regexp_replace(regexp_replace(v_existing_def, '^\s*CHECK\s*', '', 'i'), '\s+', ' ', 'g'));
    IF NOT (
      v_body ~ '^\(+\s*payment_status\s*=\s*any\s*\(\s*\(?\s*array\s*\[[^\]]+\]\s*\)?\s*(?:::text\[\])?\s*\)+\s*$'
      AND v_body ~ '''unpaid''(?:::text)?'
      AND v_body ~ '''pending_verification''(?:::text)?'
      AND v_body ~ '''paid''(?:::text)?'
      AND v_body ~ '''rejected''(?:::text)?'
    ) THEN
      RAISE EXCEPTION
        'Existing constraint orders_payment_status_check does not permit all required values (unpaid, pending_verification, paid, rejected): %. Review it manually before re-running; it was not dropped.',
        v_existing_def;
    END IF;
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

-- Database-level idempotency protection for simultaneous duplicate submissions.
-- Inspects existing rows first and aborts loudly if duplicates already exist.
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
      'Duplicate public.orders.idempotency_key values found (%). Resolve duplicates manually before creating idx_orders_restaurant_idempotency_unique; no rows were modified.',
      v_dup_keys;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_restaurant_idempotency_unique
  ON public.orders (restaurant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL AND length(trim(idempotency_key)) > 0;

-- Synchronize public.order_number_seq forward ONLY with the highest existing
-- numeric DF-<digits> order number. Never resets the sequence backwards,
-- never alters existing orders, and prevents duplicate order number collisions.
DO $$
DECLARE
  v_max_order_num bigint;
  v_nonstandard_count bigint;
  v_seq_last bigint;
  v_seq_called boolean;
BEGIN
  -- Briefly block concurrent inserts (reads stay allowed) while measuring max.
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
      'Found % existing order(s) with non-standard order_number format (preserved untouched and excluded from sequence sync).',
      v_nonstandard_count;
  END IF;

  IF v_max_order_num IS NOT NULL THEN
    SELECT last_value, is_called
    INTO v_seq_last, v_seq_called
    FROM public.order_number_seq;

    IF v_max_order_num > v_seq_last
       OR (v_max_order_num = v_seq_last AND NOT coalesce(v_seq_called, false)) THEN
      PERFORM setval('public.order_number_seq', v_max_order_num, true);
      RAISE NOTICE 'Synchronized public.order_number_seq forward to % (next order DF-%).',
        v_max_order_num, v_max_order_num + 1;
    END IF;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. PRIVATE STORAGE BUCKET FOR PAYMENT RECEIPTS (STRICT ORDER & TENANT SCOPING)
-- -----------------------------------------------------------------------------
-- Expected upload path for new receipts:
--   receipts/<restaurant_id_uuid>/<tracking_code>/<filename>.(jpg|jpeg|png|webp)
--
-- Uploads are ONLY permitted when the referenced order already exists for that
-- active restaurant, uses an online payment method, is not paid/completed/cancelled,
-- was created recently (<= 24 hours), and has no receipt attached yet (or its prior
-- payment attempt was rejected).
--
-- Staff SELECT / DELETE access is strictly scoped to active admin/super_admin
-- users belonging to the SAME restaurant (supports both new scoped paths and
-- legacy flat receipts/<filename> paths referenced by public.orders).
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

  -- Block path traversal, backslashes, or leading slashes
  IF p_object_name LIKE '%..%'
     OR p_object_name LIKE '/%'
     OR position('\' IN p_object_name) > 0 THEN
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
     OR position('\' IN p_object_name) > 0 THEN
    RETURN false;
  END IF;

  v_parts := string_to_array(p_object_name, '/');

  -- New scoped path: receipts/<restaurant_id>/<tracking_code>/<filename>
  IF array_length(v_parts, 1) = 4
     AND v_parts[1] = 'receipts'
     AND v_parts[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_restaurant_id := v_parts[2]::uuid;
    RETURN public.is_restaurant_admin(v_restaurant_id);
  END IF;

  -- Legacy flat path fallback: receipts/<filename> (scoped via owning order)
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

-- Remove old unrestricted anonymous upload and cross-tenant admin policies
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
-- 5. CUSTOMER REVIEWS TABLE & SECURE RPCs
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

REVOKE ALL ON public.customer_reviews FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.customer_reviews TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_customer_review(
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
    'created_at', v_review.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_customer_review(text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_customer_review(text, integer, text) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. RECONCILED WAITER CALLS TABLE, REALTIME & ANTI-SPAM RPC
--    Preserves all existing rows, order associations, staff RLS, and Realtime.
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

-- Reconcile columns added by subsequent waiter refinements without dropping data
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

REVOKE ALL ON public.waiter_calls FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.waiter_calls TO authenticated;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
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

-- Drop legacy 4-arg overload so PostgREST exposes one unambiguous function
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

  -- Serialize concurrent requests for the same restaurant/table (and device
  -- fingerprint when provided) using transaction-scoped advisory locks acquired
  -- in ascending key order to prevent deadlocks and bypass of cooldown checks.
  -- Automatically released on COMMIT or ROLLBACK (safe with PgBouncer).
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

  -- Sample wall-clock time AFTER acquiring locks so queued concurrent calls see
  -- the committed request timestamp accurately.
  v_now_ts := clock_timestamp();

  -- Enforce 90-second cooldown per table to prevent duplicate requests
  SELECT max(created_at) INTO v_last_call
  FROM public.waiter_calls
  WHERE restaurant_id = v_restaurant.id
    AND lower(table_code_snapshot) = lower(v_table.table_code)
    AND created_at >= v_now_ts - interval '90 seconds';

  IF v_last_call IS NOT NULL THEN
    v_seconds_left := greatest(1, ceil(90 - extract(epoch from (v_now_ts - v_last_call)))::integer);
    RAISE EXCEPTION 'A waiter has already been notified for this table. Please wait % seconds before calling again.', v_seconds_left;
  END IF;

  -- Enforce 60-second cooldown per device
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
-- 7. ADMIN PAYMENT VERIFICATION & SECURE POST-ORDER PROOF SUBMISSION RPCs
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

  UPDATE public.orders
  SET payment_status = v_clean_decision,
      payment_verified_by = CASE WHEN v_clean_decision IN ('paid', 'rejected') THEN auth.uid() ELSE NULL END,
      payment_verified_at = CASE WHEN v_clean_decision IN ('paid', 'rejected') THEN now() ELSE NULL END,
      payment_rejection_reason = CASE WHEN v_clean_decision = 'rejected' THEN v_clean_note ELSE NULL END,
      updated_at = now()
  WHERE id = v_order.id
  RETURNING * INTO v_order;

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

-- Attaches payment reference and/or a validated, already-uploaded receipt object
-- belonging strictly to receipts/<restaurant_id>/<tracking_code>/<filename>.
CREATE OR REPLACE FUNCTION public.submit_order_payment_details(
  p_tracking_code text,
  p_payment_method text,
  p_payment_reference text DEFAULT NULL,
  p_receipt_path text DEFAULT NULL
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
  v_clean_method text := lower(trim(coalesce(p_payment_method, 'cash')));
  v_clean_ref text := left(NULLIF(trim(coalesce(p_payment_reference, '')), ''), 120);
  v_clean_path text := left(NULLIF(trim(coalesce(p_receipt_path, '')), ''), 300);
  v_path_parts text[];
BEGIN
  IF v_clean_code !~ '^DF-[0-9]+-[A-F0-9]{6,}$' THEN
    RAISE EXCEPTION 'Invalid tracking code.';
  END IF;

  IF v_clean_method NOT IN ('cash', 'easypaisa', 'bank_transfer') THEN
    RAISE EXCEPTION 'Unsupported payment method.';
  END IF;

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
       OR position('\' IN v_clean_path) > 0 THEN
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

  UPDATE public.orders
  SET payment_method = v_clean_method,
      payment_status = CASE WHEN v_clean_method = 'cash' THEN 'unpaid' ELSE 'pending_verification' END,
      payment_reference = CASE WHEN v_clean_method = 'cash' THEN NULL ELSE coalesce(v_clean_ref, payment_reference) END,
      payment_receipt_path = CASE WHEN v_clean_method = 'cash' THEN NULL ELSE coalesce(v_clean_path, payment_receipt_path) END,
      payment_rejection_reason = NULL,
      updated_at = now()
  WHERE id = v_order.id
  RETURNING * INTO v_order;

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
-- 8. UPGRADE place_order RPC (IDEMPOTENT, SERVER-PRICED, SECURE PAYMENT FLOW)
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.place_order(text, text, text, text, text, text, text, jsonb, text);
DROP FUNCTION IF EXISTS public.place_order(text, text, text, text, text, text, text, jsonb, text, text, text);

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
  p_client_fingerprint text DEFAULT NULL,
  p_payment_reference text DEFAULT NULL,
  p_payment_receipt_path text DEFAULT NULL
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
  v_clean_ref text;
  v_clean_receipt text;
  v_idempotency_key text;
  v_initial_payment_status text;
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
        'payment_status', v_existing.payment_status,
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

  v_clean_ref := left(NULLIF(trim(coalesce(p_payment_reference, '')), ''), 120);
  v_clean_receipt := NULLIF(trim(coalesce(p_payment_receipt_path, '')), '');

  -- Receipt uploads must happen AFTER order creation under the verified path:
  -- receipts/<restaurant_id>/<tracking_code>/<filename> via submit_order_payment_details().
  IF v_clean_receipt IS NOT NULL THEN
    RAISE EXCEPTION 'Payment receipt must be uploaded after order creation and attached using the order tracking code.';
  END IF;

  IF v_clean_method IN ('easypaisa', 'bank_transfer') THEN
    v_initial_payment_status := CASE
      WHEN v_clean_ref IS NOT NULL THEN 'pending_verification'
      ELSE 'unpaid'
    END;
  ELSE
    v_clean_ref := NULL;
    v_initial_payment_status := 'unpaid';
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

  v_clean_name := left(coalesce(NULLIF(trim(p_customer_name), ''), 'Guest'), 120);
  -- Accept +923XXXXXXXXX, 923XXXXXXXXX, or 03XXXXXXXXX cleanly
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

  -- Serialize concurrent order submissions against global, table/phone, and device
  -- rate limits using transaction-scoped advisory locks acquired in strict ascending
  -- key order (deadlock-free and automatically released on COMMIT/ROLLBACK).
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

  -- Capture wall-clock timestamp AFTER acquiring locks so queued concurrent orders
  -- accurately count against newly committed rate-limit rows.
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
  v_tracking_code := v_order_number || '-' || upper(substring(replace(gen_random_uuid()::text, '-', '') FROM 1 FOR 6));

  -- Gracefully return the existing order on simultaneous duplicate submissions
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
      payment_reference,
      payment_receipt_path,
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
      v_initial_payment_status,
      v_clean_ref,
      NULL,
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
          'payment_status', v_existing.payment_status,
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
      WHEN v_clean_method = 'easypaisa' AND v_initial_payment_status = 'pending_verification'
        THEN 'Order placed — Easypaisa payment pending verification'
      WHEN v_clean_method = 'easypaisa'
        THEN 'Order placed — awaiting Easypaisa payment proof'
      WHEN v_clean_method = 'bank_transfer' AND v_initial_payment_status = 'pending_verification'
        THEN 'Order placed — Bank transfer pending verification'
      WHEN v_clean_method = 'bank_transfer'
        THEN 'Order placed — awaiting Bank transfer payment proof'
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
    'payment_status', v_initial_payment_status,
    'status', 'pending',
    'created_at', v_now,
    'duplicate', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.place_order(text, text, text, text, text, text, text, jsonb, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_order(text, text, text, text, text, text, text, jsonb, text, text, text, text, text) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 9. UPGRADE get_order_by_code (MINIMIZED PUBLIC DATA EXPOSURE)
--    Keeps customer phone masked, exposes waiter_calls_enabled & review info,
--    and NEVER exposes payment_reference, payment_rejection_reason, or
--    payment_receipt_path publicly.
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

NOTIFY pgrst, 'reload schema';

COMMIT;
