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
      className="fixed inset-0 z-50 flex justify-end bg-[#2C1C14]/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping cart"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col bg-[#FAF7F2] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E6DDD1] bg-white px-5 py-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#2C1C14]">Your Order</h2>
            <p className="text-xs text-[#6B584C]">
              {tableCode ? `Table ${tableCode}` : 'Dine-In or Takeaway'}
              {items.length > 0 ? ` · ${items.reduce((s, i) => s + i.quantity, 0)} items` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#6B584C] transition-colors hover:bg-[#F3EDE3] hover:text-[#2C1C14]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EFE6DB] text-[#79523D]">
                <ShoppingBag className="h-6 w-6" />
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold text-[#2C1C14]">
                Your cart is empty
              </h3>
              <p className="mt-1 max-w-xs text-sm text-[#6B584C]">
                Browse the menu and tap any dish to add it to your order.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-6 min-h-[44px] rounded-xl bg-[#79523D] px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#664432]"
              >
                Browse Menu
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {hasUnavailable && (
                <div className="flex items-start gap-2.5 rounded-xl border border-[#EBCACA] bg-[#FDF2F2] p-3 text-sm text-[#9B2C2C]">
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
                    className={`rounded-2xl border bg-white p-3.5 ${
                      item.is_available ? 'border-[#E6DDD1]' : 'border-[#EBCACA] bg-[#FFF9F9]'
                    }`}
                  >
                    <div className="flex gap-3">
                      <FoodImage
                        src={item.image_url}
                        alt={item.name}
                        className="h-16 w-16 shrink-0 rounded-xl"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold text-[#2C1C14] leading-snug">
                            {item.name}
                          </h3>
                          <button
                            type="button"
                            onClick={() => removeItem(item.cart_key)}
                            aria-label={`Remove ${item.name}`}
                            className="rounded-lg p-1 text-[#8E7C70] transition-colors hover:bg-[#FDF2F2] hover:text-[#9B2C2C]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        {!item.is_available && (
                          <p className="mt-0.5 text-xs font-medium text-[#9B2C2C]">
                            Currently unavailable — please remove
                          </p>
                        )}

                        {item.selected_options.length > 0 && (
                          <p className="mt-0.5 text-xs text-[#6B584C]">
                            {item.selected_options.map((o) => o.label).join(' · ')}
                          </p>
                        )}

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center rounded-lg border border-[#E6DDD1] bg-[#FAF7F2]">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.cart_key, item.quantity - 1)}
                              aria-label="Decrease quantity"
                              className="flex h-8 w-8 items-center justify-center text-[#2C1C14] hover:text-[#79523D]"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-6 text-center text-xs font-semibold tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.cart_key, item.quantity + 1)}
                              aria-label="Increase quantity"
                              className="flex h-8 w-8 items-center justify-center text-[#2C1C14] hover:text-[#79523D]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <span className="text-sm font-semibold text-[#79523D] tabular-nums">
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
                      className="mt-3 w-full rounded-lg border border-[#E6DDD1] bg-[#FAF7F2] px-3 py-1.5 text-xs text-[#2C1C14] placeholder:text-[#8E7C70] focus:border-[#79523D] focus:bg-white focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Summary */}
        {items.length > 0 && (
          <div className="border-t border-[#E6DDD1] bg-white px-5 py-4">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#6B584C]">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatPKR(subtotal)}</span>
              </div>
              {taxPercent > 0 && (
                <div className="flex justify-between text-[#6B584C]">
                  <span>Tax ({taxPercent}%)</span>
                  <span className="tabular-nums">{formatPKR(taxAmount)}</span>
                </div>
              )}
              {servicePercent > 0 && (
                <div className="flex justify-between text-[#6B584C]">
                  <span>Service Charge ({servicePercent}%)</span>
                  <span className="tabular-nums">{formatPKR(serviceAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#E6DDD1] pt-2 text-base font-semibold text-[#2C1C14]">
                <span>Total</span>
                <span className="tabular-nums">{formatPKR(grandTotal)}</span>
              </div>
            </div>

            {!acceptingOrders && (
              <p className="mt-3 text-center text-xs font-medium text-[#9B2C2C]">
                The restaurant is currently paused for new orders.
              </p>
            )}

            <button
              type="button"
              disabled={hasUnavailable || !acceptingOrders}
              onClick={handleCheckout}
              className="mt-4 flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#79523D] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#664432] disabled:cursor-not-allowed disabled:bg-[#C5A88E]"
            >
              Proceed to Checkout
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
