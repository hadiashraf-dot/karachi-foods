import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ExternalLink,
  MessageSquareHeart,
  RefreshCw,
  Send,
  Star,
} from 'lucide-react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { CardListSkeleton } from '../../components/ui/LoadingSkeleton';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useToast } from '../../context/ToastContext';
import { fetchRestaurantReviews, respondToCustomerReview } from '../../services/featureService';
import { formatOrderDateTime } from '../../lib/format';
import type { CustomerReview } from '../../types/database';

export function ReviewsPage() {
  const { profile, isAdmin } = useAuth();
  const { branding } = useBranding();
  const { showToast } = useToast();

  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draftReplies, setDraftReplies] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    if (!profile?.restaurant_id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchRestaurantReviews(profile.restaurant_id);
      setSupported(res.supported);
      setReviews(res.reviews);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load customer reviews.');
    } finally {
      setLoading(false);
    }
  }, [profile?.restaurant_id]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const handleReply = async (reviewId: string) => {
    const text = (draftReplies[reviewId] || '').trim();
    if (!text || !profile?.id) return;
    setSavingId(reviewId);
    try {
      await respondToCustomerReview(reviewId, text, profile.id);
      showToast('Response posted to review.', 'success');
      setDraftReplies((prev) => {
        const next = { ...prev };
        delete next[reviewId];
        return next;
      });
      await loadReviews();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save response.', 'error');
    } finally {
      setSavingId(null);
    }
  };

  const average =
    reviews.length > 0
      ? (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1)
      : '—';

  return (
    <StaffLayout
      title="Customer Reviews"
      subtitle="Read authentic guest feedback from completed orders and reply"
      actions={
        <div className="flex items-center gap-2">
          {branding.googleReviewUrl ? (
            <a
              href={branding.googleReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D5E6D2] bg-[#F3F8F1] px-3 py-2 text-xs font-medium text-[#244B32] hover:bg-[#E9F2E5]"
            >
              Google Link
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : (
            <Link
              to="/settings"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#5C635C] hover:bg-[#F3F8F1]"
            >
              Set Google Review URL
            </Link>
          )}
          <button
            type="button"
            onClick={() => void loadReviews()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#252A25] hover:bg-[#F3F8F1]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#548B55]" />
            Refresh
          </button>
        </div>
      }
    >
      {!supported && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-[#F3DFB1] bg-[#FEF7E6] p-4 text-sm text-[#8A5A10]">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-medium">Reviews migration required</p>
            <p className="mt-0.5 text-xs">
              Run <code className="font-mono">supabase/migrations/20261226_fresh_theme_payments_reviews_waiter.sql</code> in Supabase SQL Editor to enable customer reviews.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-6 rounded-2xl border border-[#F3CACA] bg-[#FDF1F1] p-4 text-sm text-[#9F2B2B]">
          {error}
        </div>
      )}

      {/* Summary Strip */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5">
          <p className="text-xs font-medium text-[#747B74]">Average Rating</p>
          <div className="mt-2 flex items-center gap-2">
            <span className="font-heading text-2xl font-semibold tabular-nums text-[#244B32]">
              {average}
            </span>
            <Star className="h-5 w-5 fill-[#548B55] text-[#548B55]" />
          </div>
        </div>
        <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5">
          <p className="text-xs font-medium text-[#747B74]">Total Reviews</p>
          <p className="mt-2 font-heading text-2xl font-semibold tabular-nums text-[#252A25]">
            {reviews.length}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5">
          <p className="text-xs font-medium text-[#747B74]">Replied</p>
          <p className="mt-2 font-heading text-2xl font-semibold tabular-nums text-[#252A25]">
            {reviews.filter((r) => Boolean(r.admin_response)).length}
          </p>
        </div>
      </div>

      {loading ? (
        <CardListSkeleton rows={4} />
      ) : reviews.length === 0 ? (
        <div className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-10 text-center">
          <MessageSquareHeart className="mx-auto mb-3 h-7 w-7 text-[#548B55]" />
          <p className="font-heading text-base font-semibold text-[#252A25]">
            No customer reviews yet
          </p>
          <p className="mt-1 text-sm text-[#747B74]">
            Reviews submitted by customers on completed orders appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {reviews.map((review) => (
            <article
              key={review.id}
              className="rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF] p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-[#252A25]">
                    {review.customer_name || 'Guest'}
                    {review.order_number && (
                      <span className="ml-2 text-xs font-normal text-[#747B74]">
                        Order {review.order_number}
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-[#747B74]">
                    {formatOrderDateTime(review.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      className={`h-4 w-4 ${
                        s <= review.rating
                          ? 'fill-[#548B55] text-[#548B55]'
                          : 'text-[#CBD6C9]'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {review.feedback && (
                <p className="mt-3 text-sm leading-relaxed text-[#252A25]">{review.feedback}</p>
              )}

              {review.admin_response && draftReplies[review.id] === undefined ? (
                <div className="mt-4 rounded-xl border border-[#D5E6D2] bg-[#F3F8F1]/60 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-[#244B32]">Restaurant Response</p>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftReplies((prev) => ({
                            ...prev,
                            [review.id]: review.admin_response || '',
                          }))
                        }
                        className="text-[11px] font-medium text-[#548B55] hover:text-[#244B32]"
                      >
                        Edit Reply
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-[#5C635C]">{review.admin_response}</p>
                </div>
              ) : (
                isAdmin && (
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={draftReplies[review.id] || ''}
                      onChange={(e) =>
                        setDraftReplies((prev) => ({ ...prev, [review.id]: e.target.value }))
                      }
                      placeholder="Write a polite response to this guest..."
                      className="flex-1 rounded-xl border border-[#E5EDE3] px-3.5 py-2 text-sm text-[#252A25] focus:border-[#548B55] focus:outline-none"
                    />
                    <div className="flex gap-2">
                      {review.admin_response && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftReplies((prev) => {
                              const next = { ...prev };
                              delete next[review.id];
                              return next;
                            })
                          }
                          className="rounded-xl border border-[#E5EDE3] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#5C635C] hover:bg-[#F3F8F1]"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={savingId === review.id || !(draftReplies[review.id] || '').trim()}
                        onClick={() => void handleReply(review.id)}
                        className="btn-accent inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {review.admin_response ? 'Update Reply' : 'Post Reply'}
                      </button>
                    </div>
                  </div>
                )
              )}
            </article>
          ))}
        </div>
      )}
    </StaffLayout>
  );
}
