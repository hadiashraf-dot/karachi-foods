import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#3F393D] bg-[#1C1B1D] p-6 shadow-2xl shadow-black/70">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {destructive && (
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#7A263A]/50 bg-[#7A263A]/20 text-rose-200">
                <AlertTriangle className="h-4 w-4" />
              </div>
            )}
            <div>
              <h3 id="confirm-dialog-title" className="font-display text-xl font-semibold text-[#F5F0E8]">
                {title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#AAA4A0]">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-[#AAA4A0] transition-colors hover:bg-[#2C292D] hover:text-[#F5F0E8]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-[#2D2A2E] pt-5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-[42px] rounded-lg border border-[#3F393D] bg-[#111112] px-4 py-2 text-sm font-medium text-[#F5F0E8] transition-colors hover:bg-[#242225] disabled:opacity-60 whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`min-h-[42px] rounded-lg px-5 py-2 text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap ${
              destructive
                ? 'bg-[#7A263A] text-[#F5F0E8] hover:bg-[#922F47]'
                : 'bg-accent text-accent-ink'
            }`}
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
