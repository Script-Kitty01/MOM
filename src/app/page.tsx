export default function HomePage() {
  return (
    <div className="flex flex-1 flex-col justify-between gap-6">
      <header className="space-y-1 border-b border-zinc-800 pb-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold tracking-[0.2em] text-amber-400 uppercase">
            MOM
          </span>
          <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-300">
            Waiting Window
          </span>
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
          Accountability HUD
        </h1>
        <p className="text-sm text-zinc-400">
          AI proposes. The deterministic Rulebook approves every transition.
        </p>
      </header>

      <section className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
        <h2 className="text-xs font-medium tracking-wider text-zinc-400 uppercase">
          Foundation ready
        </h2>
        <ul className="space-y-2 text-sm text-zinc-300">
          <li>• Deterministic Rulebook FSM (10 states + Manipulation Ladder)</li>
          <li>• Isolated durable repository &amp; three separated memory shelves</li>
          <li>• Mock-friendly adapters: Moss, Gemini, Discord, Calendar</li>
        </ul>
      </section>

      <footer className="border-t border-zinc-800 pt-3 text-center text-xs text-zinc-500">
        Lane A (Fast Brain) &amp; Lane B (Proof Check) connect here.
      </footer>
    </div>
  );
}
