/**
 * Shimmering skeleton loaders to prevent layout shift (CLS < 0.1) during async loads.
 */
function Bar({ className = "" }) {
  return <div className={`skeleton-shimmer rounded-lg ${className}`} />;
}

export function PageFallback() {
  return (
    <div className="min-h-screen bg-[#f4f7fc] p-6 sm:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Bar className="h-6 w-48" />
            <Bar className="h-3.5 w-72 max-w-full" />
          </div>
          <Bar className="h-10 w-28 rounded-xl" />
        </div>
        <Bar className="h-32 w-full rounded-2xl" />
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }, (_, i) => (
            <Bar key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Bar className="h-72 lg:col-span-2 rounded-2xl" />
          <Bar className="h-72 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

export function DashboardSkeleton({ cards = 6 }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 space-y-4">
        <Bar className="h-5 w-40 rounded-full" />
        <Bar className="h-7 w-72 max-w-full" />
        <Bar className="h-4 w-96 max-w-full" />
        <Bar className="h-3 w-full rounded-full mt-2" />
      </div>

      <div
        className={`grid grid-cols-2 md:grid-cols-3 ${
          cards >= 6 ? "xl:grid-cols-6" : "lg:grid-cols-4"
        } gap-4`}
      >
        {Array.from({ length: cards }, (_, i) => (
          <div
            key={i}
            className="bg-white rounded-2xl border border-slate-200/80 p-5 flex items-start justify-between gap-3"
          >
            <div className="space-y-2.5 flex-1">
              <Bar className="h-3 w-20" />
              <Bar className="h-8 w-14" />
              <Bar className="h-3 w-24" />
            </div>
            <Bar className="h-10 w-10 rounded-xl shrink-0" />
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <Bar className="h-5 w-52" />
          <Bar className="h-9 w-48 rounded-xl" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="rounded-xl border border-slate-200/70 p-4 space-y-3">
              <div className="flex items-center gap-3">
                <Bar className="h-10 w-10 rounded-full shrink-0" />
                <div className="space-y-1.5 flex-1">
                  <Bar className="h-4 w-32" />
                  <Bar className="h-3 w-40 max-w-full" />
                </div>
              </div>
              <Bar className="h-2.5 w-full rounded-full" />
              <div className="grid grid-cols-3 gap-2">
                <Bar className="h-11 rounded-lg" />
                <Bar className="h-11 rounded-lg" />
                <Bar className="h-11 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 5 }) {
  return (
    <div className="p-5 space-y-3" aria-busy="true" aria-label="Loading records">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Bar className="h-10 flex-1" />
          <Bar className="h-10 w-24 hidden sm:block" />
          <Bar className="h-10 w-24 hidden md:block" />
          <Bar className="h-10 w-20" />
        </div>
      ))}
    </div>
  );
}
