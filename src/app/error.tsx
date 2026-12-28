"use client";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="py-20 text-center">
      <h1 className="text-xl font-semibold">This page could not load</h1>
      <p className="mt-2 text-sm text-slate-600">Nothing was changed. Check your connection and try again.</p>
      <button onClick={reset} className="mt-4 text-sm text-indigo-600 hover:underline">
        Try again
      </button>
    </main>
  );
}
