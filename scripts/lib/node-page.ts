/**
 * The node pages, `n/<type>/<id>/`: what search engines and AI crawlers read of a node.
 *
 * The map draws everything with scripts, and crawlers that don't run them (most AI crawlers) see
 * an empty page there. So each node's share page (shared/share.ts) carries the node in plain
 * HTML: its names in every spelling, its facts, every node it is linked to (as links to their
 * pages, so a crawler can walk the whole database from any page), its external pages, and the
 * same as schema.org JSON-LD. Labels are in Japanese, Korean and English at once, like the cards.
 *
 * People opening the page from a search see it with a link into the map. A link copied in the
 * map always has a query (shareUrl in src/lib/url.ts), and those go straight on to the map, as
 * share links always have; the canonical URL has none and stays a page of its own.
 */

import { createHash } from "node:crypto";

import {
  FACT_RELATIONS, NODE_TYPES,
  type ArtistDetail, type CharacterDetail, type ConcertDetail, type Detail, type GNode, type NodeType,
  type PersonDetail, type ProjectDetail, type Relation, type ReleaseDetail, type VenueDetail, type WorkDetail,
} from "../../shared/graph";
import { MAP_PARAM, SITE_URL, sharePath, shareRoot } from "../../shared/share";
import { fandomUrl } from "../../src/lib/links";
import { cardDescription, cardTitle, spellings, tri, type CardIndex, type FactIcon, type NodeCard } from "./og-card";
import { HEIGHT, WIDTH } from "./og-render";

export const API_URL = "https://takasakiinfo-api.auroracaelum.com/api/v1/";
const API_PATH: Record<NodeType, string> = {
  project: "projects", artist: "artists", character: "characters", person: "persons", work: "works",
  release: "releases", concert: "concerts", venue: "venues", city: "cities",
};

/** The node in the TakasakiInfo API: `work:aqours/x` → `…/api/v1/works/aqours/x`. */
export function apiUrl(key: string): string {
  const i = key.indexOf(":");
  return `${API_URL}${API_PATH[key.slice(0, i) as NodeType]}/${key.slice(i + 1)}`;
}

export const pageUrl = (key: string) => `${SITE_URL}${sharePath(key)}`;

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const triOf = (ja: string, ko: string, en: string) => tri((_, l) => ({ ja, ko, en })[l]);

const T = {
  openMap: triOf("地図で見る", "지도에서 보기", "Open in the map"),
  links: triOf("外部リンク", "외부 링크", "External links"),
  data: triOf("データ", "데이터", "Data"),
  date: triOf("日付", "날짜", "Date"),
  audio: triOf("長さ・キー・テンポ", "길이·키·템포", "Length, key, tempo"),
  birthday: triOf("誕生日", "생일", "Birthday"),
  members: triOf("メンバー", "멤버", "Members"),
  roles: triOf("担当キャラクター", "담당 캐릭터", "Roles"),
  about: triOf(
    "TakasakiInfo は、ラブライブ！シリーズの楽曲・リリース・人物・キャラクター・公演をつないだデータベースです。",
    "TakasakiInfo는 러브 라이브! 시리즈의 곡·발매물·인물·캐릭터·공연을 서로 연결한 데이터베이스입니다.",
    "TakasakiInfo is a database of the Love Live! series that links its songs, releases, people, characters and concerts.",
  ),
};

/** What a fact of the card is, by its icon and the node's type. */
function factLabel(type: NodeType, icon: FactIcon): string {
  switch (icon) {
    case "calendar": return T.date;
    case "clock": return T.audio;
    case "hat": return T.birthday;
    case "character": return type === "artist" ? T.members : T.roles;
    case "person": return "CV";
    case "artist": return type === "character" ? tri((d) => d.types.artist) : tri((d) => d.rel[type === "release" ? "release_artist" : "performer"]);
    default: return tri((d) => d.types[icon as NodeType] ?? icon);
  }
}

// --- linked nodes --------------------------------------------------------------------------

export interface LinkGroup {
  rel: Relation;
  type: NodeType;
  nodes: GNode[];
}

