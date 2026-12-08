import { useEffect, useState, type CSSProperties } from "react";

/** Seed digits for the two strands, taken from the brand mark (bordeaux front, teal back). */
const SEED_A = "0111011101110110110101110111";
const SEED_B = "1001010110011010011010010101";

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export type HelixSize = "xs" | "sm" | "md" | "lg";

const DEFAULT_COLUMNS: Record<HelixSize, number> = { xs: 9, sm: 10, md: 14, lg: 20 };

type HelixMarkProps = {
  /** xs: logo next to a wordmark · sm: inline loader · md: panels · lg: hero and boot screen. */
  size?: HelixSize;
  /** Digits per strand; 1.5 turns are always drawn, so more columns means a longer, smoother helix. */
  columns?: number;
  /** false draws the helix frozen (it is also frozen under reduced motion). */
  animated?: boolean;
  /** Flip a few digits while animated, as if data were flowing through. */
  flip?: boolean;
  className?: string;
};

/**
 * The Trigenys mark: a double helix of binary digits. Animated, both strands
 * wave in opposite phase with depth, so the helix seems to turn in 3D.
 * Decorative: always aria-hidden, the surrounding text carries the meaning.
 */
export function HelixMark({ size = "lg", columns, animated = true, flip = animated, className }: HelixMarkProps) {
  const n = Math.max(4, Math.min(columns ?? DEFAULT_COLUMNS[size], SEED_A.length));
  const [digits, setDigits] = useState(() => [SEED_A.slice(0, n).split(""), SEED_B.slice(0, n).split("")]);

  useEffect(() => {
    setDigits([SEED_A.slice(0, n).split(""), SEED_B.slice(0, n).split("")]);
    if (!flip || reducedMotion()) return;
    const timer = window.setInterval(() => {
      setDigits(([a, b]) => {
        const next = [[...a!], [...b!]];
        const strand = next[Math.floor(Math.random() * 2)]!;
        const i = Math.floor(Math.random() * n);
        strand[i] = strand[i] === "0" ? "1" : "0";
        return next;
      });
    }, 260);
    return () => window.clearInterval(timer);
  }, [n, flip]);

  const classes = ["helix", `helix-${size}`, animated ? null : "helix-static", className].filter(Boolean).join(" ");
  return (
    <span className={classes} style={{ "--hx-n": n } as CSSProperties} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="helix-col" style={{ "--i": i, "--n": n } as CSSProperties}>
          <span className="helix-strand helix-a">
            <i>{digits[0]![i]}</i>
          </span>
          <span className="helix-strand helix-b">
            <i>{digits[1]![i]}</i>
          </span>
        </span>
      ))}
    </span>
  );
}
