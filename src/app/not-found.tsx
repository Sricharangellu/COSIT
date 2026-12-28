import Link from "next/link";

export default function NotFound() {
  return (
    <main className="py-20 text-center">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600">It does not exist, or you do not have access to it.</p>
      <Link href="/app" className="mt-4 inline-block text-sm text-indigo-600 hover:underline">
        Go to your dashboard
      </Link>
    </main>
  );
}