/** Every node linked to `n` by a fact, by relation and type: strongest first, then the more central. */
export function linkGroups(n: GNode, ix: CardIndex): LinkGroup[] {
  const groups = new Map<string, { rel: Relation; type: NodeType; w: Map<string, { node: GNode; w: number }> }>();
  for (const l of ix.links.get(n.k) ?? []) {
    const id = `${l.rel}|${l.other.t}`;
    const g = groups.get(id) ?? { rel: l.rel, type: l.other.t, w: new Map() };
    groups.set(id, g);
    const prev = g.w.get(l.other.k);
    g.w.set(l.other.k, { node: l.other, w: (prev?.w ?? 0) + l.w });
  }
  const relOrder = (r: Relation) => (FACT_RELATIONS as readonly string[]).indexOf(r);
  return [...groups.values()]
    .sort((a, b) => relOrder(a.rel) - relOrder(b.rel) || NODE_TYPES.indexOf(a.type) - NODE_TYPES.indexOf(b.type))
    .map((g) => ({
      rel: g.rel, type: g.type,
      nodes: [...g.w.values()].sort((a, b) => b.w - a.w || b.node.m.pr - a.node.m.pr).map((x) => x.node),
    }));
}

/** A group's heading: the relation and the type of what is on the other side. */
function groupTitle(g: LinkGroup): string {
  const type = tri((d) => d.types[g.type]);
  return g.rel === "project" ? type : `${tri((d) => d.rel[g.rel])} — ${type}`;
}

// --- external pages ------------------------------------------------------------------------

export interface ExternalLink {
  label: string;
  url: string;
}

