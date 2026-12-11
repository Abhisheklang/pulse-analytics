import Link from "next/link";
export default function NotFound() {
  return (
    <main style={{ padding: 48, textAlign: "center" }}>
      <h1>Page not found</h1>
      <p className="muted">The page you are looking for does not exist.</p>
      <Link prefetch={false} className="btn primary" href="/websites">Go to websites</Link>
    </main>
  );
}
