-- =============================================================================
-- Karachi Foods / DineFlow Pakistan — Customer CRM & WhatsApp Marketing
-- Safe, idempotent, additive migration (zero destructive SQL, zero fake customers)
-- Review carefully before executing manually in Supabase SQL Editor.
-- =============================================================================

BEGIN;

-- 1. Optional marketing opt-in flag on orders (default FALSE; never pre-checked)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS marketing_opt_in boolean NOT NULL DEFAULT false;

-- 2. Normalize Pakistani phone numbers to canonical 03XXXXXXXXX (11 digits)
CREATE OR REPLACE FUNCTION public.normalize_pk_phone(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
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

-- 3. Customers CRM table (admin/super_admin ONLY — protects PII)
CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  phone_normalized text NOT NULL,
  phone_display text NOT NULL,
  full_name text,
  first_order_at timestamptz NOT NULL DEFAULT now(),
  last_order_at timestamptz NOT NULL DEFAULT now(),
  total_orders integer NOT NULL DEFAULT 0,
  total_spent numeric(12,2) NOT NULL DEFAULT 0,
  last_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  last_order_number text,
  last_order_summary text,
  marketing_opt_in boolean NOT NULL DEFAULT false,
  marketing_opt_in_at timestamptz,
  marketing_opt_out_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_restaurant_phone_unique UNIQUE (restaurant_id, phone_normalized)
);

CREATE INDEX IF NOT EXISTS idx_customers_restaurant_last_order
  ON public.customers (restaurant_id, last_order_at DESC);

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customers_admin_select ON public.customers;
CREATE POLICY customers_admin_select ON public.customers
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.restaurant_id = customers.restaurant_id
        AND p.is_active = true
        AND p.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS customers_admin_insert ON public.customers;
CREATE POLICY customers_admin_insert ON public.customers
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.restaurant_id = customers.restaurant_id
        AND p.is_active = true
        AND p.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS customers_admin_update ON public.customers;
CREATE POLICY customers_admin_update ON public.customers
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.restaurant_id = customers.restaurant_id
        AND p.is_active = true
        AND p.role IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.restaurant_id = customers.restaurant_id
        AND p.is_active = true
        AND p.role IN ('admin', 'super_admin')
    )
  );

REVOKE ALL ON public.customers FROM anon;
REVOKE DELETE, TRUNCATE ON public.customers FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.customers TO authenticated;

-- 4. WhatsApp message templates (admin/super_admin ONLY)
CREATE TABLE IF NOT EXISTS public.whatsapp_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  title text NOT NULL,
  category text NOT NULL DEFAULT 'custom'
    CHECK (category IN ('thank_you', 'new_item', 'promo', 'discount', 'greeting', 'custom')),
  body text NOT NULL,
  is_transactional boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.whatsapp_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_templates_admin_all ON public.whatsapp_templates;
CREATE POLICY whatsapp_templates_admin_all ON public.whatsapp_templates
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.restaurant_id = whatsapp_templates.restaurant_id
        AND p.is_active = true
        AND p.role IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.restaurant_id = whatsapp_templates.restaurant_id
        AND p.is_active = true
        AND p.role IN ('admin', 'super_admin')
    )
  );

REVOKE ALL ON public.whatsapp_templates FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_templates TO authenticated;

-- 5. Campaigns & recipient logs (honest status tracking, no fake read receipts)
CREATE TABLE IF NOT EXISTS public.marketing_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  name text NOT NULL,
  channel text NOT NULL DEFAULT 'click_to_chat'
    CHECK (channel IN ('click_to_chat', 'cloud_api')),
  message_body text NOT NULL,
  template_id uuid REFERENCES public.whatsapp_templates(id) ON DELETE SET NULL,
  total_recipients integer NOT NULL DEFAULT 0,
  opened_count integer NOT NULL DEFAULT 0,
  submitted_count integer NOT NULL DEFAULT 0,
  delivered_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.marketing_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS marketing_campaigns_admin_all ON public.marketing_campaigns;
CREATE POLICY marketing_campaigns_admin_all ON public.marketing_campaigns
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.restaurant_id = marketing_campaigns.restaurant_id
        AND p.is_active = true
        AND p.role IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.restaurant_id = marketing_campaigns.restaurant_id
        AND p.is_active = true
        AND p.role IN ('admin', 'super_admin')
    )
  );

REVOKE ALL ON public.marketing_campaigns FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_campaigns TO authenticated;

CREATE TABLE IF NOT EXISTS public.marketing_campaign_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.marketing_campaigns(id) ON DELETE CASCADE,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  phone_normalized text NOT NULL,
  rendered_message text NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'opened_in_whatsapp', 'api_submitted', 'delivered', 'failed', 'skipped_opt_out')),
  error_message text,
  opened_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT campaign_recipient_unique UNIQUE (campaign_id, customer_id)
);

