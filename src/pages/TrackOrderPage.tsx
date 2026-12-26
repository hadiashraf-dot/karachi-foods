import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Star,
  AlertCircle,
  MessageSquareHeart,
  ReceiptText,
} from 'lucide-react';
import { fetchOrderByCode, subscribeToOrderTracking } from '../services/orderService';
import {
  saveActiveDineInOrder,
  submitCustomerReview,
  updateCustomerReview,
} from '../services/featureService';
import { isSupabaseConfigured } from '../services/supabase';
import { useToast } from '../context/ToastContext';
import { useBranding } from '../context/BrandingContext';
import {
  DEFAULT_RESTAURANT_SLUG,
  formatOrderDateTime,
  ORDER_STATUS_META,
  ORDER_TRACKING_STEPS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_META,
} from '../lib/format';
import { CallWaiterButton } from '../components/customer/CallWaiterButton';
import { DigitalInvoice } from '../components/customer/DigitalInvoice';
import { SupabaseNotice } from '../components/ui/SupabaseNotice';
import type { PublicTrackedOrder } from '../types/database';

const RATING_LABELS: Record<number, string> = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent',
};

export function TrackOrderPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCode = searchParams.get('code') || '';
  const { showToast } = useToast();
  const { branding } = useBranding();

  const [inputCode, setInputCode] = useState(initialCode);
  const [order, setOrder] = useState<PublicTrackedOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showInvoice, setShowInvoice] = useState(false);

  // Review state
  const [rating, setRating] = useState<number>(0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [feedback, setFeedback] = useState('');
  const [editingReview, setEditingReview] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const loadOrder = useCallback(async (code: string, quiet = false) => {
    const clean = code.trim();
    if (!clean || !isSupabaseConfigured) return;
    if (!quiet) {
      setLoading(true);
      setError(null);
      setNotFound(false);
    }
    try {
      const result = await fetchOrderByCode(clean);
      if (!result) {
        setOrder(null);
        setNotFound(true);
      } else {
        setOrder(result);
        setNotFound(false);
        if (result.order_type === 'dine_in' && result.table_code_snapshot) {
          saveActiveDineInOrder({
            orderId: result.id,
            orderNumber: result.order_number,
            trackingCode: result.tracking_code,
            tableCode: result.table_code_snapshot,
          });
        }
      }
    } catch (err) {
      if (!quiet) {
        setError(err instanceof Error ? err.message : 'Unable to fetch order status.');
      }
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialCode) {
      void loadOrder(initialCode);
    }
  }, [initialCode, loadOrder]);

  useEffect(() => {
    if (!order?.tracking_code) return;
    const unsub = subscribeToOrderTracking(order.tracking_code, () => {
      void loadOrder(order.tracking_code, true);
    });
    return unsub;
  }, [order?.tracking_code, loadOrder]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputCode.trim();
    if (!clean) return;
    setSearchParams({ code: clean });
    void loadOrder(clean);
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setReviewError(null);
    if (rating < 1 || rating > 5) {
      setReviewError('Please choose a star rating from 1 to 5.');
      return;
    }
    setSubmittingReview(true);
    try {
      const saved = editingReview
        ? await updateCustomerReview(order.tracking_code, rating, feedback)
        : await submitCustomerReview(order.tracking_code, rating, feedback);
      setOrder((prev) => (prev ? { ...prev, review: saved } : prev));
      setFeedback('');
      setRating(0);
      setEditingReview(false);
      showToast(
        editingReview ? 'Your review has been updated. Thank you!' : 'Thank you for your review!',
        'success'
      );
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Unable to submit review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const startEditReview = () => {
    if (!order?.review) return;
    setRating(order.review.rating);
    setFeedback(order.review.feedback || '');
    setReviewError(null);
    setEditingReview(true);
  };

  const currentStepIdx = order ? ORDER_TRACKING_STEPS.indexOf(order.status) : -1;
  // Use the exact Google review URL configured in restaurant settings (never invent one)
  const rawGoogleUrl = (order?.google_review_url ?? branding.googleReviewUrl ?? '').trim();
  const googleReviewUrl = /^https?:\/\//i.test(rawGoogleUrl) ? rawGoogleUrl : '';
  const reviewsEnabled = order ? order.reviews_enabled !== false : branding.reviewsEnabled;
  const waiterCallsEnabled = order ? order.waiter_calls_enabled !== false : true;

  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen bg-[#F3F8F1]/60 px-4 py-10">
        <SupabaseNotice
          title="Order tracking unavailable"
          description="Live order tracking requires a connected Supabase database. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable tracking."
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F3F8F1]/60 pb-16 text-[#252A25]">
      <header className="print:hidden sticky top-0 z-20 border-b border-[#E5EDE3] bg-[#FFFFFF]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:px-6">
          <Link
            to={
              order?.order_type === 'dine_in' && order.table_code_snapshot
                ? `/menu/${DEFAULT_RESTAURANT_SLUG}?table=${encodeURIComponent(order.table_code_snapshot)}`
                : `/menu/${DEFAULT_RESTAURANT_SLUG}`
            }
            className="inline-flex items-center gap-2 text-sm font-medium text-[#5C635C] transition hover:text-[#244B32]"
          >
            <ArrowLeft className="h-4 w-4" />
            Menu
          </Link>
          <span className="font-heading text-base font-semibold text-[#252A25]">Track Order</span>
          <div className="w-16" />
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        {/* Search Box */}
        <section className="print:hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs">
          <h1 className="font-heading text-2xl font-semibold text-[#252A25]">
            Track Your Order
          </h1>
          <p className="mt-1 text-sm text-[#747B74]">
            Enter the full tracking code from your confirmation screen or digital bill (e.g. DF-1001-A9B2C3).
          </p>
          <form onSubmit={handleSearch} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#747B74]" />
              <input
                type="text"
                value={inputCode}
                onChange={(e) => setInputCode(e.target.value.toUpperCase())}
                placeholder="DF-1001-A9B2C3"
                className="w-full rounded-xl border border-[#E5EDE3] bg-[#F3F8F1]/40 py-2.5 pl-10 pr-4 text-sm font-medium tracking-wider text-[#252A25] placeholder:font-normal placeholder:tracking-normal placeholder:text-[#9AA19A] focus:border-[#548B55] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !inputCode.trim()}
              className="btn-accent inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Check Status'}
            </button>
          </form>
        </section>

        {error && (
          <div className="rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] p-4 text-sm text-[#9F2B2B]">
            {error}
          </div>
        )}

        {notFound && (
          <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-8 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-[#747B74]" />
            <p className="mt-2 font-heading text-base font-semibold text-[#252A25]">
              Order not found
            </p>
            <p className="mt-1 text-sm text-[#747B74]">
              Please double-check that you entered the complete tracking code including the 6-character suffix.
            </p>
          </div>
        )}

        {order && (
          <>
            {/* Status Progress Card */}
            <section className="print:hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-6 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-[#747B74]">
                    {order.restaurant_name}
                  </p>
                  <h2 className="mt-0.5 font-heading text-2xl font-semibold tabular-nums text-[#244B32]">
                    {order.order_number}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#747B74]">
                    {formatOrderDateTime(order.created_at)} ·{' '}
                    {order.order_type === 'dine_in'
                      ? `Table ${order.table_code_snapshot || '—'}`
                      : 'Takeaway'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadOrder(order.tracking_code)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] px-3 py-2 text-xs font-medium text-[#5C635C] hover:bg-[#F3F8F1]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowInvoice((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#D5E6D2] bg-[#F3F8F1] px-3 py-2 text-xs font-medium text-[#244B32] hover:bg-[#E9F2E5]"
                  >
                    <ReceiptText className="h-3.5 w-3.5" />
                    {showInvoice ? 'Hide Bill' : 'Digital Bill'}
                  </button>
                </div>
              </div>

              {/* Payment Status Summary */}
              {(() => {
                const payStatus = order.payment_status || 'unpaid';
                const pMeta = PAYMENT_STATUS_META[payStatus];
                return (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5EDE3] bg-[#FAFCF9] px-4 py-3 text-xs">
                    <span className="text-[#5C635C]">
                      Payment:{' '}
                      <strong className="text-[#252A25]">
                        {PAYMENT_METHOD_LABELS[order.payment_method] || order.payment_method}
                      </strong>
                      {order.payment_reference && ` · Ref ${order.payment_reference}`}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-medium ${pMeta.bgClass} ${pMeta.borderClass} ${pMeta.textClass}`}
                    >
                      {pMeta.label}
                    </span>
                  </div>
                );
              })()}

              {/* Progress Steps */}
              {order.status === 'cancelled' ? (
                <div className="mt-6 rounded-xl border border-[#F3CACA] bg-[#FDF1F1] p-4 text-sm text-[#9F2B2B]">
                  This order was cancelled. Please contact the restaurant if you have any questions.
                </div>
              ) : (
                <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-5">
                  {ORDER_TRACKING_STEPS.map((step, idx) => {
                    const completed = idx <= currentStepIdx;
                    const meta = ORDER_STATUS_META[step];
                    return (
                      <div
                        key={step}
                        className={`rounded-xl border p-3 text-left sm:text-center transition ${
                          completed
                            ? 'border-[#B8DCB9] bg-[#F3F8F1]'
                            : 'border-[#E5EDE3] bg-[#FFFFFF]'
                        }`}
                      >
                        <div
                          className={`mb-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                            completed
                              ? 'bg-[#548B55] text-white'
                              : 'bg-[#EEF3EC] text-[#747B74]'
                          }`}
                        >
                          {completed ? <CheckCircle2 className="h-4 w-4" /> : idx + 1}
                        </div>
                        <p
                          className={`text-xs font-medium ${
                            completed ? 'text-[#244B32]' : 'text-[#747B74]'
                          }`}
                        >
                          {meta.customerLabel}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Prominent Call Waiter banner for Active Dine-In Orders (Hidden for Takeaway) */}
            {order.order_type === 'dine_in' &&
              order.table_code_snapshot &&
              waiterCallsEnabled &&
              order.status !== 'completed' &&
              order.status !== 'cancelled' && (
                <div className="print:hidden">
                  <CallWaiterButton
                    tableCode={order.table_code_snapshot}
                    orderId={order.id}
                    orderNumber={order.order_number}
                    trackingCode={order.tracking_code}
                    variant="banner"
                  />
                </div>
              )}

            {/* Printable Digital Invoice */}
            {showInvoice && <DigitalInvoice order={order} />}

            {/* Rate Your Experience (Shown ONLY after order is Completed) */}
            {order.status === 'completed' && reviewsEnabled && (
              <section className="print:hidden rounded-2xl border border-[#C8DFC6] bg-[#FFFFFF] p-6 shadow-xs">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F3F8F1] text-[#548B55]">
                    <MessageSquareHeart className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-heading text-lg font-semibold text-[#252A25]">
                      Rate Your Experience
                    </h3>
                    <p className="mt-0.5 text-sm text-[#747B74]">
                      We hope you enjoyed your meal from {order.restaurant_name}. Share your honest feedback with our team.
                    </p>
                  </div>
                </div>

                {order.review && !editingReview ? (
                  <div className="mt-5 space-y-4">
                    <div className="rounded-xl border border-[#B8DCB9] bg-[#F3F8F1]/80 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`h-4.5 w-4.5 ${
                                s <= order.review!.rating
                                  ? 'fill-[#548B55] text-[#548B55]'
                                  : 'text-[#C9D6C6]'
                              }`}
                            />
                          ))}
                          <span className="ml-2 text-xs font-semibold text-[#244B32]">
                            Thank you! ({order.review.rating}/5)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={startEditReview}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#548B55] hover:text-[#244B32]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit Review
                        </button>
                      </div>
                      <p className="mt-1.5 text-xs text-[#5C635C]">
                        Your feedback for Order {order.order_number} has been saved with our team.
                      </p>
                      {order.review.feedback && (
                        <p className="mt-2.5 text-sm leading-relaxed text-[#252A25]">
                          {order.review.feedback}
                        </p>
                      )}
                      {order.review.admin_response && (
                        <div className="mt-3 rounded-lg border border-[#D5E6D2] bg-[#FFFFFF] p-3 text-xs">
                          <p className="font-medium text-[#244B32]">
                            Response from {order.restaurant_name}
                          </p>
                          <p className="mt-1 text-[#5C635C]">{order.review.admin_response}</p>
                        </div>
                      )}
                    </div>

                    {/* Optional, UNGATED Google Review link shown AFTER internal review submission */}
                    {googleReviewUrl && (
                      <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-[#E5EDE3] bg-[#FAFCF9] p-4 sm:flex-row sm:items-center">
                        <p className="text-xs text-[#5C635C]">
                          Would you also like to share your experience on Google?
                        </p>
                        <a
                          href={googleReviewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-[#D5E6D2] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#244B32] transition hover:bg-[#F3F8F1]"
                        >
                          Review us on Google
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    )}
                  </div>
                ) : (
                  <form onSubmit={handleReviewSubmit} className="mt-5 space-y-4">
                    <div>
                      <p className="mb-2 text-xs font-medium text-[#5C635C]">Your Rating</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[1, 2, 3, 4, 5].map((star) => {
                          const active = star <= (hoverRating || rating);
                          return (
                            <button
                              key={star}
                              type="button"
                              onMouseEnter={() => setHoverRating(star)}
                              onMouseLeave={() => setHoverRating(0)}
                              onClick={() => setRating(star)}
                              className="rounded-lg p-1 transition hover:bg-[#F3F8F1]"
                              aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                            >
                              <Star
                                className={`h-7 w-7 transition ${
                                  active
                                    ? 'fill-[#548B55] text-[#548B55]'
                                    : 'text-[#CBD6C9]'
                                }`}
                              />
                            </button>
                          );
                        })}
                        {(hoverRating || rating) > 0 && (
                          <span className="ml-2 text-xs font-medium text-[#244B32]">
                            {hoverRating || rating}/5 · {RATING_LABELS[hoverRating || rating]}
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#5C635C]">
                        Written Feedback (optional)
                      </label>
                      <textarea
                        rows={3}
                        value={feedback}
                        onChange={(e) => setFeedback(e.target.value)}
                        placeholder="Tell us about the food quality, packaging, or service..."
                        maxLength={1000}
                        className="w-full rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#252A25] placeholder:text-[#9AA19A] focus:border-[#548B55] focus:outline-none focus:ring-2 focus:ring-[#548B55]/15"
                      />
                    </div>

                    {reviewError && (
                      <p className="rounded-xl border border-[#F3CACA] bg-[#FDF1F1] px-3 py-2 text-xs text-[#9F2B2B]">
                        {reviewError}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={submittingReview || rating < 1}
                        className="btn-accent inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium disabled:opacity-60"
                      >
                        {submittingReview && <Loader2 className="h-4 w-4 animate-spin" />}
                        {editingReview ? 'Save Changes' : 'Submit Review'}
                      </button>
                      {editingReview && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingReview(false);
                            setReviewError(null);
                          }}
                          className="rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-4 py-2.5 text-sm font-medium text-[#5C635C] hover:bg-[#F3F8F1]"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </form>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
