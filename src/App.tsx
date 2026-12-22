import { CardStudio } from "./components/CardStudio";
import { brand } from "./config";

export default function App() {
  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-4 sm:px-8">
          <div className="flex items-center gap-2.5">
            <img src={brand.logoDark} alt={brand.name} className="h-5 w-5" />
            <span className="text-sm font-semibold tracking-tight">
              {brand.name}
            </span>
            <span className="text-zinc-700">/</span>
            <span className="font-mono text-xs text-zinc-500">
              lanyard-pass
            </span>
          </div>
          <p className="text-xs text-zinc-500">Runs locally in your browser.</p>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-10 sm:px-8 sm:py-14">
        <CardStudio />
      </main>
    </div>
  );
}
