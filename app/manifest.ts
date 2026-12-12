import type { MetadataRoute } from "next";

// The web app manifest: what the phone needs to keep Sylo on the Home Screen
// and open it without the browser's bars. It opens the help page.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sylo Help",
    short_name: "Sylo",
    description: "The help line for a festival crowd",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0b0e14",
    theme_color: "#0b0e14",
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png" },
      { src: "/icons/512", sizes: "512x512", type: "image/png" },
      { src: "/icons/512-maskable", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
