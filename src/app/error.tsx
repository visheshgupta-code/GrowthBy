"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="route-error">
      <h1>Workspace unavailable</h1>
      <p>The snapshot could not be loaded.</p>
      <button className="button primary" onClick={reset}>
        Retry
      </button>
    </main>
  );
}
