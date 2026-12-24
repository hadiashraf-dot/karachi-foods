import { Minus, Plus, Trash2, X, ShoppingBag, AlertCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { formatPKR } from '../../lib/format';
import { FoodImage } from '../ui/FoodImage';
import type { RestaurantSettings } from '../../types/database';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  settings?: RestaurantSettings | null;
}

export function CartDrawer({ open, onClose, settings }: CartDrawerProps) {
  const navigate = useNavigate();
  const { items, subtotal, updateQuantity, removeItem, updateInstructions, tableCode } = useCart();

  if (!open) return null;

  const hasUnavailable = items.some((i) => !i.is_available);
  const taxPercent = Number(settings?.tax_percent) || 0;
  const servicePercent = Number(settings?.service_charge_percent) || 0;
  const taxAmount = Math.round(subtotal * (taxPercent / 100));
  const serviceAmount = Math.round(subtotal * (servicePercent / 100));
  const grandTotal = subtotal + taxAmount + serviceAmount;
  const acceptingOrders = settings ? settings.is_accepting_orders : true;

  const handleCheckout = () => {
    if (items.length === 0 || hasUnavailable || !acceptingOrders) return;
    onClose();
    navigate('/checkout');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping cart"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-[#27272E] bg-[#0F0F12] shadow-2xl shadow-black/70"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#27272E] bg-[#141417] px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#F5F5F4]">Your Order</h2>
            <p className="text-xs text-[#A1A1AA]">
              {tableCode ? `Table ${tableCode}` : 'Dine-In or Takeaway'}
              {items.length > 0 ? ` · ${items.reduce((s, i) => s + i.quantity, 0)} items` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#A1A1AA] transition-colors hover:bg-[#1C1C21] hover:text-[#F5F5F4]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto px-5 py-4 kds-scroll">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                <ShoppingBag className="h-6 w-6" />
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold text-[#F5F5F4]">
                Your cart is empty
              </h3>
              <p className="mt-1 max-w-xs text-sm text-[#A1A1AA]">
                Browse the menu and tap any dish to add it to your order.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-6 min-h-[44px] rounded-xl bg-accent px-6 py-2.5 text-sm font-semibold text-accent-ink transition-colors"
              >
                Browse Menu
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {hasUnavailable && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-sm text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Remove unavailable items before proceeding to checkout.</span>
                </div>
              )}

              {items.map((item) => {
                const lineUnit = item.unit_price + item.options_price_delta;
                const lineTotal = lineUnit * item.quantity;
                return (
                  <div
                    key={item.cart_key}
                    className={`rounded-2xl border p-3.5 ${
                      item.is_available
                        ? 'border-[#27272E] bg-[#141417]'
                        : 'border-rose-500/40 bg-rose-500/5'
                    }`}
                  >
                    <div className="flex gap-3">
                      <FoodImage
                        src={item.image_url}
                        alt={item.name}
                        className="h-16 w-16 shrink-0 rounded-xl border border-[#27272E]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold leading-snug text-[#F5F5F4]">
                            {item.name}
                          </h3>
                          <button
                            type="button"
                            onClick={() => removeItem(item.cart_key)}
                            aria-label={`Remove ${item.name}`}
                            className="rounded-lg p-1 text-[#71717A] transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        {!item.is_available && (
                          <p className="mt-0.5 text-xs font-medium text-rose-300">
                            Currently unavailable — please remove
                          </p>
                        )}

                        {item.selected_options.length > 0 && (
                          <p className="mt-0.5 text-xs text-[#A1A1AA]">
                            {item.selected_options.map((o) => o.label).join(' · ')}
                          </p>
                        )}

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center rounded-lg border border-[#35353E] bg-[#1C1C21]">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.cart_key, item.quantity - 1)}
                              aria-label="Decrease quantity"
                              className="flex h-8 w-8 items-center justify-center text-[#F5F5F4] transition-colors hover:text-accent"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-6 text-center text-xs font-semibold text-[#F5F5F4] tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.cart_key, item.quantity + 1)}
                              aria-label="Increase quantity"
                              className="flex h-8 w-8 items-center justify-center text-[#F5F5F4] transition-colors hover:text-accent"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <span className="text-sm font-semibold text-accent tabular-nums">
                            {formatPKR(lineTotal)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={item.special_instructions}
                      onChange={(e) => updateInstructions(item.cart_key, e.target.value)}
                      placeholder="Add kitchen note for this item..."
                      maxLength={300}
                      className="ring-accent mt-3 w-full rounded-lg border border-[#27272E] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F5F5F4] placeholder:text-[#71717A] focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Summary */}
        {items.length > 0 && (
          <div className="border-t border-[#27272E] bg-[#141417] px-5 py-4">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#A1A1AA]">
                <span>Subtotal</span>
                <span className="tabular-nums text-[#F5F5F4]">{formatPKR(subtotal)}</span>
              </div>
              {taxPercent > 0 && (
                <div className="flex justify-between text-[#A1A1AA]">
                  <span>Tax ({taxPercent}%)</span>
                  <span className="tabular-nums text-[#F5F5F4]">{formatPKR(taxAmount)}</span>
                </div>
              )}
              {servicePercent > 0 && (
                <div className="flex justify-between text-[#A1A1AA]">
                  <span>Service Charge ({servicePercent}%)</span>
                  <span className="tabular-nums text-[#F5F5F4]">{formatPKR(serviceAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#27272E] pt-2.5 text-base font-bold text-[#F5F5F4]">
                <span>Total</span>
                <span className="tabular-nums text-accent">{formatPKR(grandTotal)}</span>
              </div>
            </div>

            {!acceptingOrders && (
              <p className="mt-3 text-center text-xs font-medium text-rose-300">
                The restaurant is currently paused for new orders.
              </p>
            )}

            <button
              type="button"
              disabled={hasUnavailable || !acceptingOrders}
              onClick={handleCheckout}
              className="mt-4 flex min-h-[48px] w-full items-center justify-center rounded-xl bg-accent px-5 py-3 text-sm font-bold text-accent-ink transition-colors disabled:cursor-not-allowed disabled:opacity-40"
            >
              Proceed to Checkout
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
