/**
 * Downloads the 52 "English pattern" card faces by Dmitry Fomin (CC0 1.0) from Wikimedia Commons
 * into client/public/cards/<rank><S|C|D|H>.svg. Run with: npm run cards [-- --force]
 * Fails loudly if Commons does not have a file, if a file is not CC0, or if a download is bad.
 */
import { mkdir, stat, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const API = "https://commons.wikimedia.org/w/api.php";
// Wikimedia's policy asks for contact details in the User-Agent and throttles (429) clients
// without them. Pass yours with CARDS_CONTACT (an email or a URL); it is never stored in the repo.
const CONTACT = process.env.CARDS_CONTACT?.trim();
const USER_AGENT =
  "tien-len-online-card-fetcher/1.0 (hobby card game; downloads 52 CC0 card images once" +
  (CONTACT ? `; ${CONTACT}` : "") +
  ")";
const OUT_DIR = fileURLToPath(new URL("../client/public/cards/", import.meta.url));

const RANKS = [
  { commons: "ace", file: "A" },
  ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ commons: String(n), file: String(n) })),
  { commons: "jack", file: "J" },
  { commons: "queen", file: "Q" },
  { commons: "king", file: "K" },
];
const SUITS = [
  { commons: "spades", file: "S" },
  { commons: "clubs", file: "C" },
  { commons: "diamonds", file: "D" },
  { commons: "hearts", file: "H" },
];

export interface Target {
  /** Commons file name, e.g. English_pattern_ace_of_spades.svg */
  title: string;
  /** Local file name, e.g. AS.svg */
  file: string;
}

export const cardTargets = (): Target[] =>
  RANKS.flatMap((r) =>
    SUITS.map((s) => ({
      title: `English_pattern_${r.commons}_of_${s.commons}.svg`,
      file: `${r.file}${s.file}.svg`,
    })),
  );

interface ApiPage {
  title: string;
  missing?: boolean;
  imageinfo?: { url: string; extmetadata?: { LicenseShortName?: { value: string } } }[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** GET with a User-Agent; on 429/5xx waits (as long as Retry-After asks) and tries again. */
async function get(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt === 6) return res;
    const asked = Number(res.headers.get("retry-after"));
    await sleep(Math.max(asked > 0 ? asked * 1000 : 0, 3000 * attempt));
  }
}

/** Commons file name -> download URL, after checking every file exists and is CC0. */
async function lookUp(targets: Target[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  const problems: string[] = [];
  for (let i = 0; i < targets.length; i += 25) {
    const batch = targets.slice(i, i + 25);
    const params = new URLSearchParams({
      action: "query",
      prop: "imageinfo",
      iiprop: "url|extmetadata",
      format: "json",
      formatversion: "2",
      titles: batch.map((t) => `File:${t.title}`).join("|"),
    });
    const res = await get(`${API}?${params}`);
    if (!res.ok) throw new Error(`Commons API answered ${res.status}`);
    const data = (await res.json()) as { query: { pages: ApiPage[] } };
    for (const page of data.query.pages) {
      const title = page.title.replace(/^File:/, "").replaceAll(" ", "_");
      const info = page.imageinfo?.[0];
      if (page.missing || !info) {
        problems.push(`missing on Commons: ${title}`);
        continue;
      }
      const license = info.extmetadata?.LicenseShortName?.value ?? "unknown";
      if (!license.startsWith("CC0")) problems.push(`${title} is "${license}", not CC0`);
      urls.set(title, info.url.split("?")[0] as string);
    }
  }
  for (const t of targets) {
    if (!urls.has(t.title) && !problems.some((p) => p.endsWith(t.title))) {
      problems.push(`no answer for: ${t.title}`);
    }
  }
  if (problems.length > 0) throw new Error(`Card lookup failed:\n  ${problems.join("\n  ")}`);
  return urls;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    (s) => s.size > 0,
    () => false,
  );
}

async function main() {
  const force = process.argv.includes("--force");
  const targets = cardTargets();
  if (!CONTACT) {
    console.warn(
      "No CARDS_CONTACT set: Wikimedia may answer 429. Run: CARDS_CONTACT='you@example.com' npm run cards",
    );
  }
  await mkdir(OUT_DIR, { recursive: true });

  const pending: Target[] = [];
  for (const t of targets) if (force || !(await exists(OUT_DIR + t.file))) pending.push(t);
  if (pending.length === 0) {
    return console.log("All 52 cards are already there (use --force to redo).");
  }

  const urls = await lookUp(pending);
  for (const t of pending) {
    const res = await get(urls.get(t.title) as string);
    if (!res.ok) throw new Error(`Download of ${t.title} failed: ${res.status}`);
    const svg = await res.text();
    if (!svg.includes("<svg")) throw new Error(`${t.title} is not an SVG`);
    await writeFile(OUT_DIR + t.file, svg);
    console.log(`${t.file}  <-  ${t.title}`);
    await sleep(1000); // be polite to Wikimedia
  }

  const missing: string[] = [];
  for (const t of targets) if (!(await exists(OUT_DIR + t.file))) missing.push(t.file);
  if (missing.length > 0) throw new Error(`Still missing: ${missing.join(", ")}`);
  console.log(`Done: ${targets.length} cards in client/public/cards/`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
