/**
 * A simulator share link carries the whole build in one path segment, so left alone every link
 * would be a page of its own and "most visited pages" would be a list of ones.
 */
export function collapsePath(path: string): string {
  return path
    .split("/")
    .map((segment) => (segment.length > 40 ? ":token" : segment))
    .join("/")
    .slice(0, 300);
}

export type Agent = { bot: boolean; device: string; browser: string; os: string };

/** Coarse on purpose: enough to tell "only breaks on Safari", not enough to fingerprint anyone. */
export function parseUserAgent(ua: string): Agent {
  const first = (table: [string, RegExp][]) => table.find(([, re]) => re.test(ua))?.[0] ?? "other";
  const os = first([
    ["iOS", /iPhone|iPad|iPod/],
    ["Android", /Android/],
    ["Windows", /Windows/],
    ["macOS", /Macintosh|Mac OS X/],
    ["ChromeOS", /CrOS/],
    ["Linux", /Linux/],
  ]);
  return {
    bot: !ua || /bot|crawl|spider|slurp|headless|lighthouse|facebookexternalhit|preview/i.test(ua),
    device: /iPad|Tablet|Android(?!.*Mobile)/.test(ua) ? "tablet" : /Mobi|iPhone/.test(ua) ? "mobile" : "desktop",
    // Order matters: Edge, Opera and Samsung all claim to be Chrome, and Chrome claims Safari.
    browser: first([
      ["Edge", /Edg/],
      ["Opera", /OPR\//],
      ["Samsung", /SamsungBrowser/],
      ["Firefox", /Firefox|FxiOS/],
      ["Chrome", /Chrome|CriOS/],
      ["Safari", /Safari/],
    ]),
    os,
  };
}
