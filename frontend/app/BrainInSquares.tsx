export default function BrainInSquares({ locale }: { locale: "ko" | "en" }) {
  const ko = locale === "ko";
  return (
    <section className="mt-6">
      <h2 className="mb-3 font-mono text-xs tracking-widest text-zinc-500">
        {ko ? "Life in Squares 시리즈" : "Life in Squares Series"}
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <a
          href="https://www.amazon.com/dp/B0HVC47CG8"
          target="_blank"
          rel="noopener noreferrer"
          className="group flex aspect-square min-h-0 w-full min-w-0 flex-col items-center justify-center rounded-xl border border-rose-300/15 bg-rose-300/5 p-2 text-center transition-colors hover:border-rose-300/50 hover:bg-rose-300/10 focus-visible:outline-2 focus-visible:outline-rose-300 md:p-5"
        >
          <svg aria-hidden="true" viewBox="0 0 64 64" className="min-h-0 w-[38%] max-w-36">
            <rect width="64" height="64" rx="10" fill="#33232f" />
            <path fill="#fda4af" d="M8 24h4v-8h8v-4h8v4h8v-4h8v4h8v8h4v16h-4v4h-8v8h-8v-8h-8v4H16v-4h-4v-4H8z" />
            <path fill="#fecdd3" d="M16 20h8v-4h4v8h-8v4h-8v-4h4zm20 0h4v-4h4v4h4v4H36z" />
            <path fill="#fb7185" d="M12 36h8v4h-8zm32 0h8v4h-8zm-16-8v-8h4v8z" />
            <path fill="#422235" d="M20 28h4v8h-4zm20 0h4v8h-4zM26 36h3v3h6v-3h3v4h-3v2h-6v-2h-3z" />
            <path stroke="#33232f" strokeOpacity=".32" strokeWidth=".7" d="M8 16h48M8 24h48M8 32h48M8 40h48M8 48h48M16 8v48M24 8v48M32 8v48M40 8v48M48 8v48" />
          </svg>
          <h3 className="mt-2 text-[clamp(0.8125rem,3.6vw,1.5rem)] font-semibold leading-tight text-zinc-100 group-hover:text-rose-200 md:mt-5">
            Brain in Squares
          </h3>
          <p className="mt-2 hidden max-w-72 break-keep text-sm leading-relaxed text-zinc-400 sm:block">
            {ko ? "뇌과학을 주제로 한 노노그램 퍼즐 30개를 담았어요. 한 칸씩 채우면 그림이 나타나요."
                : "Solve 30 neuroscience-themed nonograms to reveal a picture in each puzzle."}
          </p>
          <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-rose-300 min-[360px]:text-xs sm:mt-4 sm:text-sm">
            {ko ? "Amazon에서 보기" : "View on Amazon"}
            <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3 sm:size-4" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M4 12l8-8M4 4h8v8" />
            </svg>
          </span>
        </a>
        <div lang="en" className="flex aspect-square w-full items-center justify-center rounded-xl border border-dashed border-zinc-700 bg-zinc-900/20 text-xs font-medium text-zinc-400 sm:text-base">
          Coming soon
        </div>
      </div>
    </section>
  );
}
