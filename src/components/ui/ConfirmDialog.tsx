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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C1C14]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E6DDD1] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {destructive && (
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FDF2F2] text-[#9B2C2C]">
                <AlertTriangle className="h-5 w-5" />
              </div>
            )}
            <div>
              <h3 id="confirm-dialog-title" className="font-display text-lg font-semibold text-[#2C1C14]">
                {title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#6B584C]">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-[#6B584C] transition-colors hover:bg-[#F3EDE3] hover:text-[#2C1C14]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-[42px] rounded-xl border border-[#E6DDD1] bg-white px-4 py-2 text-sm font-medium text-[#2C1C14] transition-colors hover:bg-[#F3EDE3] disabled:opacity-60 whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`min-h-[42px] rounded-xl px-5 py-2 text-sm font-medium text-white transition-colors disabled:opacity-60 whitespace-nowrap ${
              destructive
                ? 'bg-[#9B2C2C] hover:bg-[#7F1D1D]'
                : 'bg-[#79523D] hover:bg-[#664432]'
            }`}
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
