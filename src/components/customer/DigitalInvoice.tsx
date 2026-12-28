import React from 'react';
import { Printer, Phone, MapPin, CheckCircle2, Clock, AlertCircle, Banknote } from 'lucide-react';
import {
  formatOrderDateTime,
  formatPKR,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_META,
} from '../../lib/format';
import { getBrandInitial, useBranding } from '../../context/BrandingContext';
import { sanitizeImageUrl } from '../../lib/validation';
import type { PublicTrackedOrder } from '../../types/database';

interface DigitalInvoiceProps {
  order: PublicTrackedOrder;
  showPrintButton?: boolean;
}

export function DigitalInvoice({ order, showPrintButton = true }: DigitalInvoiceProps) {
  const { branding } = useBranding();
  const restaurantName = order.restaurant_name || branding.restaurantName;
  const logoUrl = sanitizeImageUrl(order.restaurant_logo_url || branding.logoUrl);
  const paymentStatus = order.payment_status || 'unpaid';
  const payMeta = PAYMENT_STATUS_META[paymentStatus];
  const orderMeta = ORDER_STATUS_META[order.status];

  const payIcon =
    paymentStatus === 'paid' ? (
      <CheckCircle2 className="h-3.5 w-3.5" />
    ) : paymentStatus === 'pending_verification' ? (
      <Clock className="h-3.5 w-3.5" />
    ) : paymentStatus === 'rejected' ? (
      <AlertCircle className="h-3.5 w-3.5" />
    ) : (
      <Banknote className="h-3.5 w-3.5" />
    );

  return (
    <div className="print-invoice-surface overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] shadow-sm">
      {/* Header Band */}
      <div className="flex flex-col gap-4 border-b border-[#E5EDE3] bg-[#F3F8F1] px-6 py-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={restaurantName}
              className="h-12 w-12 shrink-0 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#244B32] font-heading text-lg font-semibold text-white">
              {getBrandInitial(restaurantName)}
            </div>
          )}
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#548B55]">
              Digital Bill / Receipt
            </p>
            <h2 className="font-heading text-xl font-semibold text-[#252A25]">
              {restaurantName}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#747B74]">
              {order.restaurant_address && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#548B55]" />
                  {order.restaurant_address}
                </span>
              )}
              {order.restaurant_phone && (
                <span className="inline-flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5 text-[#548B55]" />
                  {order.restaurant_phone}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="text-left sm:text-right">
          <p className="text-xs font-medium text-[#747B74]">Order Number</p>
          <p className="font-heading text-2xl font-semibold tabular-nums text-[#244B32]">
            {order.order_number}
          </p>
          <p className="mt-0.5 text-xs text-[#747B74]">{formatOrderDateTime(order.created_at)}</p>
        </div>
      </div>

      {/* Order & Customer Details */}
      <div className="grid grid-cols-1 gap-4 border-b border-[#E5EDE3] px-6 py-5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#747B74]">Customer</p>
          <p className="mt-1 text-sm font-medium text-[#252A25]">{order.customer_name}</p>
          {order.customer_phone_masked && (
            <p className="mt-0.5 text-xs tabular-nums text-[#747B74]">{order.customer_phone_masked}</p>
          )}
        </div>

        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#747B74]">Service</p>
          <p className="mt-1 text-sm font-medium text-[#252A25]">
            {order.order_type === 'dine_in'
              ? `Dine-In · Table ${order.table_code_snapshot || '—'}`
              : 'Takeaway / Pickup'}
          </p>
          <span
            className={`mt-1 inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${orderMeta.bgClass} ${orderMeta.borderClass} ${orderMeta.textClass}`}
          >
            {orderMeta.customerLabel}
          </span>
        </div>

        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#747B74]">
            Payment Method
          </p>
          <p className="mt-1 text-sm font-medium text-[#252A25]">
            {PAYMENT_METHOD_LABELS[order.payment_method] || order.payment_method}
          </p>
        </div>

        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#747B74]">
            Payment Status
          </p>
          <span
            className={`mt-1.5 inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${payMeta.bgClass} ${payMeta.borderClass} ${payMeta.textClass}`}
          >
            {payIcon}
            {payMeta.label}
          </span>
          {paymentStatus === 'rejected' && (
            <p className="mt-1 text-xs text-[#9F2B2B]">
              Payment could not be verified. Please contact restaurant staff or pay at the counter.
            </p>
          )}
        </div>
      </div>

      {/* Itemized Table */}
      <div className="overflow-x-auto px-6 py-5">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[#E5EDE3] text-xs font-medium uppercase tracking-wider text-[#747B74]">
              <th className="pb-3 pr-4">Item</th>
              <th className="pb-3 px-2 text-center">Qty</th>
              <th className="pb-3 px-2 text-right">Unit Price</th>
              <th className="pb-3 pl-4 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EEF3EC]">
            {order.items.map((item) => (
              <tr key={item.id}>
                <td className="py-3.5 pr-4 align-top">
                  <p className="font-medium text-[#252A25]">{item.item_name_snapshot}</p>
                  {item.selected_options_json && item.selected_options_json.length > 0 && (
                    <p className="mt-0.5 text-xs text-[#747B74]">
                      {item.selected_options_json.map((o) => o.label).join(' · ')}
                    </p>
                  )}
                  {item.special_instructions && (
                    <p className="mt-0.5 text-xs italic text-[#747B74]">
                      Note: {item.special_instructions}
                    </p>
                  )}
                </td>
                <td className="py-3.5 px-2 text-center align-top tabular-nums text-[#252A25]">
                  {item.quantity}
                </td>
                <td className="py-3.5 px-2 text-right align-top tabular-nums text-[#5C635C]">
                  {formatPKR(item.unit_price_snapshot + item.options_price_delta)}
                </td>
                <td className="py-3.5 pl-4 text-right align-top font-medium tabular-nums text-[#252A25]">
                  {formatPKR(item.line_total)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Totals */}
      <div className="border-t border-[#E5EDE3] bg-[#FAFCF9] px-6 py-5">
        <div className="ml-auto max-w-xs space-y-2 text-sm">
          <div className="flex items-center justify-between text-[#5C635C]">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatPKR(order.subtotal)}</span>
          </div>
          {order.tax_amount > 0 && (
            <div className="flex items-center justify-between text-[#5C635C]">
              <span>Tax</span>
              <span className="tabular-nums">{formatPKR(order.tax_amount)}</span>
            </div>
          )}
          {order.service_charge_amount > 0 && (
            <div className="flex items-center justify-between text-[#5C635C]">
              <span>Service Charge</span>
              <span className="tabular-nums">{formatPKR(order.service_charge_amount)}</span>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-[#E5EDE3] pt-3 font-heading text-base font-semibold text-[#244B32]">
            <span>Total Payable</span>
            <span className="tabular-nums">{formatPKR(order.total_amount)}</span>
          </div>
        </div>

        <div className="mt-5 flex flex-col items-start justify-between gap-3 border-t border-[#E5EDE3] pt-4 sm:flex-row sm:items-center">
          <p className="text-xs text-[#747B74]">
            Tracking Code:{' '}
            <span className="font-medium tabular-nums text-[#252A25]">{order.tracking_code}</span>
          </p>
          {showPrintButton && (
            <button
              type="button"
              onClick={() => window.print()}
              className="print:hidden inline-flex items-center gap-2 rounded-xl border border-[#D5E6D2] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#244B32] transition hover:bg-[#F3F8F1]"
            >
              <Printer className="h-4 w-4" />
              Print / Download Bill
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
