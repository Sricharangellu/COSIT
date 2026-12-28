export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse space-y-4">
      <div className="h-8 w-48 rounded bg-slate-200" />
      <div className="h-32 rounded-lg bg-slate-200/70" />
      <div className="h-32 rounded-lg bg-slate-200/70" />
    </div>
  );
}
