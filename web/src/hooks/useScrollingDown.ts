import { useEffect, useState } from "react";

/**
 * True while the page is being scrolled down (and not near the top): the floating add button steps aside so it
 * never sits on top of what is being read, and comes back as soon as you scroll up. Only the page scroll counts;
 * scrolling inside a dialog or a list does not.
 */
export function useScrollingDown() {
  const [down, setDown] = useState(false);
  useEffect(() => {
    let last = 0;
    const onScroll = (e: Event) => {
      const t = e.target;
      const page = t === document || t === document.body || t === document.documentElement;
      if (!page) return;
      const top = t === document ? window.scrollY : (t as HTMLElement).scrollTop;
      if (Math.abs(top - last) < 8) return;
      setDown(top > last && top > 80);
      last = top;
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);
  return down;
}