/** The node's pages elsewhere: official pages, the video, streaming, Fandom. */
export function externalLinks(detail: Detail | undefined): ExternalLink[] {
  if (!detail) return [];
  const out: ExternalLink[] = [];
  const add = (label: string, url: string | null | undefined) => {
    if (url && /^https?:\/\//.test(url) && !out.some((x) => x.url === url)) out.push({ label, url });
  };
  const name = (k: string) => tri((d) => d.linkNames[k]) || k;
  const ids = "externalIds" in detail ? detail.externalIds : undefined;
  switch (detail.t) {
    case "project":
      for (const [k, url] of Object.entries(detail.official)) add(name(k), url);
      break;
    case "release":
      for (const [k, url] of Object.entries(detail.links)) add(name(k), url);
      for (const s of detail.streaming) add(s.url.includes("music.youtube.com") ? "YouTube Music" : name("smartlink"), s.url);
      break;
    case "work": {
      const rep = detail.recordings.find((r) => r.representative) ?? detail.recordings[0];
      add("YouTube", rep?.mainLink);
      break;
    }
  }
  if (ids?.fandom) add("Fandom", fandomUrl(ids.fandom));
  return out;
}

// --- schema.org ----------------------------------------------------------------------------

type Json = Record<string, unknown>;

/** A Wikidata class for what schema.org has no type of: a fictional character. */
const FICTIONAL_CHARACTER = "https://www.wikidata.org/wiki/Q95074";

function schemaType(n: GNode): string {
  switch (n.t) {
    case "project": return "CreativeWorkSeries";
    case "artist": return n.s === "solo" ? "Person" : "MusicGroup";
    case "character": return "Thing";
    case "person": return "Person";
    case "work": return n.s === "drama" ? "CreativeWork" : "MusicComposition";
    case "release": return "MusicAlbum";
    case "concert": return "MusicEvent";
    case "venue": return "MusicVenue";
    case "city": return "City";
  }
}

function allNames(n: GNode): { name: string; alternateName?: string[] } {
  const [name = n.k, ...alt] = spellings(n);
  return alt.length ? { name, alternateName: alt } : { name };
}

/** A reference to another node: its type, name and page. */
function ref(n: GNode): Json {
  return {
    "@type": schemaType(n),
    ...(n.t === "character" ? { additionalType: FICTIONAL_CHARACTER } : {}),
    "@id": `${pageUrl(n.k)}#it`,
    name: allNames(n).name,
    url: pageUrl(n.k),
  };
}

/** `272` → `PT4M32S` */
const isoDuration = (sec: number) => `PT${Math.floor(sec / 60)}M${Math.round(sec % 60)}S`;

const RELEASE_TYPE: Record<string, string> = {
  single: "SingleRelease", digital_single: "SingleRelease", album: "AlbumRelease", mini_album: "EPRelease",
  compilation: "AlbumRelease", soundtrack: "AlbumRelease",
};

/** The node as schema.org: its own type and properties, linked nodes as references to their pages. */
export function nodeSchema(n: GNode, c: NodeCard, groups: LinkGroup[], detail: Detail | undefined, ix: CardIndex): Json {
  const url = pageUrl(n.k);
  const linked = (...rels: Relation[]) => groups.filter((g) => rels.includes(g.rel)).flatMap((g) => g.nodes);
  const refs = (...rels: Relation[]) => {
    const list = linked(...rels).map(ref);
    return list.length ? list : undefined;
  };
  const sameAs = externalLinks(detail).map((l) => l.url);
  const project = groups.find((g) => g.rel === "project" && g.type === "project")?.nodes[0];
  const out: Json = {
    "@type": schemaType(n),
    ...(n.t === "character" ? { additionalType: FICTIONAL_CHARACTER } : {}),
    "@id": `${url}#it`,
    ...allNames(n),
    url,
    description: cardDescription(c),
    ...(sameAs.length ? { sameAs } : {}),
  };
  const set = (k: string, v: unknown) => {
    if (v !== undefined && v !== null && !(Array.isArray(v) && !v.length)) out[k] = v;
  };
  switch (n.t) {
    case "work": {
      const d = detail as WorkDetail | undefined;
      set("composer", refs("composer"));
      set("lyricist", refs("lyricist"));
      set("datePublished", n.d);
      set("isPartOf", project && ref(project));
      if (n.s !== "drama") {
        const rep = d?.recordings.find((r) => r.representative);
        set("recordedAs", {
          "@type": "MusicRecording",
          name: allNames(n).name,
          byArtist: refs("performer"),
          ...(n.au?.dur ? { duration: isoDuration(n.au.dur) } : {}),
          ...(rep?.mainLink ? { url: rep.mainLink } : {}),
        });
      }
      break;
    }
    case "release": {
      const d = detail as ReleaseDetail | undefined;
      set("byArtist", refs("release_artist"));
      set("datePublished", d?.date ?? n.d);
      set("albumReleaseType", d && RELEASE_TYPE[d.type] && `https://schema.org/${RELEASE_TYPE[d.type]}`);
      set("recordLabel", d?.label && { "@type": "Organization", name: d.label });
      const tracks = linked("track");
      set("numTracks", tracks.length || undefined);
      set("track", tracks.map((w) => ({ "@type": "MusicRecording", name: allNames(w).name, recordingOf: ref(w) })));
      break;
    }
    case "concert": {
      const d = detail as ConcertDetail | undefined;
      const dates = (d?.stops ?? []).flatMap((s) => s.performances.map((p) => p.date)).sort();
      set("startDate", dates[0] ?? n.d);
      set("endDate", dates.length > 1 ? dates[dates.length - 1] : undefined);
      set("eventStatus", "https://schema.org/EventScheduled");
      const venues = linked("venue");
      set("location", venues.length ? venues.map(ref) : { "@type": "VirtualLocation", name: "Online" });
      set("eventAttendanceMode", `https://schema.org/${venues.length ? "OfflineEventAttendanceMode" : "OnlineEventAttendanceMode"}`);
      set("performer", refs("appearance"));
      set("workPerformed", refs("setlist"));
      break;
    }
    case "artist": {
      const d = detail as ArtistDetail | undefined;
      set("member", refs("member"));
      set("foundingDate", d?.lineups[0]?.from ?? n.d);
      set("isPartOf", project && ref(project));
      break;
    }
    case "character": {
      const d = detail as CharacterDetail | undefined;
      set("givenName", d?.givenName?.ja);
      set("familyName", d?.familyName?.ja);
      set("memberOf", refs("member"));
      set("subjectOf", project && ref(project));
      break;
    }
    case "person": {
      const d = detail as PersonDetail | undefined;
      set("givenName", d?.givenName?.ja);
      set("familyName", d?.familyName?.ja);
      set("birthDate", d?.birthday && /^\d{4}-/.test(d.birthday) ? d.birthday : undefined);
      break;
    }
    case "venue": {
      const d = detail as VenueDetail | undefined;
      const city = d?.city ? ix.nodes.get(d.city) : linked("city")[0];
      if (city) {
        set("containedInPlace", ref(city));
        set("address", { "@type": "PostalAddress", addressLocality: allNames(city).name });
      }
      break;
    }
    case "city":
      set("containsPlace", refs("city"));
      break;
    case "project": {
      const d = detail as ProjectDetail | undefined;
      set("copyrightNotice", (d?.copyright.find((x) => x.lang === "ja") ?? d?.copyright[0])?.text);
      break;
    }
  }
  return out;
}

// --- the page ------------------------------------------------------------------------------

const NAME_LANG: Record<string, string> = { ja: "ja", ko: "ko", rom: "ja-Latn" };

/** A node's names, each in its language. */
function namesHtml(n: GNode, tag = "span"): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const l of ["ja", "ko", "rom"] as const) {
    const v = n.n[l]?.trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    parts.push(`<${tag} lang="${NAME_LANG[l]}">${esc(v)}</${tag}>`);
  }
  return parts.join(" / ") || esc(n.k);
}

