export function MenuGridSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, idx) => (
        <div
          key={idx}
          className="overflow-hidden rounded-2xl border border-[#27272E] bg-[#141417]"
        >
          <div className="aspect-[4/3] w-full animate-pulse bg-[#1C1C21]" />
          <div className="space-y-3 p-4">
            <div className="h-4 w-2/3 animate-pulse rounded bg-[#222228]" />
            <div className="h-3 w-full animate-pulse rounded bg-[#1C1C21]" />
            <div className="h-3 w-4/5 animate-pulse rounded bg-[#1C1C21]" />
            <div className="flex items-center justify-between pt-2">
              <div className="h-5 w-20 animate-pulse rounded bg-[#222228]" />
              <div className="h-10 w-24 animate-pulse rounded-xl bg-[#222228]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function TableRowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-[#27272E] rounded-2xl border border-[#27272E] bg-[#141417]">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="flex-1 space-y-2">
            <div className="h-4 w-1/3 animate-pulse rounded bg-[#222228]" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-[#1C1C21]" />
          </div>
          <div className="h-6 w-20 animate-pulse rounded bg-[#222228]" />
        </div>
      ))}
    </div>
  );
}
