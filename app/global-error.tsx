"use client";

/** Last-resort error page when the root layout itself fails (renders its own <html>). */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#0a0a0f", color: "#e5e7eb", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ textAlign: "center", padding: 24, maxWidth: 420 }}>
          <h1 style={{ fontSize: 22, marginBottom: 12 }}>EZKEY is having a problem</h1>
          <p style={{ color: "#9ca3af", marginBottom: 24 }}>Please try again in a moment. Your orders and balance are safe.</p>
          <button type="button" onClick={reset} style={{ padding: "10px 18px", borderRadius: 8, border: "1px solid #7c3aed", background: "#7c3aed", color: "#fff", cursor: "pointer" }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
