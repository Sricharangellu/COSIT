"use client";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="py-20 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="mt-2 text-sm text-slate-600">We couldn&apos;t load this page. Your data is safe.</p>
      <button onClick={reset} className="mt-4 text-sm text-indigo-600 hover:underline">Try again</button>
    </div>
  );
}
