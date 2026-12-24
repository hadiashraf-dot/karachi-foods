import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { FoodImage } from '../ui/FoodImage';
import { formatPKR } from '../../lib/format';
import type { MenuItem, MenuOptionGroup, SelectedCartOption } from '../../types/database';

interface ItemDetailsModalProps {
  item: MenuItem | null;
  categorySlug?: string;
  onClose: () => void;
  onAddToCart: (
    item: MenuItem,
    quantity: number,
    selectedOptions: SelectedCartOption[],
    instructions: string
  ) => void;
}

export function ItemDetailsModal({
  item,
  categorySlug,
  onClose,
  onAddToCart,
}: ItemDetailsModalProps) {
  const [quantity, setQuantity] = useState(1);
  const [instructions, setInstructions] = useState('');
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>({});
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setQuantity(1);
    setInstructions('');
    setValidationError(null);

    // Pre-select the first choice for required single-select groups
    const defaults: Record<string, string[]> = {};
    for (const group of item.options_json || []) {
      if (group.required && group.choices.length > 0) {
        defaults[group.id] = [group.choices[0].id];
      }
    }
    setSelectedByGroup(defaults);
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [item, onClose]);

  const selectedOptions = useMemo<SelectedCartOption[]>(() => {
    if (!item) return [];
    const list: SelectedCartOption[] = [];
    for (const group of item.options_json || []) {
      const pickedIds = selectedByGroup[group.id] || [];
      for (const choiceId of pickedIds) {
        const choice = group.choices.find((c) => c.id === choiceId);
        if (choice) {
          list.push({
            group_id: group.id,
            group_name: group.name,
            choice_id: choice.id,
            label: choice.label,
            price_delta: Number(choice.price_delta) || 0,
          });
        }
      }
    }
    return list;
  }, [item, selectedByGroup]);

  const unitTotal = useMemo(() => {
    if (!item) return 0;
    const delta = selectedOptions.reduce((sum, opt) => sum + opt.price_delta, 0);
    return (Number(item.price) || 0) + delta;
  }, [item, selectedOptions]);

  if (!item) return null;

  const toggleChoice = (group: MenuOptionGroup, choiceId: string) => {
    setValidationError(null);
    setSelectedByGroup((prev) => {
      const current = prev[group.id] || [];
      const maxSelect = Math.max(1, Number(group.max_select) || 1);

      if (maxSelect === 1) {
        if (!group.required && current.includes(choiceId)) {
          return { ...prev, [group.id]: [] };
        }
        return { ...prev, [group.id]: [choiceId] };
      }

      if (current.includes(choiceId)) {
        return { ...prev, [group.id]: current.filter((id) => id !== choiceId) };
      }
      if (current.length >= maxSelect) {
        return { ...prev, [group.id]: [...current.slice(1), choiceId] };
      }
      return { ...prev, [group.id]: [...current, choiceId] };
    });
  };

  const handleConfirm = () => {
    if (!item.is_available) return;
    for (const group of item.options_json || []) {
      if (group.required && (!selectedByGroup[group.id] || selectedByGroup[group.id].length === 0)) {
        setValidationError(`Please choose an option for "${group.name}".`);
        return;
      }
    }
    onAddToCart(item, quantity, selectedOptions, instructions);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-detail-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[#27272E] bg-[#141417] shadow-2xl shadow-black/80 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Image Header */}
        <div className="relative aspect-[16/10] w-full shrink-0 bg-[#1C1C21]">
          <FoodImage
            src={item.image_url}
            alt={item.name}
            categoryHint={categorySlug}
            className="h-full w-full"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close item details"
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full border border-[#27272E] bg-black/75 text-[#F5F5F4] backdrop-blur-sm transition-colors hover:bg-black"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 kds-scroll sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="item-detail-title" className="font-display text-2xl font-bold text-[#F5F5F4]">
                {item.name}
              </h2>
              <p className="mt-1 text-xs font-medium text-[#A1A1AA]">
                {item.is_available ? 'Available now' : 'Currently unavailable'}
                {item.is_popular ? ' · House Favorite' : ''}
              </p>
            </div>
            <p className="shrink-0 text-lg font-bold text-accent tabular-nums">
              {formatPKR(item.price)}
            </p>
          </div>

          {item.description && (
            <p className="mt-3 text-sm leading-relaxed text-[#A1A1AA]">{item.description}</p>
          )}

          {/* Customization Option Groups */}
          {(item.options_json || []).length > 0 && (
            <div className="mt-6 space-y-5 border-t border-[#27272E] pt-5">
              {item.options_json.map((group) => {
                const chosen = selectedByGroup[group.id] || [];
                const isSingle = (group.max_select || 1) === 1;
                return (
                  <div key={group.id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#F5F5F4]">{group.name}</h3>
                      <span className="text-xs text-[#71717A]">
                        {group.required
                          ? 'Required'
                          : isSingle
                            ? 'Optional'
                            : `Choose up to ${group.max_select}`}
                      </span>
                    </div>
                    <div className="mt-2.5 divide-y divide-[#27272E] overflow-hidden rounded-xl border border-[#27272E]">
                      {group.choices.map((choice) => {
                        const active = chosen.includes(choice.id);
                        return (
                          <button
                            key={choice.id}
                            type="button"
                            onClick={() => toggleChoice(group, choice.id)}
                            className={`flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                              active
                                ? 'bg-accent-soft font-medium text-[#F5F5F4]'
                                : 'bg-[#0F0F12] text-[#D4D4D8] hover:bg-[#1C1C21]'
                            }`}
                          >
                            <span className="flex items-center gap-3">
                              <span
                                className={`flex h-4 w-4 shrink-0 items-center justify-center border ${
                                  isSingle ? 'rounded-full' : 'rounded'
                                } ${
                                  active
                                    ? 'border-accent bg-accent'
                                    : 'border-[#52525B] bg-transparent'
                                }`}
                              >
                                {active && <span className="h-1.5 w-1.5 rounded-full bg-[#0B0B0D]" />}
                              </span>
                              <span>{choice.label}</span>
                            </span>
                            <span className="text-xs font-medium text-[#A1A1AA] tabular-nums whitespace-nowrap">
                              {Number(choice.price_delta) > 0
                                ? `+ ${formatPKR(Number(choice.price_delta))}`
                                : 'Included'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Special Instructions */}
          <div className="mt-6 border-t border-[#27272E] pt-5">
            <label
              htmlFor="item-instructions"
              className="block text-sm font-semibold text-[#F5F5F4]"
            >
              Special instructions
            </label>
            <textarea
              id="item-instructions"
              rows={2}
              maxLength={300}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="e.g. Less spicy, no onions, extra ginger..."
              className="ring-accent mt-2 w-full rounded-xl border border-[#27272E] bg-[#0B0B0D] px-3.5 py-2.5 text-sm text-[#F5F5F4] placeholder:text-[#71717A] focus:outline-none"
            />
          </div>

          {validationError && (
            <p className="mt-3 text-sm font-medium text-rose-300">{validationError}</p>
          )}
        </div>

        {/* Bottom Sticky Action */}
        <div className="flex shrink-0 items-center gap-3 border-t border-[#27272E] bg-[#111114] px-5 py-4 sm:px-6">
          <div className="flex items-center rounded-xl border border-[#35353E] bg-[#1C1C21]">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
              className="flex h-11 w-11 items-center justify-center text-[#F5F5F4] transition-colors hover:text-accent"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-8 text-center text-sm font-semibold text-[#F5F5F4] tabular-nums">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(50, q + 1))}
              aria-label="Increase quantity"
              className="flex h-11 w-11 items-center justify-center text-[#F5F5F4] transition-colors hover:text-accent"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={!item.is_available}
            onClick={handleConfirm}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-bold text-accent-ink transition-colors disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
          >
            {item.is_available ? (
              <>
                <span>Add to Cart</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatPKR(unitTotal * quantity)}</span>
              </>
            ) : (
              'Currently Unavailable'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
