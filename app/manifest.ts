import type { MetadataRoute } from "next";

// The web app manifest: what the phone needs to keep Sylo on the Home Screen
// and open it without the browser's bars.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sylo Help",
    short_name: "Sylo",
    description: "The help line for a festival crowd",
    // No start_url on purpose: the phone then keeps the address the page was added from,
    // which carries the wristband's code (/?w=...). An installed page on an iPhone has its
    // own storage, so the code would otherwise be lost.
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0b0e14",
    theme_color: "#0b0e14",
    // The logo has its own dark ground and wide margins, so it also serves as the maskable icon.
    icons: [
      { src: "/brand/sylo-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/sylo-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/sylo-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
