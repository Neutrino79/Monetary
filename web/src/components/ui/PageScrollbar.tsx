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
 *
 * It is cheap on purpose: scroll events only schedule one animation frame, and the thumb is moved with a transform
 * written straight to the element, so scrolling never causes a React render or a layout.
 */
export function PageScrollbar() {
  const [enabled] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches === true);
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = thumb.current;
    const strip = track.current;
    if (!enabled || !el || !strip) return;
    const root = document.scrollingElement ?? document.documentElement;
    let frame = 0;
    let hideTimer = 0;
    let dragging: { startY: number; startScroll: number } | null = null;
    let hovering = false;
    let height = 0;

    const show = (on: boolean) => {
      el.dataset.show = on ? "true" : "false";
    };
    const render = () => {
      frame = 0;
      const view = window.innerHeight;
      const total = root.scrollHeight;
      if (document.body.hasAttribute("data-scroll-locked") || total <= view + 1) {
        strip.style.display = "none";
        return;
      }
      // The bar runs from just under the sticky top bar to the bottom of the window, never over the header.
      const header = document.querySelector("header");
      const top = header ? Math.max(0, Math.round(header.getBoundingClientRect().bottom)) : 0;
      strip.style.display = "";
      strip.style.top = `${top}px`;
      const room = view - top;
      height = Math.max(MIN_THUMB, (room / total) * room);
      el.style.height = `${height}px`;
      el.style.transform = `translate3d(0, ${(root.scrollTop / (total - view)) * (room - height)}px, 0)`;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(render);
    };
    const wake = () => {
      schedule();
      show(true);
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => !hovering && !dragging && show(false), 900);
    };

    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      dragging = { startY: e.clientY, startScroll: root.scrollTop };
      show(true);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const travel = strip.getBoundingClientRect().height - height;
      root.scrollTop = dragging.startScroll + ((e.clientY - dragging.startY) / travel) * (root.scrollHeight - window.innerHeight);
    };
    const onUp = () => {
      dragging = null;
      wake();
    };
    const onEnter = () => {
      hovering = true;
      show(true);
    };
    const onLeave = () => {
      hovering = false;
      wake();
    };

    render();
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", schedule);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    strip.addEventListener("pointerenter", onEnter);
    strip.addEventListener("pointerleave", onLeave);
    const resize = new ResizeObserver(schedule);
    resize.observe(document.body);
    const lock = new MutationObserver(schedule);
    lock.observe(document.body, { attributes: true, attributeFilter: ["data-scroll-locked"] });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(hideTimer);
      window.removeEventListener("scroll", wake);
      window.removeEventListener("resize", schedule);
      resize.disconnect();
      lock.disconnect();
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    // A wider invisible strip on the edge makes the thin thumb easy to find and grab.
    <div ref={track} aria-hidden="true" style={{ display: "none" }} className="fixed bottom-0 right-0 z-[60] w-3">
      <div
        ref={thumb}
        data-show="false"
        className="absolute right-[2px] top-0 w-[4px] touch-none rounded-full bg-ink/30 opacity-0 will-change-transform transition-[opacity,width] duration-200 hover:w-[6px] hover:bg-ink/45 data-[show=true]:opacity-100"
      />
    </div>
  );
}
