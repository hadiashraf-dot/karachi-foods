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
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#2C1C14]/50 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-detail-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Image Header */}
        <div className="relative aspect-[16/10] w-full shrink-0 bg-[#F3EDE3]">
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
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#2C1C14] shadow-sm transition-colors hover:bg-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="item-detail-title" className="font-display text-2xl font-semibold text-[#2C1C14]">
                {item.name}
              </h2>
              <p className="mt-1 text-xs font-medium text-[#6B584C]">
                {item.is_available ? 'Available now' : 'Currently unavailable'}
                {item.is_popular ? ' · Bestseller' : ''}
              </p>
            </div>
            <p className="shrink-0 text-lg font-semibold text-[#79523D] tabular-nums">
              {formatPKR(item.price)}
            </p>
          </div>

          {item.description && (
            <p className="mt-3 text-sm leading-relaxed text-[#6B584C]">{item.description}</p>
          )}

          {/* Customization Option Groups */}
          {(item.options_json || []).length > 0 && (
            <div className="mt-6 space-y-5 border-t border-[#E6DDD1] pt-5">
              {item.options_json.map((group) => {
                const chosen = selectedByGroup[group.id] || [];
                const isSingle = (group.max_select || 1) === 1;
                return (
                  <div key={group.id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#2C1C14]">{group.name}</h3>
                      <span className="text-xs text-[#6B584C]">
                        {group.required
                          ? 'Required'
                          : isSingle
                            ? 'Optional'
                            : `Choose up to ${group.max_select}`}
                      </span>
                    </div>
                    <div className="mt-2.5 divide-y divide-[#E6DDD1] rounded-xl border border-[#E6DDD1]">
                      {group.choices.map((choice) => {
                        const active = chosen.includes(choice.id);
                        return (
                          <button
                            key={choice.id}
                            type="button"
                            onClick={() => toggleChoice(group, choice.id)}
                            className={`flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                              active
                                ? 'bg-[#F8F3EE] font-medium text-[#2C1C14]'
                                : 'bg-white text-[#2C1C14] hover:bg-[#FAF7F2]'
                            }`}
                          >
                            <span className="flex items-center gap-3">
                              <span
                                className={`flex h-4 w-4 shrink-0 items-center justify-center border ${
                                  isSingle ? 'rounded-full' : 'rounded'
                                } ${
                                  active
                                    ? 'border-[#79523D] bg-[#79523D]'
                                    : 'border-[#C5A88E] bg-white'
                                }`}
                              >
                                {active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                              </span>
                              <span>{choice.label}</span>
                            </span>
                            <span className="text-xs font-medium text-[#6B584C] tabular-nums whitespace-nowrap">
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
          <div className="mt-6 border-t border-[#E6DDD1] pt-5">
            <label
              htmlFor="item-instructions"
              className="block text-sm font-semibold text-[#2C1C14]"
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
              className="mt-2 w-full rounded-xl border border-[#E6DDD1] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#2C1C14] placeholder:text-[#8E7C70] focus:border-[#79523D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#79523D]/20"
            />
          </div>

          {validationError && (
            <p className="mt-3 text-sm font-medium text-[#9B2C2C]">{validationError}</p>
          )}
        </div>

        {/* Bottom Sticky Action */}
        <div className="flex shrink-0 items-center gap-3 border-t border-[#E6DDD1] bg-white px-5 py-4 sm:px-6">
          <div className="flex items-center rounded-xl border border-[#E6DDD1] bg-[#FAF7F2]">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
              className="flex h-11 w-11 items-center justify-center text-[#2C1C14] transition-colors hover:text-[#79523D]"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-8 text-center text-sm font-semibold text-[#2C1C14] tabular-nums">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(50, q + 1))}
              aria-label="Increase quantity"
              className="flex h-11 w-11 items-center justify-center text-[#2C1C14] transition-colors hover:text-[#79523D]"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={!item.is_available}
            onClick={handleConfirm}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#79523D] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#664432] disabled:cursor-not-allowed disabled:bg-[#C5A88E] whitespace-nowrap"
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
