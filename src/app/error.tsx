"use client";

export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className="py-20 text-center">
      <h1 className="text-xl font-semibold">This page could not load</h1>
      <p className="mt-2 text-sm text-slate-600">Nothing was changed. Check your connection and try again.</p>
      <button onClick={retry} className="mt-4 text-sm text-indigo-600 hover:underline">
        Try again
      </button>
      {error.digest ? <p className="mt-4 text-xs text-slate-500">Reference for support: {error.digest}</p> : null}
    </main>
  );
}
