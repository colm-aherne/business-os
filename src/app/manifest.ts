import type { MetadataRoute } from "next";

/**
 * Web app manifest: lets Ringly Manager be added to an iPhone or Android home screen
 * and open full screen like an app (Safari → Share → Add to Home Screen).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Ringly Manager",
    short_name: "Ringly",
    description: "Run Ringly: leads, cold email, growth and sales in one place.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#12262d",
    theme_color: "#12262d",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