/** A linked node, by its page relative to this one: its first name, the others after, its date. */
function linkItem(from: string, n: GNode): string {
  const [first = n.k, ...rest] = spellings(n);
  const date = n.d && (n.t === "work" || n.t === "release" || n.t === "concert") ? ` <time datetime="${n.d}">${n.d}</time>` : "";
  return `<li><a href="${esc(shareRoot(from) + sharePath(n.k))}">${esc(first)}</a>${rest.length ? ` <span class="alt">${esc(rest.join(" / "))}</span>` : ""}${date}</li>`;
}

/** The Google Tag Manager container, the same as on the map and the API reference (index.html, api/index.html). */
export const GTM_ID = "GTM-KHFHDHMP";

/** What the page tells Analytics about itself, before the tag loads: GTM reads it as data layer variables. */
export function nodeLayer(n: GNode): Record<string, string> {
  return { page_type: "node", node_type: n.t, node_key: n.k };
}

/** Script that pushes `layer` and loads the Google tag, as index.html does (it defines `gtag`, sends `js`). */
function googleTag(layer: Record<string, string>): string {
  return `var w=window,d=document;w.dataLayer=w.dataLayer||[];w.dataLayer.push(${JSON.stringify(layer).replace(/</g, "\\u003c")});`
    + `w.gtag=function(){w.dataLayer.push(arguments)};w.gtag("js",new Date());`
    + `var s=d.createElement("script");s.async=true;s.src="https://www.googletagmanager.com/gtm.js?id=${GTM_ID}";d.head.appendChild(s);`;
}

export interface NodePage {
  html: string;
  /** a hash of what the page says (not its card image), for the sitemap's dates */
  hash: string;
}

const STYLE = `
:root{color-scheme:light dark;--fg:#1d1d1b;--muted:#6b6a66;--line:#e3e1db;--bg:#fbfaf7;--accent:#2a78d6}
@media (prefers-color-scheme:dark){:root{--fg:#ecebe7;--muted:#a3a19b;--line:#34332f;--bg:#161614;--accent:#6aa7ee}}
*{box-sizing:border-box}body{margin:0;font:15px/1.6 system-ui,-apple-system,"Hiragino Sans","Apple SD Gothic Neo","Noto Sans JP","Noto Sans KR",sans-serif;color:var(--fg);background:var(--bg)}
header,main,footer{max-width:860px;margin:0 auto;padding:0 20px}header{padding-top:16px;display:flex;justify-content:space-between;gap:12px;align-items:center}
header a{color:var(--fg);font-weight:600;text-decoration:none}a{color:var(--accent)}
.kind{margin:28px 0 4px;color:var(--muted);font-size:13px;display:flex;align-items:center;gap:8px}.dot{width:10px;height:10px;border-radius:50%;display:inline-block}
h1{margin:0;font-size:28px;line-height:1.3}h1 span:not(:first-child){font-weight:400;color:var(--muted)}
.open{display:inline-block;margin:16px 0 8px;padding:8px 14px;border-radius:8px;background:var(--accent);color:#fff;text-decoration:none;font-weight:600}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:20px 0}dt{color:var(--muted)}dd{margin:0}
h2{font-size:16px;margin:28px 0 6px;padding-bottom:4px;border-bottom:1px solid var(--line)}h2 small{color:var(--muted);font-weight:400}
ul{margin:0;padding-left:20px}li{margin:2px 0}.alt,time{color:var(--muted);font-size:13px}time{margin-left:6px}
footer{margin:40px auto 32px;color:var(--muted);font-size:13px}footer p{margin:4px 0}
`;

/**
 * The page's title, what a search result shows: every spelling, then what tells the node apart,
 * the artist of a song or a release (what people search a title with), else the node's type.
 */
