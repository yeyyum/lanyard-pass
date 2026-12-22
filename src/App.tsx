import { CardStudio } from "./components/CardStudio";
import { brand } from "./config";

export default function App() {
  return (
    <div className="min-h-screen bg-[#090a0c] text-[#f4f4f5]">
      <header className="border-b border-white/[0.08]">
        <div className="mx-auto flex max-w-[1060px] flex-wrap items-center justify-between gap-3 px-6 py-4 sm:px-8">
          <div className="flex items-center gap-2.5">
            <img src={brand.logoDark} alt={brand.name} className="h-5 w-5" />
            <span className="text-sm font-semibold tracking-[-0.015em]">
              {brand.name}
            </span>
            <span className="text-white/20">/</span>
            <span className="font-mono text-xs text-[#71717a]">
              lanyard-pass
            </span>
          </div>
          <p className="text-xs text-[#71717a]">
            Processed locally in your browser. Nothing is uploaded.
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-[1060px] px-6 py-10 sm:px-8 sm:py-14">
        <CardStudio />
      </main>
    </div>
  );
}
