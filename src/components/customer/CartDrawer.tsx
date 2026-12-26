import React from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Minus, Plus, Trash2, ShoppingBag, ArrowRight, AlertCircle } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { formatPKR } from '../../lib/format';
import { FoodImage } from '../ui/FoodImage';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  taxPercent?: number;
  serviceChargePercent?: number;
  isAcceptingOrders?: boolean;
}

export function CartDrawer({
  open,
  onClose,
  taxPercent = 0,
  serviceChargePercent = 0,
  isAcceptingOrders = true,
}: CartDrawerProps) {
  const navigate = useNavigate();
  const { items, subtotal, updateQuantity, removeItem } = useCart();

  if (!open) return null;

  const taxAmount = Math.round(subtotal * (taxPercent / 100));
  const serviceAmount = Math.round(subtotal * (serviceChargePercent / 100));
  const total = subtotal + taxAmount + serviceAmount;
  const hasUnavailable = items.some((i) => !i.is_available);

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div
        className="absolute inset-0 bg-[#252A25]/35 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative flex h-full w-full max-w-md flex-col border-l border-[#E5EDE3] bg-[#FFFFFF] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E5EDE3] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F3F8F1] text-[#244B32]">
              <ShoppingBag className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="font-heading text-lg font-semibold text-[#252A25]">Your Cart</h2>
              <p className="text-xs text-[#747B74]">
                {items.reduce((acc, i) => acc + i.quantity, 0)} item(s) selected
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-[#747B74] transition hover:bg-[#F3F8F1] hover:text-[#252A25]"
            aria-label="Close cart"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F3F8F1] text-[#548B55]">
                <ShoppingBag className="h-6 w-6" />
              </div>
              <p className="font-heading text-base font-semibold text-[#252A25]">
                Your cart is empty
              </p>
              <p className="mt-1 max-w-xs text-sm text-[#747B74]">
                Browse our fresh menu and tap Add on any dish to begin your order.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {items.map((item) => {
                const lineUnit = item.unit_price + item.options_price_delta;
                return (
                  <div
                    key={item.cart_key}
                    className={`rounded-2xl border p-3.5 ${
                      item.is_available
                        ? 'border-[#E5EDE3] bg-[#FFFFFF]'
                        : 'border-[#F3CACA] bg-[#FDF1F1]'
                    }`}
                  >
                    <div className="flex gap-3">
                      <FoodImage
                        src={item.image_url}
                        alt={item.name}
                        className="h-16 w-16 shrink-0 rounded-xl border border-[#E5EDE3]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-medium text-[#252A25]">{item.name}</p>
                          <button
                            type="button"
                            onClick={() => removeItem(item.cart_key)}
                            className="rounded-lg p-1 text-[#747B74] transition hover:bg-[#FDF1F1] hover:text-[#9F2B2B]"
                            aria-label={`Remove ${item.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        {item.selected_options.length > 0 && (
                          <p className="mt-0.5 text-xs text-[#747B74]">
                            {item.selected_options.map((opt) => opt.label).join(' · ')}
                          </p>
                        )}
                        {item.special_instructions && (
                          <p className="mt-0.5 text-xs italic text-[#747B74]">
                            Note: {item.special_instructions}
                          </p>
                        )}
                        {!item.is_available && (
                          <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#9F2B2B]">
                            <AlertCircle className="h-3.5 w-3.5" />
                            Currently unavailable — remove to checkout
                          </p>
                        )}

                        <div className="mt-3 flex items-center justify-between">
                          <div className="inline-flex items-center rounded-xl border border-[#E5EDE3] bg-[#F3F8F1]">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.cart_key, item.quantity - 1)}
                              className="p-1.5 text-[#244B32] transition hover:bg-[#E5EDE3]/60 rounded-l-xl"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-[28px] text-center text-xs font-semibold tabular-nums text-[#252A25]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.cart_key, item.quantity + 1)}
                              className="p-1.5 text-[#244B32] transition hover:bg-[#E5EDE3]/60 rounded-r-xl"
                              aria-label="Increase quantity"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <span className="text-sm font-semibold tabular-nums text-[#252A25]">
                            {formatPKR(lineUnit * item.quantity)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-[#E5EDE3] bg-[#F3F8F1]/60 p-5">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#5C635C]">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatPKR(subtotal)}</span>
              </div>
              {taxAmount > 0 && (
                <div className="flex justify-between text-[#5C635C]">
                  <span>Tax ({taxPercent}%)</span>
                  <span className="tabular-nums">{formatPKR(taxAmount)}</span>
                </div>
              )}
              {serviceAmount > 0 && (
                <div className="flex justify-between text-[#5C635C]">
                  <span>Service Charge ({serviceChargePercent}%)</span>
                  <span className="tabular-nums">{formatPKR(serviceAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#E5EDE3] pt-2.5 font-heading text-base font-semibold text-[#244B32]">
                <span>Estimated Total</span>
                <span className="tabular-nums">{formatPKR(total)}</span>
              </div>
            </div>

            {!isAcceptingOrders && (
              <p className="mt-3 rounded-xl border border-[#F3DFB1] bg-[#FEF7E6] px-3 py-2 text-xs text-[#8A5A10]">
                Online ordering is temporarily paused. Please check back soon.
              </p>
            )}

            <button
              type="button"
              disabled={!isAcceptingOrders || hasUnavailable}
              onClick={() => {
                onClose();
                navigate('/checkout');
              }}
              className="btn-accent mt-4 flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-medium shadow-sm"
            >
              Proceed to Checkout
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
