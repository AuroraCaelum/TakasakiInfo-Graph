/**
 * What search engines and AI crawlers read of the site as a whole:
 *
 * - the map's page (index.html) is empty without scripts, so the build puts a summary in it
 *   (`siteStatic`: what the site is, its projects and artists as links to their pages) and the
 *   site as schema.org JSON-LD (`siteSchema`); React replaces the summary when the map starts.
 *   vite.config.ts writes both in.
 * - `sitemap.xml`: every page, a node page dated by when what it says last changed.
 * - `llms.txt` (https://llmstxt.org): the site for language models, where the data is and how
 *   the pages and the API are laid out.
 *
 * Only the graph's types and the dictionaries are imported, so vite.config.ts can use it.
 */

import type { GNode, GraphFile, NodeType } from "../../shared/graph";
import { SITE_URL, sharePath } from "../../shared/share";
import { DICTS, type Dict } from "../../src/i18n";

export const API_REFERENCE = `${SITE_URL}api/`;
export const OPENAPI_URL = "https://takasakiinfo-api.auroracaelum.com/api/v1/openapi.json";
export const DATA_REPO = "https://github.com/AuroraCaelum/TakasakiInfo";
export const SITE_REPO = "https://github.com/AuroraCaelum/TakasakiInfo-Graph";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A node's names, Japanese first, each once. */
const names = (n: GNode) => [...new Set([n.n.ja, n.n.ko, n.n.rom].filter((v): v is string => !!v?.trim()))];

const fmt = (n: number) => n.toLocaleString("en-US");

/** The site's headline facts in each language, from the graph's counts. */
export function siteSummary(meta: GraphFile["meta"]): { ja: string; ko: string; en: string } {
  const c = (t: NodeType) => fmt(meta.counts[t] ?? 0);
  return {
    ja: `ラブライブ！シリーズの楽曲 ${c("work")}、リリース ${c("release")}、人物 ${c("person")}、キャラクター ${c("character")}、公演 ${c("concert")} をひとつの地図につないだデータベース。日本語・韓国語・英語で読めます。`,
    ko: `러브 라이브! 시리즈의 곡 ${c("work")}개, 발매물 ${c("release")}개, 인물 ${c("person")}명, 캐릭터 ${c("character")}명, 공연 ${c("concert")}개를 하나의 지도로 연결한 데이터베이스. 일본어·한국어·영어로 볼 수 있습니다.`,
    en: `A database of the Love Live! series that links ${c("work")} songs, ${c("release")} releases, ${c("person")} people, ${c("character")} characters and ${c("concert")} concerts on one map, in Japanese, Korean and English.`,
  };
}

/** The projects of the series, as their hubs list them, and the artists by how central they are. */
function hubs(graph: GraphFile): { projects: GNode[]; artists: GNode[] } {
  const projects = graph.nodes.filter((n) => n.t === "project" && !n.ext && n.k !== "project:external");
  const artists = graph.nodes.filter((n) => n.t === "artist" && !n.ext).sort((a, b) => b.m.pr - a.m.pr);
  return { projects, artists };
}

/** One label in Japanese, Korean and English, each written once. */
const tri = (pick: (d: Dict) => string) => [...new Set((["ja", "ko", "en"] as const).map((l) => pick(DICTS[l])))].join(" · ");

/** The summary inside index.html's #root, for whoever reads the page without running it. */
export function siteStatic(graph: GraphFile): string {
  const s = siteSummary(graph.meta);
  const { projects, artists } = hubs(graph);
  const item = (n: GNode) => {
    const [first, ...rest] = names(n);
    return `<li><a href="${sharePath(n.k)}">${esc(first)}</a>${rest.length ? ` <span lang="ko">${esc(rest.join(" / "))}</span>` : ""}</li>`;
  };
  return `<div class="site-static">
<h1>TakasakiInfo</h1>
<p lang="ja">${esc(s.ja)}</p>
<p lang="ko">${esc(s.ko)}</p>
<p lang="en">${esc(s.en)}</p>
<h2>${esc(tri((d) => d.types.project))}</h2>
<ul>${projects.map(item).join("")}</ul>
<h2>${esc(tri((d) => d.types.artist))}</h2>
<ul>${artists.map(item).join("")}</ul>
<p><a href="api/">API reference</a> · <a href="llms.txt">llms.txt</a> · <a href="${DATA_REPO}">TakasakiInfo (GitHub)</a></p>
<noscript><p>The map needs JavaScript. Every node also has a page of its own, linked above.</p></noscript>
</div>`;
}

