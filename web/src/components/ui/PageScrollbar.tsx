import { useEffect, useRef, useState } from "react";

const MIN_THUMB = 36;

/**
 * The page's scrollbar, drawn over the content instead of beside it.
 *
 * A classic scrollbar takes about 15px of width, so the whole layout shifted sideways whenever a page grew long
 * enough to scroll, and again when a dialog locked scrolling. On a mouse-and-keyboard device the browser's own bar
 * for the page is hidden (see index.css) and this slim thumb floats over the right edge: it shows while you scroll
 * or point at the edge, fades away after, and can be dragged. Scrolling itself is still the browser's, so wheel,
 * keys, touch and find-in-page behave as ever. Touch devices keep their native overlay bars and render nothing here.
 */
export function PageScrollbar() {
  const [enabled] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches === true);
  const thumb = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<number>(0);
  const drag = useRef<{ startY: number; startScroll: number } | null>(null);
  const [active, setActive] = useState(false);
  const [hot, setHot] = useState(false);
  const [geometry, setGeometry] = useState<{ top: number; height: number } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const root = document.scrollingElement ?? document.documentElement;
    const measure = () => {
      const locked = document.body.hasAttribute("data-scroll-locked");
      const view = window.innerHeight;
      const total = root.scrollHeight;
      if (locked || total <= view + 1) return setGeometry(null);
      const height = Math.max(MIN_THUMB, (view / total) * view);
      const top = (root.scrollTop / (total - view)) * (view - height);
      setGeometry({ top, height });
    };
    const wake = () => {
      measure();
      setActive(true);
      window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => setActive(false), 900);
    };
    measure();
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", measure);
    const resize = new ResizeObserver(measure);
    resize.observe(document.body);
    const lock = new MutationObserver(measure);
    lock.observe(document.body, { attributes: true, attributeFilter: ["data-scroll-locked"] });
    return () => {
      window.removeEventListener("scroll", wake);
      window.removeEventListener("resize", measure);
      resize.disconnect();
      lock.disconnect();
      window.clearTimeout(hideTimer.current);
    };
  }, [enabled]);

  if (!enabled || !geometry) return null;

  const root = document.scrollingElement ?? document.documentElement;
  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    thumb.current?.setPointerCapture(e.pointerId);
    drag.current = { startY: e.clientY, startScroll: root.scrollTop };
    setActive(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const view = window.innerHeight;
    const travel = view - geometry.height;
    const scrollable = root.scrollHeight - view;
    root.scrollTop = drag.current.startScroll + ((e.clientY - drag.current.startY) / travel) * scrollable;
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const shown = active || hot || drag.current !== null;

  return (
    // A wider invisible strip on the edge makes the thin thumb easy to find and grab.
    <div aria-hidden="true" className="fixed bottom-0 right-0 top-0 z-[60] w-4" onPointerEnter={() => setHot(true)} onPointerLeave={() => setHot(false)}>
      <div
        ref={thumb}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ top: geometry.top, height: geometry.height }}
        className={`absolute right-[3px] w-[6px] touch-none rounded-full bg-ink/30 transition-[opacity,width,background-color] duration-200 hover:w-[8px] hover:bg-ink/45 ${shown ? "opacity-100" : "opacity-0"} ${hot ? "w-[8px]" : ""}`}
      />
    </div>
  );
}
