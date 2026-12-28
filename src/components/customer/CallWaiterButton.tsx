import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, BellRing, CheckCircle2, Loader2 } from 'lucide-react';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { requestWaiterCall } from '../../services/featureService';
import { useToast } from '../../context/ToastContext';
import { DEFAULT_RESTAURANT_SLUG } from '../../lib/format';

interface CallWaiterButtonProps {
  tableCode: string;
  restaurantSlug?: string;
  orderId?: string | null;
  orderNumber?: string | null;
  trackingCode?: string | null;
  variant?: 'solid' | 'outline' | 'floating' | 'banner';
  className?: string;
  label?: string;
}

const COOLDOWN_EVENT = 'kf-waiter-cooldown-updated';
const getCooldownKey = (tableCode: string) => `kf_waiter_cd_${tableCode.trim().toLowerCase()}`;

function readRemainingCooldown(tableCode: string): number {
  if (!tableCode.trim()) return 0;
  try {
    const raw = window.sessionStorage.getItem(getCooldownKey(tableCode));
    if (!raw) return 0;
    const untilMs = Number(raw);
    return Math.max(0, Math.ceil((untilMs - Date.now()) / 1000));
  } catch {
    return 0;
  }
}

function persistCooldown(tableCode: string, seconds: number): void {
  const cleanKey = tableCode.trim().toLowerCase();
  try {
    window.sessionStorage.setItem(
      getCooldownKey(tableCode),
      String(Date.now() + Math.max(1, seconds) * 1000)
    );
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(
    new CustomEvent<{ tableKey: string; seconds: number }>(COOLDOWN_EVENT, {
      detail: { tableKey: cleanKey, seconds: Math.max(1, seconds) },
    })
  );
}

/**
 * Reusable mobile-first Call Waiter button with confirmation dialog,
 * optional short note, cooldown persistence/sync across instances,
 * duplicate-tap protection, and automatic dine-in order association.
 */
export function CallWaiterButton({
  tableCode,
  restaurantSlug = DEFAULT_RESTAURANT_SLUG,
  orderId,
  orderNumber,
  trackingCode,
  variant = 'solid',
  className = '',
  label = 'Call Waiter',
}: CallWaiterButtonProps) {
  const { showToast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [calling, setCalling] = useState(false);
  const [note, setNote] = useState('');
  const [cooldown, setCooldown] = useState(() => readRemainingCooldown(tableCode));
  const [notified, setNotified] = useState(() => readRemainingCooldown(tableCode) > 0);
  const [error, setError] = useState<string | null>(null);

  // Synchronous ref prevents two rapid taps in the same render frame from firing duplicate RPC calls
  const submittingRef = useRef(false);

  useEffect(() => {
    const rem = readRemainingCooldown(tableCode);
    setCooldown(rem);
    setNotified(rem > 0);
  }, [tableCode]);

  // Keep multiple CallWaiterButton instances (e.g. hero + floating on MenuPage) in sync
  useEffect(() => {
    const tableKey = tableCode.trim().toLowerCase();
    const onSync = (e: Event) => {
      const detail = (e as CustomEvent<{ tableKey: string; seconds: number }>).detail;
      if (detail?.tableKey === tableKey) {
        const rem = readRemainingCooldown(tableCode);
        setCooldown(rem);
        setNotified(rem > 0);
      }
    };
    window.addEventListener(COOLDOWN_EVENT, onSync);
    return () => window.removeEventListener(COOLDOWN_EVENT, onSync);
  }, [tableCode]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      const rem = readRemainingCooldown(tableCode);
      setCooldown(rem);
      if (rem <= 0) {
        setNotified(false);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown, tableCode]);

  if (!tableCode || !tableCode.trim()) {
    return null;
  }

  const openConfirm = () => {
    if (submittingRef.current || calling || cooldown > 0) return;
    setError(null);
    setDialogOpen(true);
  };

  const handleConfirm = async () => {
    if (submittingRef.current || calling || cooldown > 0) return;
    submittingRef.current = true;
    setCalling(true);
    setError(null);
    try {
      const res = await requestWaiterCall(tableCode, restaurantSlug, {
        note: note.trim() || null,
        orderId: orderId || null,
        trackingCode: trackingCode || null,
      });
      const cd = Math.max(1, Number(res.cooldown_seconds) || 90);
      persistCooldown(tableCode, cd);
      setCooldown(cd);
      setNotified(true);
      setNote('');
      setDialogOpen(false);
      showToast('Your waiter has been notified. Please wait.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to call a waiter right now.';
      setError(msg);
      showToast(msg, 'error');
      const secMatch = msg.match(/wait\s+(\d+)\s*seconds/i);
      if (secMatch) {
        const secs = Math.max(1, Number(secMatch[1]) || 60);
        persistCooldown(tableCode, secs);
        setCooldown(secs);
        setNotified(true);
        setDialogOpen(false);
      }
    } finally {
      submittingRef.current = false;
      setCalling(false);
    }
  };

  const closeDialog = () => {
    if (calling || submittingRef.current) return;
    setDialogOpen(false);
    setError(null);
  };

  const buttonClasses = (() => {
    if (variant === 'floating') {
      return `inline-flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold shadow-lg transition sm:text-sm ${
        cooldown > 0
          ? 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]'
          : 'border-[#244B32] bg-[#244B32] text-white hover:bg-[#1E3F2A]'
      } disabled:cursor-not-allowed`;
    }
    if (variant === 'outline') {
      return `inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition ${
        cooldown > 0
          ? 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]'
          : 'border-[#244B32] bg-[#FFFFFF] text-[#244B32] hover:bg-[#F3F8F1]'
      } disabled:cursor-not-allowed`;
    }
    return `inline-flex items-center justify-center gap-2 rounded-xl border px-5 py-2.5 text-sm font-medium shadow-xs transition ${
      cooldown > 0
        ? 'border-[#B8DCB9] bg-[#E6F4E7] text-[#244B32]'
        : 'border-[#244B32] bg-[#244B32] text-white hover:bg-[#1E3F2A]'
    } disabled:cursor-not-allowed`;
  })();

  const icon = calling ? (
    <Loader2 className="h-4 w-4 animate-spin" />
  ) : notified && cooldown > 0 ? (
    <CheckCircle2 className="h-4 w-4 text-[#548B55]" />
  ) : (
    <BellRing className="h-4 w-4" />
  );

  const displayLabel = calling
    ? 'Sending...'
    : cooldown > 0
      ? variant === 'floating'
        ? `Notified (${cooldown}s)`
        : `Waiter Notified (${cooldown}s)`
      : label;

  const dialogBody = (
    <div className="space-y-3">
      <div>
        <label
          htmlFor={`waiter-note-${variant}-${tableCode}`}
          className="mb-1.5 block text-xs font-medium text-[#5C635C]"
        >
          Optional note for staff
        </label>
        <input
          id={`waiter-note-${variant}-${tableCode}`}
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={calling}
          maxLength={200}
          placeholder="e.g. Need water, extra napkins, or the bill"
          className="w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#252A25] placeholder:text-[#9AA19A] focus:border-[#548B55] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15 disabled:opacity-60"
        />
      </div>
      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-[#F3CACA] bg-[#FDF1F1] p-3 text-xs text-[#9F2B2B]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );

  if (variant === 'banner') {
    return (
      <>
        <div className={`rounded-2xl border border-[#C8DFC6] bg-[#F3F8F1] p-4 sm:p-5 ${className}`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFFFFF] text-[#244B32] ring-1 ring-[#D5E6D2]">
                {notified && cooldown > 0 ? (
                  <CheckCircle2 className="h-5 w-5 text-[#548B55]" />
                ) : (
                  <BellRing className="h-5 w-5 text-[#548B55]" />
                )}
              </div>
              <div>
                <p className="font-heading text-sm font-semibold text-[#252A25]">
                  {notified && cooldown > 0
                    ? 'Your waiter has been notified. Please wait.'
                    : `Need assistance at Table ${tableCode}?`}
                </p>
                <p className="mt-0.5 text-xs text-[#5C635C]">
                  {notified && cooldown > 0
                    ? `Request sent for Table ${tableCode}${orderNumber ? ` (${orderNumber})` : ''}. You can call again in ${cooldown}s.`
                    : `Tap Call Waiter to alert our staff right away${orderNumber ? ` for Order ${orderNumber}` : ''}.`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openConfirm}
              disabled={calling || cooldown > 0}
              className={`shrink-0 ${
                cooldown > 0
                  ? 'inline-flex items-center justify-center gap-2 rounded-xl border border-[#B8DCB9] bg-[#FFFFFF] px-4 py-2.5 text-xs font-medium text-[#244B32]'
                  : 'inline-flex items-center justify-center gap-2 rounded-xl border border-[#244B32] bg-[#244B32] px-5 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-[#1E3F2A]'
              } disabled:cursor-not-allowed`}
            >
              {icon}
              <span>{displayLabel}</span>
            </button>
          </div>
          {error && !dialogOpen && (
            <p className="mt-3 flex items-center gap-1.5 rounded-xl border border-[#F3CACA] bg-[#FDF1F1] px-3 py-2 text-xs text-[#9F2B2B]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              {error}
            </p>
          )}
        </div>

        <ConfirmDialog
          open={dialogOpen}
          title="Call a Waiter"
          description={`Would you like to call a waiter to Table ${tableCode}${orderNumber ? ` regarding Order ${orderNumber}` : ''}?`}
          confirmLabel="Yes, Call Waiter"
          cancelLabel="Cancel"
          loading={calling}
          onConfirm={() => void handleConfirm()}
          onCancel={closeDialog}
        >
          {dialogBody}
        </ConfirmDialog>
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={openConfirm}
        disabled={calling || cooldown > 0}
        className={`${buttonClasses} ${className}`}
        aria-label={label}
      >
        {icon}
        <span>{displayLabel}</span>
      </button>

      <ConfirmDialog
        open={dialogOpen}
        title="Call a Waiter"
        description={`Would you like to call a waiter to Table ${tableCode}${orderNumber ? ` regarding Order ${orderNumber}` : ''}?`}
        confirmLabel="Yes, Call Waiter"
        cancelLabel="Cancel"
        loading={calling}
        onConfirm={() => void handleConfirm()}
        onCancel={closeDialog}
      >
        {dialogBody}
      </ConfirmDialog>
    </>
  );
}