/** The site and its data as schema.org: a WebSite and a Dataset. */
export function siteSchema(graph: GraphFile): string {
  const s = siteSummary(graph.meta);
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}#website`,
        url: SITE_URL,
        name: "TakasakiInfo",
        alternateName: [DICTS.ja.siteTitle, DICTS.ko.siteTitle, DICTS.en.siteTitle],
        description: s.en,
        inLanguage: ["ja", "ko", "en"],
      },
      {
        "@type": "Dataset",
        "@id": `${SITE_URL}#dataset`,
        name: "TakasakiInfo: Love Live! database",
        alternateName: [DICTS.ja.appTagline, DICTS.ko.appTagline, DICTS.en.appTagline],
        description: `${s.en} ${s.ja} ${s.ko}`,
        url: SITE_URL,
        sameAs: DATA_REPO,
        keywords: ["Love Live!", "ラブライブ！", "러브 라이브", "school idol", "discography", "setlist", "anime music", "knowledge graph"],
        inLanguage: ["ja", "ko", "en"],
        isAccessibleForFree: true,
        dateModified: graph.meta.dbLastUpdate,
        ...(graph.meta.dateRange ? { temporalCoverage: `${graph.meta.dateRange[0]}/${graph.meta.dateRange[1]}` } : {}),
        creator: { "@type": "Person", name: "AuroraCaelum", url: "https://github.com/AuroraCaelum" },
        includedInDataCatalog: { "@id": `${SITE_URL}#website` },
        distribution: [
          { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${SITE_URL}data/graph.json`, name: "graph.json: every node and link" },
          { "@type": "DataDownload", encodingFormat: "application/vnd.oai.openapi+json", contentUrl: OPENAPI_URL, name: "TakasakiInfo API (OpenAPI)" },
        ],
      },
    ],
  };
  return JSON.stringify(schema).replace(/</g, "\\u003c");
}

// --- sitemap -------------------------------------------------------------------------------

export interface SitemapEntry {
  url: string;
  /** `YYYY-MM-DD` */
  lastmod?: string;
}

export function sitemap(entries: SitemapEntry[]): string {
  const rows = entries.map((e) => `<url><loc>${esc(e.url)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ""}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}

/**
 * The date each page last changed, kept between builds: a page whose hash is new or different
 * gets today's date (the data's), the others keep theirs.
 */
export type PageDates = Record<string, { hash: string; lastmod: string }>;

export function datePages(prev: PageDates, pages: { key: string; hash: string }[], today: string): PageDates {
  const out: PageDates = {};
  for (const { key, hash } of pages) {
    const p = prev[key];
    out[key] = p && p.hash === hash ? p : { hash, lastmod: today };
  }
  return out;
}

// --- llms.txt ------------------------------------------------------------------------------

const TYPE_EN: Record<NodeType, string> = {
  project: "projects", artist: "artists (groups, units, solos)", character: "characters", person: "people (voice actors, writers, composers, arrangers)",
  work: "songs (and soundtrack cues, drama tracks)", release: "releases", concert: "concerts", venue: "venues", city: "cities",
};

export function llmsTxt(graph: GraphFile): string {
  const s = siteSummary(graph.meta);
  const { projects, artists } = hubs(graph);
  const link = (n: GNode) => `- [${names(n).join(" / ")}](${SITE_URL}${sharePath(n.k)})`;
  const counts = (["work", "release", "person", "character", "artist", "concert", "venue", "city", "project"] as NodeType[])
    .map((t) => `- ${fmt(graph.meta.counts[t] ?? 0)} ${TYPE_EN[t]}: \`${SITE_URL}n/${t}/<id>/\``).join("\n");
  return `# TakasakiInfo

> ${s.en}

${s.ja}

${s.ko}

Every entity has a page of its own, in plain HTML with schema.org JSON-LD: its names in Japanese, Korean and romaji, its facts (dates, credits, length, key and tempo), and every entity it is linked to. The data was last updated on ${graph.meta.dbLastUpdate.slice(0, 10)} and the site follows it within a day.

${counts}

The interactive map is at ${SITE_URL} (it needs JavaScript; \`?n=<type>:<id>\` opens a node). Every page is listed in ${SITE_URL}sitemap.xml.

## Data and API

- [TakasakiInfo API reference](${API_REFERENCE}): read-only REST API over the same database, JSON
- [OpenAPI document](${OPENAPI_URL}): \`/api/v1/{works,releases,persons,characters,artists,concerts,venues,cities,projects}/{id}\`, \`/api/v1/search?q=\`, set lists, credits, lineups
- [graph.json](${SITE_URL}data/graph.json): every node and link of the map, with layout and centrality
- [TakasakiInfo database on GitHub](${DATA_REPO}): the source data, with the evidence for each value
- [This site on GitHub](${SITE_REPO})

## Projects

${projects.map(link).join("\n")}

## Artists

${artists.map(link).join("\n")}
`;
}
