import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { ConcertDetail } from "../shared/graph";
import { SHAREABLE_KEY, SITE_URL, sharePath, shareRoot } from "../shared/share";
import { analyze } from "../scripts/lib/analyze";
import { buildGraph } from "../scripts/lib/build-graph";
import { apiUrl, externalLinks, GTM_ID, linkGroups, nodePage, nodeSchema, pageTitle } from "../scripts/lib/node-page";
import { birthdayText, cardDescription, cardIndex, cardTitle, nodeCard, tri } from "../scripts/lib/og-card";
import { datePages, llmsTxt, siteSchema, siteStatic, sitemap } from "../scripts/lib/site-seo";
import { shareUrl } from "../src/lib/url";
import { fixture } from "./fixtures";

const built = buildGraph(fixture());
const a = analyze(built.nodes, built.edges, { iterations: 30 });
const nodes = [...built.nodes.values()].map((n) => ({ ...n, ...a.positions.get(n.k)!, m: a.metrics.get(n.k)! }));
const concerts = Object.fromEntries([...built.details].filter(([, d]) => d.t === "concert")) as Record<string, ConcertDetail>;
const ix = cardIndex({ nodes, edges: built.edges }, concerts);
const card = (k: string) => nodeCard(ix.nodes.get(k)!, ix);

describe("share pages", () => {
  it("puts a node at a path of its key, and finds the way back to the map", () => {
    expect(sharePath("work:alpha/w1")).toBe("n/work/alpha/w1/");
    expect(shareRoot("work:alpha/w1")).toBe("../../../../");
    expect(shareRoot("city:tokyo")).toBe("../../../");
    for (const n of nodes) expect(n.k).toMatch(SHAREABLE_KEY);
    expect(SHAREABLE_KEY.test("work:a b")).toBe(false);
  });

  it("copies the share page with the rest of the view, wherever the map is served", () => {
    expect(shareUrl("https://example.test/?n=work:alpha/w1&tab=related&p=alpha,beta", "work:alpha/w1"))
      .toBe("https://example.test/n/work/alpha/w1/?tab=related&p=alpha,beta");
    // never without a query: that is the node's own page, which stays instead of going on to the map
    expect(shareUrl("https://example.test/repo/?n=city:tokyo", "city:tokyo")).toBe("https://example.test/repo/n/city/tokyo/?map");
    expect(shareUrl("https://example.test/repo/index.html?n=city:tokyo#x", "city:tokyo")).toBe("https://example.test/repo/n/city/tokyo/?map");
    // a key that can't be a path keeps the map's own link
    expect(shareUrl("https://example.test/?n=work:odd%20key", "work:odd key")).toBe("https://example.test/?n=work:odd%20key");
  });

  it("gives the map and the API reference absolute preview URLs on the site", () => {
    for (const [file, url, image] of [["index.html", SITE_URL, "og/main.png"], ["api/index.html", `${SITE_URL}api/`, "og/api.png"]]) {
      const html = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      expect(html).toContain(`<meta property="og:url" content="${url}" />`);
      expect(html).toContain(`<meta property="og:image" content="${SITE_URL}${image}" />`);
    }
  });
});

