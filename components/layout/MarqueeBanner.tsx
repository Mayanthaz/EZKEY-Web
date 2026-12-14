import { Sparkle } from "lucide-react";

type BannerCategory = { name: string };

// Shown when the categories table can't be read, so the band is never empty.
const FALLBACK_CATEGORIES: BannerCategory[] = [
  { name: "Digital Keys" },
  { name: "Digital Apps" },
  { name: "Vouchers" },
  { name: "Digital Credits" },
  { name: "Accounts" },
  { name: "Digital Services" },
];

// Second row: the stores we carry keys for, then what every order gets.
const TICKER_ITEMS: { label: string; perk: boolean }[] = [
  { label: "Steam", perk: false },
  { label: "Epic Games", perk: false },
  { label: "Xbox", perk: false },
  { label: "PlayStation", perk: false },
  { label: "Nintendo", perk: false },
  { label: "Battle.net", perk: false },
  { label: "Ubisoft Connect", perk: false },
  { label: "EA", perk: false },
  { label: "GOG", perk: false },
  { label: "Instant delivery", perk: true },
  { label: "Escrow on every order", perk: true },
  { label: "Verified sellers", perk: true },
];

// Repeat the base set until the track is always wider than the viewport, then
// duplicate the whole sequence once more so the marquee can loop seamlessly
// with a plain -50% transform.
function buildTrack<T>(items: T[]) {
  const repeat = Math.max(2, Math.ceil(24 / items.length));
  const base = Array.from({ length: repeat }).flatMap(() => items);
  return [...base, ...base];
}

export default function MarqueeBanner({ categories }: { categories?: BannerCategory[] }) {
  const rowOne = buildTrack(categories?.length ? categories : FALLBACK_CATEGORIES);
  const rowTwo = buildTrack(TICKER_ITEMS);

  return (
    <section
      className="relative overflow-hidden bg-cyber-dark py-12 sm:py-16"
      aria-hidden="true"
    >
      <div className="relative -rotate-1 sm:-rotate-2 w-[130%] -ml-[15%] sm:w-[120%] sm:-ml-[10%]">
        {/* Row 1: what we sell, scrolling left */}
        <div className="group relative flex overflow-hidden border-y border-neon-purple/40 bg-gradient-to-r from-violet-950 via-violet-900/80 to-violet-950 py-4 sm:py-5 shadow-[0_20px_50px_-24px_rgba(139,92,246,0.55)]">
          <div className="flex shrink-0 animate-marquee-left items-center group-hover:[animation-play-state:paused] motion-reduce:animate-none">
            {rowOne.map((category, i) => (
              <div
                key={`category-${i}`}
                className="flex shrink-0 items-center gap-6 px-6 sm:gap-10 sm:px-10"
              >
                <span
                  className={`font-display whitespace-nowrap text-2xl font-black uppercase tracking-tight sm:text-3xl md:text-4xl ${
                    i % 2 ? "text-violet-300" : "text-foreground"
                  }`}
                >
                  {category.name}
                </span>
                <Sparkle className="h-4 w-4 shrink-0 text-violet-400/70 sm:h-5 sm:w-5" />
              </div>
            ))}
          </div>
        </div>

        {/* Row 2: platforms and perks, scrolling right */}
        <div className="group relative -mt-px flex overflow-hidden border-b border-neon-purple/40 bg-violet-950/90 py-3 sm:py-3.5">
          <div className="flex shrink-0 animate-marquee-right items-center group-hover:[animation-play-state:paused] motion-reduce:animate-none">
            {rowTwo.map((item, i) => (
              <div
                key={`ticker-${i}`}
                className="flex shrink-0 items-center gap-4 px-4 sm:gap-6 sm:px-6"
              >
                <span
                  className={`whitespace-nowrap font-mono text-xs uppercase tracking-[0.25em] sm:text-sm ${
                    item.perk ? "text-neon-green" : "text-violet-200/80"
                  }`}
                >
                  {item.label}
                </span>
                <span className="font-mono text-xs tracking-widest text-violet-400/40 sm:text-sm">
                  {"///"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Edge fades so the diagonal bands dissolve into the page rather than
          cutting off abruptly at the viewport edge. */}
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-cyber-dark to-transparent sm:w-28" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-cyber-dark to-transparent sm:w-28" />
    </section>
  );
}
