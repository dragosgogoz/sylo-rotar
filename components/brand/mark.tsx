// The Sylo mark as a picture: the white S on the red square that every page
// shows in its header. Drawn in code, so no image file is needed.

import { ImageResponse } from "next/og";

/** `padded` leaves the safe zone Android needs to cut the icon into a circle. */
export function markImage(size: number, padded = false): ImageResponse {
  const inner = padded ? Math.round(size * 0.72) : size;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: padded ? "#e23d14" : "transparent" }}>
        <div
          style={{
            width: inner,
            height: inner,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#e23d14",
            borderRadius: padded ? 0 : Math.round(size * 0.22),
            color: "#ffffff",
            fontSize: Math.round(inner * 0.68),
            fontWeight: 700,
          }}
        >
          S
        </div>
      </div>
    ),
    { width: size, height: size },
  );
}
