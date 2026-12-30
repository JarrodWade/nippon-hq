import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Nippon HQ",
    short_name: "Nippon HQ",
    description: "Trip companion for Japan",
    start_url: "/",
    display: "standalone",
    background_color: "#f2f2f7",
    theme_color: "#f2f2f7",
    orientation: "portrait",
    icons: [
      {
        src: "/icons/icon-192.png?v=ivory",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png?v=ivory",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png?v=ivory",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}