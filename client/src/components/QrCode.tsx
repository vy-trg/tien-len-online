import { useMemo } from "react";
import { encode } from "uqr";

/** Light modules around the code, which scanners need. */
const QUIET_ZONE = 4;

/** Drawn here, in the browser: the link is never sent anywhere. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => {
    const { data, size } = encode(text, { ecc: "M", border: QUIET_ZONE });
    const dark = data.flatMap((row, y) => row.flatMap((on, x) => (on ? `M${x} ${y}h1v1h-1z` : [])));
    return { size, path: dark.join("") };
  }, [text]);
  return (
    <svg
      className="qr"
      width="160"
      height="160"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label}
    >
      <rect width={size} height={size} />
      <path d={path} />
    </svg>
  );
}
