import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-20 text-center">
      <h1 className="text-xl font-semibold">Not found</h1>
      <p className="mt-2 text-sm text-slate-600">That record doesn&apos;t exist or was deleted.</p>
      <Link href="/app" className="mt-4 inline-block text-sm text-indigo-600 hover:underline">Back to dashboard</Link>
    </div>
  );
}