describe("share cards", () => {
  it("writes labels in Japanese, Korean and English, each once", () => {
    expect(tri((d) => d.types.work)).toBe("楽曲 · 곡 · Song");
    expect(tri(() => "CV")).toBe("CV");
    expect(birthdayText("08-01")).toBe("8月1日 · 8월 1일 · August 1");
  });

  it("names a song by every spelling, with its artist, date and counts", () => {
    const c = card("work:alpha/w1");
    expect(c.kind).toBe("楽曲 · 곡 · Song");
    expect(c.title).toBe(ix.nodes.get("work:alpha/w1")!.n.ja);
    expect(cardTitle(c).split(" / ").length).toBe(1 + c.alt.length);
    expect(c.facts.find((f) => f.icon === "artist")?.text).toBe("Unit A");
    expect(c.stats.map((s) => s.label)).toContain("公演 · 공연 · Concerts");
    expect(c.stats.every((s) => s.value > 0)).toBe(true);
    expect(cardDescription(c)).toMatch(/^楽曲 · 곡 · Song \| /);
  });

  it("dates a tour from its first show to its last, venues in stop order", () => {
    const c = card("concert:alpha/live");
    expect(c.facts.find((f) => f.icon === "calendar")?.text).toBe("2021-05-01 – 2021-06-01");
    expect(c.stats.find((s) => s.label.startsWith("公演日"))?.value).toBe(3);
    expect(c.stats.find((s) => s.label.startsWith("会場"))?.value).toBe(2);
  });

  it("gives a character its CV and birthday", () => {
    const c = card("character:alpha/c2");
    expect(c.facts.find((f) => f.icon === "person")?.text).toBe(`CV ${ix.nodes.get("person:actor")!.n.ja}`);
    expect(c.facts.find((f) => f.icon === "hat")?.text).toBe(birthdayText("08-01"));
  });
});

