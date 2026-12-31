import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MOM: Accountability Agent",
    short_name: "MOM",
    description:
      "Cross-platform Next.js anti-cheat accountability agent for Windows desktop and Android with live camera verification behind a deterministic Rulebook.",
    start_url: "/",
    display: "standalone",
    background_color: "#0b0b0d",
    theme_color: "#0b0b0d",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
