import React from 'react';

export function MenuSkeletonGrid() {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, idx) => (
        <div
          key={idx}
          className="overflow-hidden rounded-2xl border border-[#E5EDE3] bg-[#FFFFFF]"
        >
          <div className="aspect-[4/3] w-full animate-pulse bg-[#F3F8F1]" />
          <div className="space-y-3 p-4">
            <div className="h-4 w-2/3 animate-pulse rounded bg-[#E5EDE3]" />
            <div className="h-3 w-full animate-pulse rounded bg-[#F3F8F1]" />
            <div className="h-3 w-4/5 animate-pulse rounded bg-[#F3F8F1]" />
            <div className="flex items-center justify-between pt-2">
              <div className="h-5 w-20 animate-pulse rounded bg-[#E5EDE3]" />
              <div className="h-9 w-24 animate-pulse rounded-xl bg-[#F3F8F1]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function CardListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="h-20 w-full animate-pulse rounded-2xl border border-[#E5EDE3] bg-[#F3F8F1]"
        />
      ))}
    </div>
  );
}