export function pageTitle(n: GNode, c: NodeCard): string {
  const artist = n.t === "work" || n.t === "release" ? c.facts.find((f) => f.icon === "artist")?.text : undefined;
  return `${cardTitle(c)} – ${artist ?? c.kind} | TakasakiInfo`;
}

export interface PageInput {
  card: NodeCard;
  node: GNode;
  ix: CardIndex;
  detail: Detail | undefined;
  /** the card image's absolute URL */
  image: string;
  color: string;
  /** when the data was last changed, ISO */
  dbLastUpdate: string;
}

export function nodePage({ card: c, node: n, ix, detail, image, color, dbLastUpdate }: PageInput): NodePage {
  const key = n.k;
  const url = pageUrl(key);
  const root = shareRoot(key);
  const title = cardTitle(c);
  const desc = cardDescription(c);
  const target = `${root}?n=${key}`;
  const groups = linkGroups(n, ix);
  const ext = externalLinks(detail);

  const facts = c.facts.map((f) => `<dt>${esc(factLabel(n.t, f.icon))}</dt><dd>${esc(f.text)}</dd>`).join("");
  const sections = groups.map((g) => `<section><h2>${esc(groupTitle(g))} <small>${g.nodes.length.toLocaleString("en-US")}</small></h2><ul>${g.nodes.map((o) => linkItem(key, o)).join("")}</ul></section>`).join("\n");
  const links = ext.length ? `<section><h2>${esc(T.links)}</h2><ul>${ext.map((l) => `<li><a href="${esc(l.url)}" rel="noopener">${esc(l.label)}</a></li>`).join("")}</ul></section>` : "";

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": url,
        url,
        name: title,
        description: desc,
        inLanguage: ["ja", "ko", "en"],
        isPartOf: { "@id": `${SITE_URL}#website` },
        about: { "@id": `${url}#it` },
        primaryImageOfPage: image,
      },
      nodeSchema(n, c, groups, detail, ix),
    ],
  };

  // what the page says, apart from its image and the date of the data
  const body = `<main>
<p class="kind"><span class="dot" style="background:${color}" aria-hidden="true"></span>${esc([c.kind, ...c.tags].join(" · "))}</p>
<h1>${namesHtml(n)}</h1>
<a class="open" href="${esc(target)}">${esc(T.openMap)}</a>
${facts ? `<dl>${facts}</dl>` : ""}
${sections}
${links}
</main>`;
  const hash = createHash("sha256").update(title).update(desc).update(body).update(JSON.stringify(schema["@graph"][1])).digest("hex").slice(0, 16);

  // the map's links have a query: on to the map with it, as share links always went (MAP_PARAM only marks one).
  // Only a visit that stays loads the Google tag, so one that goes on is counted once, by the map.
  const redirect = `(function(){var q=location.search.slice(1).split("&").filter(function(p){return p&&p!==${JSON.stringify(MAP_PARAM)}&&p.indexOf(${JSON.stringify(`${MAP_PARAM}=`)})!==0});`
    + `if(location.search){location.replace(${JSON.stringify(target)}+(q.length?"&"+q.join("&"):"")+location.hash);return}`
    + `${googleTag(nodeLayer(n))}})()`;

  const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>${redirect}</script>
<title>${esc(pageTitle(n, c))}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<link rel="alternate" type="application/json" href="${esc(apiUrl(key))}">
<meta name="theme-color" content="${color}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="TakasakiInfo">
<meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="${WIDTH}">
<meta property="og:image:height" content="${HEIGHT}">
<meta property="og:image:alt" content="${esc(`${c.kind}: ${title}`)}">
<meta property="og:locale" content="ja_JP">
<meta property="og:locale:alternate" content="ko_KR">
<meta property="og:locale:alternate" content="en_US">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(schema).replace(/</g, "\\u003c")}</script>
<style>${STYLE.trim()}</style>
</head>
<body>
<header><a href="${esc(root)}">TakasakiInfo</a><a href="${esc(target)}">${esc(T.openMap)} →</a></header>
${body}
<footer>
<p>${esc(T.about)}</p>
<p>${esc(T.data)}: <a href="${esc(apiUrl(key))}">TakasakiInfo API (JSON)</a> · <a href="${esc(root)}api/">API reference</a> · <time datetime="${esc(dbLastUpdate)}">${esc(dbLastUpdate.slice(0, 10))}</time></p>
</footer>
</body>
</html>
`;
  return { html, hash };
}
