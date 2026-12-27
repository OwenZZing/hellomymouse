const books = [
  {
    title: "Brain in Squares",
    href: "https://www.amazon.com/dp/B0HVC47CG8",
    ko: "뇌과학을 주제로 한 노노그램 퍼즐 30개를 담았어요. 한 칸씩 채우면 그림이 나타나요.",
    en: "Solve 30 neuroscience-themed nonograms to reveal a picture in each puzzle.",
    colors: "border-rose-300/15 bg-rose-300/5 text-rose-300 hover:border-rose-300/50 hover:bg-rose-300/10 focus-visible:outline-rose-300",
    icon: (
      <>
        <rect width="64" height="64" rx="10" fill="#33232f" />
        <path fill="#fda4af" d="M8 24h4v-8h8v-4h8v4h8v-4h8v4h8v8h4v16h-4v4h-8v8h-8v-8h-8v4H16v-4h-4v-4H8z" />
        <path fill="#fecdd3" d="M16 20h8v-4h4v8h-8v4h-8v-4h4zm20 0h4v-4h4v4h4v4H36z" />
        <path fill="#fb7185" d="M12 36h8v4h-8zm32 0h8v4h-8zm-16-8v-8h4v8z" />
        <path fill="#422235" d="M20 28h4v8h-4zm20 0h4v8h-4zM26 36h3v3h6v-3h3v4h-3v2h-6v-2h-3z" />
      </>
    ),
  },
  {
    title: "Surgery in Squares",
    href: "https://www.amazon.com/dp/B0HXYHTQ61",
    ko: "노노그램 퍼즐 30개를 풀며 그림 속 수술 기구의 이름을 맞혀 보세요.",
    en: "Solve 30 nonograms and name the surgical instrument each one reveals.",
    colors: "border-blue-300/15 bg-blue-300/5 text-blue-300 hover:border-blue-300/50 hover:bg-blue-300/10 focus-visible:outline-blue-300",
    icon: (
      <>
        <rect width="64" height="64" rx="10" fill="#1d2b42" />
        <path fill="#93c5fd" fillRule="evenodd" d="M6 28h4v-4h10v4h4v8h-4v4H10v-4H6zm4 0v8h10v-8zM24 44h4v-4h8v4h4v10h-4v4h-8v-4h-4zm4 0v10h8V44z" />
        <path fill="#93c5fd" d="M20 28h8v-4h12v-4h8v-4h8v4h-4v4h-4v4h-8v4H20z" />
        <path fill="#dbeafe" d="M28 40v-4h4V24h4v-8h4v-4h4V8h4v8h-4v8h-4v8h-4v8z" />
        <path fill="#3b82f6" d="M34 26h4v4h-4z" />
        <path fill="#93c5fd" d="M52 8h4v4h-4zM48 4h2v2h-2zM58 14h2v2h-2z" />
      </>
    ),
  },
];

export default function LifeInSquares({ locale }: { locale: "ko" | "en" }) {
  const ko = locale === "ko";
  return (
    <section className="mt-9">
      <h2 className="mb-3 text-lg font-semibold text-zinc-100">
        {ko ? "Life in Squares 시리즈" : "Life in Squares Series"}
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {books.map(book => (
          <a
            key={book.href}
            href={book.href}
            target="_blank"
            rel="noopener noreferrer"
            className={`group flex aspect-square min-h-0 w-full min-w-0 flex-col items-center justify-center rounded-xl border p-2 text-center transition-colors focus-visible:outline-2 md:p-5 ${book.colors}`}
          >
            <svg aria-hidden="true" viewBox="0 0 64 64" className="min-h-0 w-[38%] max-w-36">
              {book.icon}
              <path stroke="#111827" strokeOpacity=".25" strokeWidth=".7" d="M8 16h48M8 24h48M8 32h48M8 40h48M8 48h48M16 8v48M24 8v48M32 8v48M40 8v48M48 8v48" />
            </svg>
            <h3 lang="en" className="mt-2 text-[clamp(0.75rem,3.6vw,1.5rem)] font-semibold leading-tight text-zinc-100 group-hover:text-inherit md:mt-5">
              {book.title}
            </h3>
            <p className="mt-2 hidden max-w-72 break-keep text-sm leading-relaxed text-zinc-400 sm:block">
              {book[locale]}
            </p>
            <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium min-[360px]:text-xs sm:mt-4 sm:text-sm">
              {ko ? "Amazon에서 보기" : "View on Amazon"}
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3 sm:size-4" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M4 12l8-8M4 4h8v8" />
              </svg>
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}
