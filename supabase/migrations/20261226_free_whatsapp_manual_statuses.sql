-- =============================================================================
-- KARACHI FOODS — Incremental Free WhatsApp Web Campaign Status Upgrade
-- Safe, idempotent, additive migration (preserves all existing orders,
-- customers, staff accounts, restaurant settings, and security policies).
--
-- Purpose:
--   Add honest manual campaign workflow statuses ('manually_confirmed', 'skipped')
--   and optional tracking timestamps for the free wa.me click-to-chat queue.
--   Zero paid APIs, zero tokens, zero destructive SQL.
--
-- Review and run manually in Supabase SQL Editor ONLY if upgrading an existing
-- production database that already has public.marketing_campaign_recipients.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_con record;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'marketing_campaign_recipients'
  ) THEN
    FOR v_con IN
      SELECT c.conname
      FROM pg_constraint c
      WHERE c.conrelid = 'public.marketing_campaign_recipients'::regclass
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%status%'
    LOOP
      EXECUTE format('ALTER TABLE public.marketing_campaign_recipients DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.marketing_campaign_recipients
      ADD CONSTRAINT marketing_campaign_recipients_status_check
      CHECK (status IN (
        'queued',
        'opened_in_whatsapp',
        'manually_confirmed',
        'skipped',
        'api_submitted',
        'delivered',
        'failed',
        'skipped_opt_out'
      ));

    ALTER TABLE public.marketing_campaign_recipients
      ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;

    ALTER TABLE public.marketing_campaign_recipients
      ADD COLUMN IF NOT EXISTS skipped_at timestamptz;
  END IF;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'marketing_campaigns'
  ) THEN
    ALTER TABLE public.marketing_campaigns
      ADD COLUMN IF NOT EXISTS is_paused boolean NOT NULL DEFAULT false;

    ALTER TABLE public.marketing_campaigns
      ADD COLUMN IF NOT EXISTS confirmed_count integer NOT NULL DEFAULT 0;

    ALTER TABLE public.marketing_campaigns
      ADD COLUMN IF NOT EXISTS skipped_count integer NOT NULL DEFAULT 0;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
