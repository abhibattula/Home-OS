import type { MetadataRoute } from "next";

/**
 * Web app manifest (T063) — the thing that makes "add to home screen" produce
 * an app rather than a bookmark.
 *
 * It exists for one concrete reason: iOS only delivers Web Push to a site that
 * has been installed to the home screen (16.4+), and a site only installs as a
 * standalone app if it declares `display: standalone` here. Without this file
 * the notification toggle in Settings would tell iPhone users to install HomeOS
 * and then have nothing to install.
 *
 * No `icons` array: there are no icon assets in the repo yet (they land with
 * the design pass, M8), and pointing at files that 404 is worse than pointing
 * at nothing — Chrome would refuse the install prompt either way, and iOS falls
 * back to a screenshot of the page.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "HomeOS",
    short_name: "HomeOS",
    description: "One app for your home and rentals.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    // The approved palette: plaster ground, cedar chrome.
    background_color: "#faf7f1",
    theme_color: "#2f5d50",
  };
}
