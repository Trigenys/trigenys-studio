import { useEffect, useState, type CSSProperties } from "react";

/** Seed digits for the two strands, taken from the brand mark (bordeaux front, teal back). */
const SEED_A = "01110111011101101101";
const SEED_B = "10010101100110100110";

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * The Trigenys double helix of binary digits, animated: both strands wave in
 * opposite phase with depth, and a few digits flip while it waits.
 */
export function HelixMark({ size = "lg" }: { size?: "lg" | "sm" }) {
  const columns = size === "lg" ? 20 : 10;
  const [digits, setDigits] = useState(() => [SEED_A.slice(0, columns).split(""), SEED_B.slice(0, columns).split("")]);

  useEffect(() => {
    if (reducedMotion()) return;
    const timer = window.setInterval(() => {
      setDigits(([a, b]) => {
        const next = [[...a!], [...b!]];
        const strand = next[Math.floor(Math.random() * 2)]!;
        const i = Math.floor(Math.random() * columns);
        strand[i] = strand[i] === "0" ? "1" : "0";
        return next;
      });
    }, 260);
    return () => window.clearInterval(timer);
  }, [columns]);

  return (
    <span className={`helix helix-${size}`} aria-hidden="true">
      {Array.from({ length: columns }, (_, i) => (
        <span key={i} className="helix-col" style={{ "--i": i, "--n": columns } as CSSProperties}>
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
