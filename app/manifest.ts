import type { MetadataRoute } from "next";

/**
 * Web app manifest (T063, completed T082) — the thing that makes "add to home
 * screen" produce an app rather than a bookmark.
 *
 * It exists for two concrete reasons. iOS only delivers Web Push to a site that
 * has been installed to the home screen (16.4+), and a site only installs as a
 * standalone app if it declares `display: standalone` here — without this file
 * the notification toggle in Settings would tell iPhone users to install HomeOS
 * and then have nothing to install. And Chrome/Edge will not fire
 * `beforeinstallprompt` at all — so `components/layout/InstallPrompt.tsx` would
 * never appear — unless the manifest carries a name, a start URL, a standalone
 * display mode, and an icon of at least 192px.
 *
 * The icons are drawn, not sourced: `scripts/generate-icons.mjs` rasterises the
 * floor-plan mark and writes every file referenced below. Re-run it with
 * `node scripts/generate-icons.mjs` if the mark or the palette changes.
 *
 * Both purposes are declared separately rather than as `"any maskable"` on one
 * file. A maskable icon has to reserve a fifth of its width to a crop the
 * launcher may or may not apply; declaring one file as both means either a
 * cropped mark on Android or a mark floating in a moat everywhere else.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // A stable identity, so a browser that has already installed HomeOS
    // recognises this as the same app even if `start_url` ever moves.
    id: "/",
    name: "HomeOS",
    short_name: "HomeOS",
    description: "One app for your home and rentals.",
    lang: "en",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    // Phones are held upright and a plan-heavy dashboard has nothing to gain
    // from landscape; `any` would still be honoured by tablets.
    orientation: "portrait",
    categories: ["productivity", "finance", "utilities"],
    // The approved palette: plaster ground, cedar chrome.
    background_color: "#faf7f1",
    theme_color: "#2f5d50",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
