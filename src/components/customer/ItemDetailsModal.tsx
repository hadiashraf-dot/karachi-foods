import React, { useMemo, useState } from 'react';
import { X, Minus, Plus, Check } from 'lucide-react';
import type { MenuItem, SelectedCartOption } from '../../types/database';
import { formatPKR } from '../../lib/format';
import { FoodImage } from '../ui/FoodImage';

interface ItemDetailsModalProps {
  item: MenuItem | null;
  onClose: () => void;
  onAdd: (payload: {
    item: MenuItem;
    selectedOptions: SelectedCartOption[];
    quantity: number;
    specialInstructions: string;
  }) => void;
}

export function ItemDetailsModal({ item, onClose, onAdd }: ItemDetailsModalProps) {
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);

  const optionGroups = useMemo(() => (item?.options_json || []).filter((g) => g.choices?.length), [item]);

  if (!item) return null;

  const toggleChoice = (groupId: string, choiceId: string, maxSelect: number) => {
    setError(null);
    setSelections((prev) => {
      const current = prev[groupId] || [];
      if (maxSelect <= 1) {
        return { ...prev, [groupId]: current[0] === choiceId ? [] : [choiceId] };
      }
      if (current.includes(choiceId)) {
        return { ...prev, [groupId]: current.filter((c) => c !== choiceId) };
      }
      if (current.length >= maxSelect) {
        return prev;
      }
      return { ...prev, [groupId]: [...current, choiceId] };
    });
  };

  const selectedOptions: SelectedCartOption[] = [];
  for (const group of optionGroups) {
    const picked = selections[group.id] || [];
    for (const choiceId of picked) {
      const choice = group.choices.find((c) => c.id === choiceId);
      if (choice) {
        selectedOptions.push({
          group_id: group.id,
          group_name: group.name,
          choice_id: choice.id,
          label: choice.label,
          price_delta: Number(choice.price_delta) || 0,
        });
      }
    }
  }

  const optionsDelta = selectedOptions.reduce((sum, o) => sum + o.price_delta, 0);
  const totalPrice = (item.price + optionsDelta) * quantity;

  const handleConfirm = () => {
    for (const group of optionGroups) {
      if (group.required && !(selections[group.id] && selections[group.id].length > 0)) {
        setError(`Please select an option for "${group.name}".`);
        return;
      }
    }
    onAdd({
      item,
      selectedOptions,
      quantity,
      specialInstructions: notes.trim(),
    });
    setQuantity(1);
    setNotes('');
    setSelections({});
    setError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#252A25]/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-2xl sm:rounded-2xl">
        <div className="relative aspect-[16/10] w-full shrink-0 overflow-hidden bg-[#F3F8F1]">
          <FoodImage src={item.image_url} alt={item.name} className="h-full w-full" />
          <button
            type="button"
            onClick={onClose}
            className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full border border-[#E5EDE3] bg-[#FFFFFF]/95 text-[#252A25] shadow-sm transition hover:bg-[#F3F8F1]"
            aria-label="Close item details"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <div className="flex items-start justify-between gap-4">
            <h3 className="font-heading text-xl font-semibold text-[#252A25]">{item.name}</h3>
            <span className="shrink-0 text-base font-semibold tabular-nums text-[#244B32]">
              {formatPKR(item.price)}
            </span>
          </div>
          {item.description && (
            <p className="mt-1.5 text-sm leading-relaxed text-[#5C635C]">{item.description}</p>
          )}

          {optionGroups.length > 0 && (
            <div className="mt-5 space-y-4">
              {optionGroups.map((group) => {
                const picked = selections[group.id] || [];
                return (
                  <div key={group.id} className="rounded-2xl border border-[#E5EDE3] bg-[#FAFCF9] p-3.5">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-[#252A25]">{group.name}</p>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          group.required
                            ? 'bg-[#FEF7E6] text-[#8A5A10]'
                            : 'bg-[#E5EDE3]/70 text-[#5C635C]'
                        }`}
                      >
                        {group.required ? 'Required' : 'Optional'}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {group.choices.map((choice) => {
                        const active = picked.includes(choice.id);
                        return (
                          <button
                            key={choice.id}
                            type="button"
                            onClick={() => toggleChoice(group.id, choice.id, group.max_select || 1)}
                            className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition ${
                              active
                                ? 'border-[#548B55] bg-[#F3F8F1] text-[#244B32]'
                                : 'border-[#E5EDE3] bg-[#FFFFFF] text-[#252A25] hover:bg-[#F3F8F1]/50'
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <span
                                className={`flex h-4.5 w-4.5 items-center justify-center rounded-md border ${
                                  active
                                    ? 'border-[#548B55] bg-[#548B55] text-white'
                                    : 'border-[#C9D6C6] bg-[#FFFFFF]'
                                }`}
                              >
                                {active && <Check className="h-3 w-3" />}
                              </span>
                              {choice.label}
                            </span>
                            {Number(choice.price_delta) > 0 && (
                              <span className="text-xs font-medium tabular-nums text-[#548B55]">
                                +{formatPKR(choice.price_delta)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="mt-5">
            <label className="mb-1.5 block text-xs font-medium text-[#5C635C]">
              Special Instructions (optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Less spicy, extra raita, no onions..."
              className="w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#252A25] placeholder:text-[#9AA19A] focus:border-[#548B55] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
            />
          </div>

          {error && (
            <p className="mt-3 rounded-xl border border-[#F3CACA] bg-[#FDF1F1] px-3 py-2 text-xs text-[#9F2B2B]">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-[#E5EDE3] bg-[#F3F8F1]/60 p-4">
          <div className="inline-flex items-center rounded-xl border border-[#E5EDE3] bg-[#FFFFFF]">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="p-2.5 text-[#244B32] hover:bg-[#F3F8F1] rounded-l-xl"
              aria-label="Decrease quantity"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="min-w-[34px] text-center text-sm font-semibold tabular-nums text-[#252A25]">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              className="p-2.5 text-[#244B32] hover:bg-[#F3F8F1] rounded-r-xl"
              aria-label="Increase quantity"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={!item.is_available}
            onClick={handleConfirm}
            className="btn-accent flex flex-1 items-center justify-between rounded-xl px-5 py-3 text-sm font-medium shadow-sm"
          >
            <span>{item.is_available ? 'Add to Cart' : 'Unavailable'}</span>
            <span className="tabular-nums">{formatPKR(totalPrice)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
