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
      className="fixed inset-0 z-50 flex justify-end bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping cart"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-[#2D2A2E] bg-[#161517] shadow-2xl shadow-black/80"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#2D2A2E] bg-[#1C1B1D] px-6 py-5">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#F5F0E8]">Your Order</h2>
            <p className="mt-0.5 text-xs text-[#AAA4A0]">
              {tableCode ? `Table ${tableCode}` : 'Dine-In or Takeaway'}
              {items.length > 0 ? ` · ${items.reduce((s, i) => s + i.quantity, 0)} items` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#AAA4A0] transition-colors hover:bg-[#242225] hover:text-[#F5F0E8]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Cart Items */}
        <div className="kds-scroll flex-1 overflow-y-auto px-6 py-5">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-[#C58B68]/30 bg-[#C58B68]/10 text-[#C58B68]">
                <ShoppingBag className="h-6 w-6" />
              </div>
              <h3 className="mt-5 font-display text-xl font-semibold text-[#F5F0E8]">
                Your table order is empty
              </h3>
              <p className="mt-1.5 max-w-xs text-sm text-[#AAA4A0]">
                Explore the menu and select any dish to begin your order.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="bg-accent mt-6 min-h-[44px] rounded-lg px-6 py-2.5 text-sm font-semibold text-accent-ink transition-colors"
              >
                Browse Menu
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#2D2A2E]">
              {hasUnavailable && (
                <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-[#7A263A]/50 bg-[#7A263A]/15 p-3.5 text-sm text-rose-200">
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
                    className={`py-4 first:pt-0 ${
                      !item.is_available ? 'opacity-80' : ''
                    }`}
                  >
                    <div className="flex gap-3.5">
                      <FoodImage
                        src={item.image_url}
                        alt={item.name}
                        className="h-16 w-16 shrink-0 rounded-lg border border-[#2D2A2E]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-display text-base font-medium leading-snug text-[#F5F0E8]">
                            {item.name}
                          </h3>
                          <button
                            type="button"
                            onClick={() => removeItem(item.cart_key)}
                            aria-label={`Remove ${item.name}`}
                            className="rounded-lg p-1 text-[#7D7672] transition-colors hover:bg-[#7A263A]/20 hover:text-rose-200"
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
                          <p className="mt-0.5 text-xs text-[#AAA4A0]">
                            {item.selected_options.map((o) => o.label).join(' · ')}
                          </p>
                        )}

                        <div className="mt-3 flex items-center justify-between gap-2">
                          <div className="flex items-center rounded-lg border border-[#3F393D] bg-[#1C1B1D]">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.cart_key, item.quantity - 1)}
                              aria-label="Decrease quantity"
                              className="flex h-8 w-8 items-center justify-center text-[#F5F0E8] transition-colors hover:text-[#C58B68]"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-7 text-center font-mono text-xs font-semibold text-[#F5F0E8] tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.cart_key, item.quantity + 1)}
                              aria-label="Increase quantity"
                              className="flex h-8 w-8 items-center justify-center text-[#F5F0E8] transition-colors hover:text-[#C58B68]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <span className="font-mono text-sm font-semibold text-[#C58B68] tabular-nums">
                            {formatPKR(lineTotal)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={item.special_instructions}
                      onChange={(e) => updateInstructions(item.cart_key, e.target.value)}
                      placeholder="Add kitchen note for this dish..."
                      maxLength={300}
                      className="ring-accent mt-3 w-full rounded-lg border border-[#2D2A2E] bg-[#111112] px-3 py-2 text-xs text-[#F5F0E8] placeholder:text-[#7D7672] focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Summary */}
        {items.length > 0 && (
          <div className="border-t border-[#2D2A2E] bg-[#1C1B1D] px-6 py-5">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between text-[#AAA4A0]">
                <span>Subtotal</span>
                <span className="font-mono text-[#F5F0E8] tabular-nums">{formatPKR(subtotal)}</span>
              </div>
              {taxPercent > 0 && (
                <div className="flex justify-between text-[#AAA4A0]">
                  <span>Tax ({taxPercent}%)</span>
                  <span className="font-mono text-[#F5F0E8] tabular-nums">{formatPKR(taxAmount)}</span>
                </div>
              )}
              {servicePercent > 0 && (
                <div className="flex justify-between text-[#AAA4A0]">
                  <span>Service Charge ({servicePercent}%)</span>
                  <span className="font-mono text-[#F5F0E8] tabular-nums">{formatPKR(serviceAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#2D2A2E] pt-3 text-base font-semibold text-[#F5F0E8]">
                <span className="font-display text-lg">Total</span>
                <span className="font-mono text-[#C58B68] tabular-nums">{formatPKR(grandTotal)}</span>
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
              className="bg-accent mt-4 flex min-h-[48px] w-full items-center justify-center rounded-lg px-5 py-3 text-sm font-semibold text-accent-ink transition-colors disabled:cursor-not-allowed disabled:opacity-40"
            >
              Proceed to Checkout
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