describe("node pages", () => {
  const details = built.details;
  const page = (k: string) => nodePage({
    card: card(k), node: ix.nodes.get(k)!, ix, detail: details.get(k), image: `${SITE_URL}${sharePath(k)}og.png`, color: "#000", dbLastUpdate: "2026-01-02T00:00:00Z",
  });

  it("says in plain HTML what the node is and links every linked node's page", () => {
    const { html } = page("work:alpha/w1");
    expect(html).toContain(`<link rel="canonical" href="${SITE_URL}n/work/alpha/w1/">`);
    expect(html).toContain(`<h1><span lang="ja">曲一</span> / <span lang="ja-Latn">Song One</span></h1>`);
    // the lyricist's page, relative to this one
    expect(html).toContain(`href="../../../../n/person/writer/"`);
    expect(html).toContain(`href="../../../../?n=work:alpha/w1"`);
    expect(html).toContain(`<link rel="alternate" type="application/json" href="${apiUrl("work:alpha/w1")}">`);
    // a song's title names its artist, other nodes their type
    expect(html).toContain("<title>曲一 / Song One – Unit A | TakasakiInfo</title>");
    expect(pageTitle(ix.nodes.get("city:tokyo")!, card("city:tokyo"))).toMatch(/ – 都市 · 도시 · City \| TakasakiInfo$/);
  });

  /** Runs the page's head script in a fake browser: where it went, what it pushed, what it loaded. */
  const visit = (k: string, search: string) => {
    const script = page(k).html.match(/<script>(.*?)<\/script>/)![1];
    const out = { to: null as string | null, layer: [] as unknown[], loaded: [] as string[] };
    const window: { dataLayer?: unknown[] } = {};
    const document = { createElement: () => ({}), head: { appendChild: (el: { src: string }) => out.loaded.push(el.src) } };
    new Function("location", "window", "document", script)({ search, hash: "", replace: (u: string) => { out.to = u; } }, window, document);
    out.layer = window.dataLayer ?? [];
    return out;
  };

  it("goes on to the map only with a query, leaving out the marker", () => {
    expect(visit("city:tokyo", "").to).toBeNull();
    expect(visit("city:tokyo", "?map").to).toBe("../../../?n=city:tokyo");
    expect(visit("city:tokyo", "?tab=related&p=alpha").to).toBe("../../../?n=city:tokyo&tab=related&p=alpha");
  });

  it("loads the Google tag only on a visit that stays, after saying which node the page is", () => {
    const stays = visit("work:alpha/w1", "");
    expect(stays.loaded).toEqual([`https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`]);
    expect(stays.layer[0]).toEqual({ page_type: "node", node_type: "work", node_key: "work:alpha/w1" });
    // a link from the map goes on, and the map counts it
    const goes = visit("work:alpha/w1", "?map");
    expect(goes.loaded).toEqual([]);
    expect(goes.layer).toEqual([]);
    // the same container as the map's and the API reference's
    for (const file of ["index.html", "api/index.html"]) {
      expect(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")).toContain(`gtm.js?id=${GTM_ID}`);
    }
  });

  it("describes the node as schema.org, linked nodes by their pages", () => {
    const k = "work:alpha/w1";
    const n = ix.nodes.get(k)!;
    const s = nodeSchema(n, card(k), linkGroups(n, ix), details.get(k), ix);
    expect(s["@type"]).toBe("MusicComposition");
    expect(s.lyricist).toEqual([expect.objectContaining({ "@type": "Person", url: `${SITE_URL}n/person/writer/` })]);
    const live = nodeSchema(ix.nodes.get("concert:alpha/live")!, card("concert:alpha/live"), linkGroups(ix.nodes.get("concert:alpha/live")!, ix), details.get("concert:alpha/live"), ix);
    expect(live).toMatchObject({ "@type": "MusicEvent", startDate: "2021-05-01", endDate: "2021-06-01" });
  });

  it("links a node's pages elsewhere", () => {
    expect(externalLinks(details.get("concert:beta/fes"))).toEqual([{ label: "Fandom", url: "https://love-live.fandom.com/wiki/Beta_Fes" }]);
    expect(apiUrl("city:tokyo")).toBe("https://takasakiinfo-api.auroracaelum.com/api/v1/cities/tokyo");
  });

  it("changes its hash only when what it says changes", () => {
    const a = page("work:alpha/w1");
    const b = nodePage({ card: card("work:alpha/w1"), node: ix.nodes.get("work:alpha/w1")!, ix, detail: details.get("work:alpha/w1"), image: "other.png", color: "#000", dbLastUpdate: "2027-01-01T00:00:00Z" });
    expect(b.hash).toBe(a.hash);
    expect(page("work:alpha/w2").hash).not.toBe(a.hash);
  });
});

describe("site", () => {
  const graph = { format: 1 as const, meta: { format: "1", dbLastUpdate: "2026-01-02T00:00:00Z", source: "", builtAt: "", counts: { work: 3, person: 2 }, dateRange: null }, nodes, edges: built.edges, communities: [] };

  it("keeps a page's date until what it says changes", () => {
    const first = datePages({}, [{ key: "a", hash: "1" }, { key: "b", hash: "2" }], "2026-01-01");
    const next = datePages(first, [{ key: "a", hash: "1" }, { key: "b", hash: "3" }], "2026-02-01");
    expect(next).toEqual({ a: { hash: "1", lastmod: "2026-01-01" }, b: { hash: "3", lastmod: "2026-02-01" } });
    expect(sitemap([{ url: `${SITE_URL}?a&b`, lastmod: "2026-01-01" }])).toContain(`<url><loc>${SITE_URL}?a&amp;b</loc><lastmod>2026-01-01</lastmod></url>`);
  });

  it("summarises the site for readers without scripts and for language models", () => {
    expect(siteStatic(graph)).toContain(`<a href="n/project/alpha/">アルファ</a>`);
    expect(siteStatic(graph)).not.toContain("n/project/external/");
    expect(JSON.parse(siteSchema(graph))["@graph"].map((x: { "@type": string }) => x["@type"])).toEqual(["WebSite", "Dataset"]);
    expect(llmsTxt(graph)).toMatch(/^# TakasakiInfo\n\n> /);
    expect(llmsTxt(graph)).toContain(`- [アルファ / 알파 / Alpha](${SITE_URL}n/project/alpha/)`);
  });

  it("answers a missing path with a 404 page that isn't indexed and links home from any depth", () => {
    const html = readFileSync(new URL("../public/404.html", import.meta.url), "utf8");
    expect(html).toContain(`<meta name="robots" content="noindex">`);
    expect(html).toContain(`<a href="/">`);
    expect(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8")).toMatch(/"not_found_handling": "404-page"/);
  });

  it("has the placeholders the build fills in the map's page", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    expect(html).toContain(`<div id="root"><!--site:static--></div>`);
    expect(html).toContain("<!--site:schema-->");
  });
});
