import { useLayoutEffect, useRef, useState } from "react";

/** Used until the element is measured, and in tests, which have no layout. */
const UNMEASURED = 1320;

/** Width of the element in px, kept up to date, and its height (Infinity until measured). */
export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(UNMEASURED);
  const [height, setHeight] = useState(Infinity);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      setWidth(element.clientWidth || UNMEASURED);
      setHeight(element.clientHeight || Infinity);
    };
    measure();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width, height] as const;
}
