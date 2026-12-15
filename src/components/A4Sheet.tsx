import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A4 width at 96 dpi (210 mm). */
export const A4_WIDTH_PX = 794;
/** A4 height at 96 dpi (297 mm). */
export const A4_HEIGHT_PX = 1123;

/**
 * Shows its children as one A4 page: always laid out at 210 mm wide, and
 * shrunk to fit on a narrow screen (like a PDF on a phone). Inside it the
 * `a4:` Tailwind variant applies, so a layout can use its desktop look on
 * the page whatever the screen size. Printing drops the scaling.
 */
export function A4Sheet({ children, className }: { children: ReactNode; className?: string }) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState<number | undefined>(undefined);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const measure = () => {
      const s = Math.min(1, outer.clientWidth / A4_WIDTH_PX);
      setScale(s);
      setHeight(inner.offsetHeight * s);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(outer);
    ro.observe(inner);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={outerRef} className="w-full print:h-auto" style={{ height }}>
      <div
        ref={innerRef}
        className={cn(
          "a4-sheet mx-auto origin-top-left bg-white text-slate-900 shadow-[0_2px_18px_rgba(0,0,0,0.12)] print:!w-full print:!transform-none print:shadow-none",
          className,
        )}
        style={{
          width: A4_WIDTH_PX,
          minHeight: A4_HEIGHT_PX,
          transform: scale < 1 ? `scale(${scale})` : undefined,
          marginLeft: scale < 1 ? 0 : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
}