CREATE INDEX IF NOT EXISTS idx_campaign_recipients_campaign
  ON public.marketing_campaign_recipients (campaign_id);

ALTER TABLE public.marketing_campaign_recipients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS campaign_recipients_admin_all ON public.marketing_campaign_recipients;
CREATE POLICY campaign_recipients_admin_all ON public.marketing_campaign_recipients
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.restaurant_id = marketing_campaign_recipients.restaurant_id
        AND p.is_active = true
        AND p.role IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.restaurant_id = marketing_campaign_recipients.restaurant_id
        AND p.is_active = true
        AND p.role IN ('admin', 'super_admin')
    )
  );

REVOKE ALL ON public.marketing_campaign_recipients FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_campaign_recipients TO authenticated;

-- 6. Automatic Customer Sync Trigger from real orders (deduplicated by normalized phone)
CREATE OR REPLACE FUNCTION public.recompute_customer_stats(
  p_restaurant_id uuid,
  p_phone_normalized text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_first timestamptz;
  v_last timestamptz;
  v_count integer;
  v_spent numeric(12,2);
  v_last_order_id uuid;
  v_last_order_number text;
  v_last_name text;
  v_last_phone_display text;
  v_last_summary text;
BEGIN
  IF p_phone_normalized IS NULL THEN
    RETURN;
  END IF;

  SELECT
    MIN(o.created_at),
    MAX(o.created_at),
    COUNT(*) FILTER (WHERE o.status <> 'cancelled')::integer,
    COALESCE(SUM(o.total_amount) FILTER (WHERE o.status <> 'cancelled'), 0)
  INTO v_first, v_last, v_count, v_spent
  FROM public.orders o
  WHERE o.restaurant_id = p_restaurant_id
    AND public.normalize_pk_phone(o.customer_phone) = p_phone_normalized;

  IF v_first IS NULL THEN
    RETURN;
  END IF;

  SELECT o.id, o.order_number, NULLIF(trim(o.customer_name), ''), o.customer_phone
  INTO v_last_order_id, v_last_order_number, v_last_name, v_last_phone_display
  FROM public.orders o
  WHERE o.restaurant_id = p_restaurant_id
    AND public.normalize_pk_phone(o.customer_phone) = p_phone_normalized
  ORDER BY o.created_at DESC
  LIMIT 1;

  SELECT string_agg(oi.quantity || 'x ' || oi.item_name_snapshot, ', ' ORDER BY oi.item_name_snapshot)
  INTO v_last_summary
  FROM public.order_items oi
  WHERE oi.order_id = v_last_order_id;

  INSERT INTO public.customers (
    restaurant_id,
    phone_normalized,
    phone_display,
    full_name,
    first_order_at,
    last_order_at,
    total_orders,
    total_spent,
    last_order_id,
    last_order_number,
    last_order_summary,
    updated_at
  )
  VALUES (
    p_restaurant_id,
    p_phone_normalized,
    COALESCE(NULLIF(trim(v_last_phone_display), ''), p_phone_normalized),
    CASE WHEN v_last_name IS NOT NULL AND lower(v_last_name) <> 'guest' THEN v_last_name ELSE NULL END,
    v_first,
    v_last,
    COALESCE(v_count, 0),
    COALESCE(v_spent, 0),
    v_last_order_id,
    v_last_order_number,
    v_last_summary,
    now()
  )
  ON CONFLICT (restaurant_id, phone_normalized) DO UPDATE SET
    phone_display = EXCLUDED.phone_display,
    full_name = COALESCE(EXCLUDED.full_name, public.customers.full_name),
    first_order_at = LEAST(public.customers.first_order_at, EXCLUDED.first_order_at),
    last_order_at = GREATEST(public.customers.last_order_at, EXCLUDED.last_order_at),
    total_orders = EXCLUDED.total_orders,
    total_spent = EXCLUDED.total_spent,
    last_order_id = EXCLUDED.last_order_id,
    last_order_number = EXCLUDED.last_order_number,
    last_order_summary = COALESCE(EXCLUDED.last_order_summary, public.customers.last_order_summary),
    updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_sync_customer_on_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm text;
BEGIN
  v_norm := public.normalize_pk_phone(NEW.customer_phone);
  IF v_norm IS NOT NULL THEN
    PERFORM public.recompute_customer_stats(NEW.restaurant_id, v_norm);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_sync_customer_insert ON public.orders;
CREATE TRIGGER orders_sync_customer_insert
  AFTER INSERT ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_customer_on_order();

DROP TRIGGER IF EXISTS orders_sync_customer_status ON public.orders;
CREATE TRIGGER orders_sync_customer_status
  AFTER UPDATE OF status, marketing_opt_in ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_customer_on_order();

CREATE OR REPLACE FUNCTION public.trg_sync_customer_on_order_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rest_id uuid;
  v_phone text;
  v_summary text;
BEGIN
  SELECT o.restaurant_id, public.normalize_pk_phone(o.customer_phone)
  INTO v_rest_id, v_phone
  FROM public.orders o
  WHERE o.id = NEW.order_id;

  IF v_phone IS NOT NULL THEN
    SELECT string_agg(oi.quantity || 'x ' || oi.item_name_snapshot, ', ' ORDER BY oi.item_name_snapshot)
    INTO v_summary
    FROM public.order_items oi
    WHERE oi.order_id = NEW.order_id;

    UPDATE public.customers
    SET last_order_summary = v_summary,
        updated_at = now()
    WHERE restaurant_id = v_rest_id
      AND phone_normalized = v_phone
      AND last_order_id = NEW.order_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS order_items_sync_customer ON public.order_items;
CREATE TRIGGER order_items_sync_customer
  AFTER INSERT ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_customer_on_order_item();

-- 7. Secure RPC to record explicit marketing consent from Checkout using secret tracking_code
--    Works seamlessly with any version of place_order. Never overrides a prior opt-out.
CREATE OR REPLACE FUNCTION public.record_order_marketing_consent(
  p_tracking_code text,
  p_opt_in boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_norm text;
BEGIN
  IF p_tracking_code IS NULL OR trim(p_tracking_code) = '' THEN
    RETURN;
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE upper(tracking_code) = upper(trim(p_tracking_code))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.orders
  SET marketing_opt_in = COALESCE(p_opt_in, false)
  WHERE id = v_order.id;

  v_norm := public.normalize_pk_phone(v_order.customer_phone);
  IF v_norm IS NOT NULL AND p_opt_in = true THEN
    PERFORM public.recompute_customer_stats(v_order.restaurant_id, v_norm);
    UPDATE public.customers
    SET marketing_opt_in = true,
        marketing_opt_in_at = now(),
        updated_at = now()
    WHERE restaurant_id = v_order.restaurant_id
      AND phone_normalized = v_norm
      AND marketing_opt_out_at IS NULL;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.record_order_marketing_consent(text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_order_marketing_consent(text, boolean) TO anon, authenticated;

-- 8. Backfill existing real orders that contain phone numbers (opt-in defaults FALSE)
DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT DISTINCT restaurant_id, public.normalize_pk_phone(customer_phone) AS phone_norm
    FROM public.orders
    WHERE public.normalize_pk_phone(customer_phone) IS NOT NULL
  LOOP
    PERFORM public.recompute_customer_stats(rec.restaurant_id, rec.phone_norm);
  END LOOP;
END;
$$;

-- 9. Seed editable starter WhatsApp message templates (NOT fake customers)
INSERT INTO public.whatsapp_templates (restaurant_id, title, category, body, is_transactional)
SELECT r.id, t.title, t.category, t.body, t.is_transactional
FROM public.restaurants r
CROSS JOIN (
  VALUES
    (
      'Order Thank You',
      'thank_you',
      'Assalam-o-Alaikum {customer_name}! Thank you for ordering {last_order} (Order {order_number}) from {restaurant_name}. We hope you enjoyed your meal and look forward to serving you again!',
      true
    ),
    (
      'New Menu Item',
      'new_item',
      'Assalam-o-Alaikum {customer_name}! We just added something special to the menu at {restaurant_name}. Reply or visit us soon to try it fresh off the grill!',
      false
    ),
    (
      'Weekend Promotional Offer',
      'promo',
      'Assalam-o-Alaikum {customer_name}! Enjoy a special offer this weekend at {restaurant_name}. Show this message when you dine in or order takeaway!',
      false
    ),
    (
      'Discount Announcement',
      'discount',
      'Assalam-o-Alaikum {customer_name}! As a valued guest of {restaurant_name}, enjoy an exclusive discount on your next order. Reply to learn more!',
      false
    ),
    (
      'Eid Greeting',
      'greeting',
      'Eid Mubarak, {customer_name}! Warm wishes from the entire {restaurant_name} team. Wishing you and your family joy, peace, and delicious gatherings!',
      false
    ),
    (
      'Ramadan Greeting',
      'greeting',
      'Ramadan Mubarak, {customer_name}! May this blessed month bring peace and blessings to you and your loved ones. {restaurant_name} welcomes you for Iftar and dinner!',
      false
    )
) AS t(title, category, body, is_transactional)
WHERE NOT EXISTS (
  SELECT 1 FROM public.whatsapp_templates wt
  WHERE wt.restaurant_id = r.id AND wt.title = t.title
);

NOTIFY pgrst, 'reload schema';

COMMIT;
