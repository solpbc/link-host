// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 sol pbc

import { describe, expect, it } from "vitest";
import SOURCE_FTL from "../i18n/catalog/source/en-US.ftl?raw";
import CASES from "../i18n/generated/cases.json";
import WRANGLER_TOML from "../wrangler.toml?raw";
import { EXTRO_AASA, SOLSTONE_AASA } from "./aasa";
import { MESSAGE_IDS, resolveLocale, t } from "./i18n";
import worker from "./index";

const HTML_CSP =
	"default-src 'self'; img-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const get = (url: string, init?: RequestInit) => worker.fetch(new Request(url, init));

function tomlSectionSettings(toml: string, sectionName: string): Map<string, string> {
	const settings = new Map<string, string>();
	let currentSection = "";

	for (const rawLine of toml.split("\n")) {
		const line = rawLine.replace(/\s+#.*$/, "").trim();
		if (!line) continue;

		const section = line.match(/^\[([^\]]+)]$/);
		if (section) {
			currentSection = section[1];
			continue;
		}

		if (currentSection !== sectionName) continue;
		const setting = line.match(/^([A-Za-z0-9_]+)\s*=\s*(.+)$/);
		if (setting) settings.set(setting[1], setting[2].trim());
	}

	return settings;
}

function workersLogsAreOff(toml: string): boolean {
	const observability = tomlSectionSettings(toml, "observability");
	const logs = tomlSectionSettings(toml, "observability.logs");

	return (
		observability.get("enabled") === "false" &&
		logs.get("enabled") === "false" &&
		logs.get("persist") === "false" &&
		logs.get("invocation_logs") === "false"
	);
}

describe("link-host Worker", () => {
	it("turns Workers Logs off in production config", () => {
		expect(workersLogsAreOff(WRANGLER_TOML)).toBe(true);
	});

	it.each([
		[
			"observability",
			"enabled = false\n\n[observability.logs]",
			"enabled = true\n\n[observability.logs]",
		],
		["logs", "[observability.logs]\nenabled = false", "[observability.logs]\nenabled = true"],
		["persistence", "persist = false", "persist = true"],
		["invocation logs", "invocation_logs = false", "invocation_logs = true"],
		["unspecified invocation logs", "invocation_logs = false", ""],
	])("fails the config guard when %s changes", (_name, from, to) => {
		const changed = WRANGLER_TOML.replace(from, to);

		expect(changed).not.toBe(WRANGLER_TOML);
		expect(workersLogsAreOff(changed)).toBe(false);
	});

	it("serves the solstone AASA only on go.solstone.app", async () => {
		const res = await get("https://go.solstone.app/.well-known/apple-app-site-association");
		const body = (await res.json()) as {
			applinks: { details: { appIDs: string[]; components: { "/": string }[] }[] };
			webcredentials?: { apps: string[] };
		};
		const solstoneAppId = SOLSTONE_AASA.applinks.details[0].appIDs[0];
		const solstoneMacAppId = SOLSTONE_AASA.applinks.details[1].appIDs[0];
		const extroAppId = EXTRO_AASA.applinks.details[0].appIDs[0];

		expect(res.status).toBe(200);
		expect(res.headers.get("Content-Type")).toBe("application/json");
		expect(res.headers.get("Cache-Control")).toBe("public, max-age=3600");
		expect(solstoneMacAppId).toBe("7QCG8V4M6H.app.solstone.observer");
		expect(body.applinks.details).toEqual([
			{ appIDs: [solstoneAppId], components: [{ "/": "/p" }, { "/": "/j" }, { "/": "/garmin" }] },
			{ appIDs: [solstoneMacAppId], components: [{ "/": "/j" }] },
		]);
		expect(body.webcredentials?.apps).toEqual([solstoneAppId]);
		expect(JSON.stringify(body)).not.toContain(extroAppId);
	});

	it("serves the extro AASA only on link.solpbc.org", async () => {
		const res = await get("https://link.solpbc.org/.well-known/apple-app-site-association");
		const body = (await res.json()) as {
			applinks: { details: { appIDs: string[]; components: { "/": string }[] }[] };
			webcredentials?: { apps: string[] };
		};
		const solstoneAppId = SOLSTONE_AASA.applinks.details[0].appIDs[0];
		const solstoneMacAppId = SOLSTONE_AASA.applinks.details[1].appIDs[0];
		const extroAppId = EXTRO_AASA.applinks.details[0].appIDs[0];

		expect(res.status).toBe(200);
		expect(body.applinks.details[0].appIDs).toEqual([extroAppId]);
		expect(body.applinks.details[0].components).toEqual([{ "/": "/x/sync" }]);
		expect(body).not.toHaveProperty("webcredentials");
		expect(JSON.stringify(body)).not.toContain(solstoneAppId);
		expect(JSON.stringify(body)).not.toContain(solstoneMacAppId);
	});

	it("serves the solstone landing page on go.solstone.app", async () => {
		const res = await get("https://go.solstone.app/p");

		expect(res.status).toBe(200);
		expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
		expect(res.headers.get("Content-Security-Policy")).toBe(HTML_CSP);
	});

	it("serves the static Garmin companion fallback only on go.solstone.app", async () => {
		const iosRes = await get("https://go.solstone.app/garmin", {
			headers: {
				"User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)",
			},
		});
		expect(iosRes.status).toBe(200);
		expect(iosRes.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
		expect(iosRes.headers.get("Content-Security-Policy")).toBe(HTML_CSP);
		expect(iosRes.headers.get("Set-Cookie")).toBeNull();
		expect(iosRes.headers.get("Vary")).toBe("User-Agent, Accept-Language");
		const iosHtml = await iosRes.text();
		expect(iosHtml).toContain("https://apps.apple.com/app/id6776850664");
		expect(iosHtml).toContain(
			"https://play.google.com/store/apps/details?id=app.solstone.observer.phone",
		);
		expect(iosHtml.indexOf("cta-ios")).toBeLessThan(iosHtml.indexOf("cta-android"));
		expect(iosHtml).not.toContain("<script");

		const androidHtml = await (
			await get("https://go.solstone.app/garmin", {
				headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 15) Mobile" },
			})
		).text();
		expect(androidHtml.indexOf("cta-android")).toBeLessThan(androidHtml.indexOf("cta-ios"));

		expect((await get("https://link.solpbc.org/garmin")).status).toBe(404);
		expect((await get("https://go.solstone.app/garmin", { method: "POST" })).status).toBe(405);
	});

	it.each([
		"/j",
		"/j.js",
		"/j-assets/badge-app-store.svg",
		"/j-assets/badge-google-play.png",
		"/j-assets/Comfortaa-Variable.woff2",
	])("keeps journal route %s on its own host without cookies", async (path) => {
		const res = await get(`https://go.solstone.app${path}`);
		expect(res.status).toBe(200);
		expect(res.headers.has("Set-Cookie")).toBe(false);
		expect((await get(`https://link.solpbc.org${path}`)).status).toBe(404);
		expect((await get(`https://unknown.invalid${path}`)).status).toBe(404);
		expect((await get(`https://go.solstone.app${path}`, { method: "POST" })).status).toBe(405);
	});

	it("keeps journal content under the same restrictive CSP and only local resources", async () => {
		const res = await get("https://go.solstone.app/j");
		expect(res.headers.get("Content-Security-Policy")).toBe(HTML_CSP);
		expect(res.headers.get("Vary")).toBe("User-Agent, Accept-Language");
		const html = await res.text();
		expect(html).toContain('<script src="/j.js" defer>');
		expect(html).not.toMatch(/<script(?![^>]*src=)/);
		expect(html).not.toMatch(/(?:src|url)\s*[=(]\s*["']?https?:/);
		const script = await (await get("https://go.solstone.app/j.js")).text();
		expect(script).not.toMatch(/fetch|XMLHttpRequest|sendBeacon|cookie|sessionStorage|indexedDB/);
		// Only the opt-in browser-local auto-open boolean ("1") touches localStorage;
		// the token itself is never persisted.
		expect(script).toContain('var AUTO_KEY = "solstone.journal.auto_open"');
		expect(script).toContain('storage.setItem(AUTO_KEY, "1")');
		expect(script).toContain("storage.removeItem(AUTO_KEY)");
	});

	it("renders the opt-in auto-open toggle only on eligible desktop non-Safari browsers", async () => {
		const eligible = [
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0",
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:161.0) Gecko/20100101 Firefox/161.0",
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36",
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:160.0) Gecko/20100101 Firefox/160.0",
			"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36",
			"Mozilla/5.0 (X11; Linux x86_64; rv:160.0) Gecko/20100101 Firefox/160.0",
		];
		for (const ua of eligible) {
			const html = await (
				await get("https://go.solstone.app/j", { headers: { "User-Agent": ua } })
			).text();
			expect(html).toContain('data-target="scheme"');
			expect(html).toContain('id="auto-open"');
			expect(html).toContain('id="auto-open-label" hidden');
			expect(html).not.toContain("checked");
		}

		const excluded = [
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
			"Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1",
			"Mozilla/5.0 (iPad; CPU OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/157.0.0.0 Mobile/15E148 Safari/604.1",
			"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/60.5 Safari/605.1.15",
			"Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Mobile Safari/537.36",
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Claude/2.31226.1 Chrome/152.0.7977.130 Safari/537.36",
			"Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36",
			"",
		];
		for (const ua of excluded) {
			const html = await (
				await get("https://go.solstone.app/j", { headers: { "User-Agent": ua } })
			).text();
			expect(html).not.toContain('id="auto-open"');
		}
	});

	it("offers a copy button instead of the app button inside Claude's built-in browser", async () => {
		const claude =
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Claude/2.31226.1 Chrome/152.0.7977.130 Safari/537.36";
		const res = await get("https://go.solstone.app/j", { headers: { "User-Agent": claude } });
		expect(res.headers.get("Vary")).toBe("User-Agent, Accept-Language");
		const pane = await res.text();
		expect(pane).toContain('data-target="copy"');
		expect(pane).toMatch(
			/<button class="primary" id="copy-link" type="button" data-copied="[^"]+">/,
		);
		expect(pane).toMatch(
			/<p class="copied" id="copied" role="status" data-text="[^"]+" data-failed="[^"]+"><\/p>/,
		);
		expect(pane).not.toContain('id="open-app"');
		const chromeos = await (
			await get("https://go.solstone.app/j", {
				headers: {
					"User-Agent": "Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) Chrome/157.0.0.0 Safari/537.36",
				},
			})
		).text();
		expect(chromeos).toContain('data-target=""');
		expect(chromeos).not.toContain('id="open-app"');
		expect(chromeos).not.toContain('class="recovery"');
		expect(chromeos).toContain('<section class="install">');
		expect(chromeos).not.toContain(t("link.journal.installbody"));
		expect(chromeos).toContain('<section id="missing" hidden>');
		expect(chromeos).toContain('<noscript><section id="nojs">');
		const unknownUa = await (
			await get("https://go.solstone.app/j", {
				headers: { "User-Agent": "" },
			})
		).text();
		expect(unknownUa).toContain('data-target=""');
		expect(unknownUa).not.toContain('id="open-app"');
		expect(unknownUa).not.toContain('class="recovery"');
		expect(unknownUa).toContain('<section class="install">');
		expect(unknownUa).not.toContain(t("link.journal.installbody"));
		const safari = await (
			await get("https://go.solstone.app/j", {
				headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) Safari/605.1.15" },
			})
		).text();
		expect(safari).toContain('data-target="scheme"');
		expect(safari).toContain('id="open-app"');
		expect(safari).not.toContain('id="copy-link"');
	});

	it("tells a desktop to paste the link and keeps the phone stores second", async () => {
		const desktop = await (
			await get("https://go.solstone.app/p", {
				headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0" },
			})
		).text();
		expect(desktop).toContain("pair this computer with your journal.");
		expect(desktop).toContain("on linux, you can also save the link as pairing-link.txt and run:");
		expect(desktop).not.toContain("save it as pairing-link.txt");
		expect(desktop).toContain("solstone-linux setup &lt; pairing-link.txt");
		expect(desktop).toContain("run solstone-linux confirm before starting the app again.");
		expect(desktop.indexOf("solstone app on this computer")).toBeLessThan(
			desktop.indexOf("cta-ios"),
		);
		const phone = await (
			await get("https://go.solstone.app/p", {
				headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)" },
			})
		).text();
		expect(phone).toContain("finish pairing your phone with your journal.");
		expect(phone).not.toContain("pair this computer");
	});

	it("gives the desktop page a hidden open-in-app button and its same-origin script", async () => {
		const desktop = await (
			await get("https://go.solstone.app/p", {
				headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) Safari/605.1.15" },
			})
		).text();
		expect(desktop).toContain('<div id="open-app-block" hidden>');
		expect(desktop).toContain('id="open-app"');
		expect(desktop).toContain('<script src="/p.js" defer></script>');
		expect(desktop.indexOf('id="open-app"')).toBeLessThan(desktop.indexOf("solstone-linux setup"));
		const phone = await (
			await get("https://go.solstone.app/p", {
				headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 15) Chrome/141.0 Mobile" },
			})
		).text();
		expect(phone).not.toContain("/p.js");

		const script = await get("https://go.solstone.app/p.js");
		expect(script.status).toBe(200);
		expect(script.headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");
		const body = await script.text();
		expect(body).toContain('"solstone://pair" + location.hash');
		expect(body).not.toMatch(/fetch|XMLHttpRequest|sendBeacon/);
		expect((await get("https://link.solpbc.org/p.js")).status).toBe(404);

		const linux = await (
			await get("https://go.solstone.app/p", {
				headers: { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0" },
			})
		).text();
		expect(linux).toContain("solstone-linux setup &lt; pairing-link.txt");
		expect(linux).toContain('id="open-app"');
		expect(linux).toContain("/p.js");
		expect(linux).toContain("copy it from the address bar");

		const chromeos = await (
			await get("https://go.solstone.app/p", {
				headers: { "User-Agent": "Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) Chrome/141.0" },
			})
		).text();
		expect(chromeos).toContain("pair this computer with your journal.");
		expect(chromeos).not.toContain('id="open-app"');
		expect(chromeos).not.toContain("/p.js");
	});

	it("serves solstone assetlinks only on go.solstone.app", async () => {
		const res = await get("https://go.solstone.app/.well-known/assetlinks.json");
		const body = (await res.json()) as {
			target: { package_name: string; sha256_cert_fingerprints: string[] };
		}[];

		// The association is the App Links security contract: the shipped phone
		// package, the certificate that signs the off-Play release, and nothing
		// else claimed. Pin all three — a silent regression to a placeholder or
		// a stray package claim breaks verification on real devices.
		expect(res.status).toBe(200);
		expect(body).toHaveLength(1);
		expect(body[0].target.package_name).toBe("app.solstone.observer.phone");
		expect(body[0].target.sha256_cert_fingerprints).toEqual([
			"12:DF:E3:2F:91:F7:18:25:90:09:27:37:91:7E:D7:19:33:7F:8F:9B:11:63:24:5B:3B:DC:34:79:A6:BE:26:60",
			"81:60:00:6B:5A:E1:41:87:03:B3:08:7E:08:6D:4C:D8:0D:64:C7:95:B0:72:C1:4C:81:C5:71:FC:3F:C2:34:A6",
		]);
	});

	it("does not serve the solstone landing page on link.solpbc.org", async () => {
		const res = await get("https://link.solpbc.org/p");

		expect(res.status).toBe(404);
	});

	it("serves the extro sync landing page on link.solpbc.org", async () => {
		const res = await get("https://link.solpbc.org/x/sync");

		expect(res.status).toBe(200);
		expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
	});

	it("does not serve host-specific verification or fallback routes on the wrong host", async () => {
		const linkAssetlinks = await get("https://link.solpbc.org/.well-known/assetlinks.json");
		const goExtroSync = await get("https://go.solstone.app/x/sync");

		expect(linkAssetlinks.status).toBe(404);
		expect(goExtroSync.status).toBe(404);
	});

	it("renders the bare host page from the requested hostname", async () => {
		const goRes = await get("https://go.solstone.app/");
		const goBody = await goRes.text();
		const linkRes = await get("https://link.solpbc.org/");
		const linkBody = await linkRes.text();

		expect(goRes.status).toBe(200);
		expect(goRes.headers.get("X-Robots-Tag")).toBe("noindex");
		expect(goBody).toContain("<h1>go.solstone.app</h1>");
		expect(goBody).toContain("<title>go.solstone.app</title>");
		expect(linkRes.status).toBe(200);
		expect(linkRes.headers.get("X-Robots-Tag")).toBe("noindex");
		expect(linkBody).toContain("link.solpbc.org");
	});

	it("serves shared robots.txt: root crawlable, /p and /x disallowed", async () => {
		const res = await get("https://go.solstone.app/robots.txt");
		const body = await res.text();

		expect(res.status).toBe(200);
		expect(res.headers.get("Content-Type")).toContain("text/plain");
		expect(body).toContain("Disallow: /p");
		expect(body).toContain("Disallow: /x");
		expect(body).toContain("Allow: /");
		expect(body).not.toMatch(/^Disallow: \/$/m);
	});

	it("rejects non-GET methods with Allow", async () => {
		const res = await get("https://go.solstone.app/p", { method: "POST" });

		expect(res.status).toBe(405);
		expect(res.headers.get("Allow")).toBe("GET, HEAD");
	});

	it("returns 404 for unknown routes", async () => {
		const res = await get("https://go.solstone.app/nope");

		expect(res.status).toBe(404);
	});

	it("keeps the i18n catalog, generated ESM bundle, and MessageId table in sync", () => {
		const ftlKeys = [...SOURCE_FTL.matchAll(/^([a-z0-9_.]+)\s*=/gm)].map((m) => m[1]).sort();
		const caseKeys = [...new Set(CASES.cases.map((c) => c.message_id))].sort();
		const idKeys = [...MESSAGE_IDS].sort();

		expect(idKeys).toEqual(ftlKeys);
		expect(caseKeys).toEqual(ftlKeys);

		for (const id of MESSAGE_IDS) {
			const rendered = t(id);
			expect(rendered.length).toBeGreaterThan(0);
			expect(rendered).not.toMatch(/[\u2068\u2069]/);
		}
	});

	it("negotiates packaged locales from Accept-Language and stays English in production", () => {
		expect(resolveLocale("es-419,en;q=0.8", ["en-US"])).toBe("en-US");
		expect(resolveLocale("es-419,en;q=0.8", ["en-US", "es-419"])).toBe("es-419");
		expect(resolveLocale("es-MX,es;q=0.9", ["en-US", "es-419"])).toBe("es-419");
		expect(resolveLocale("es", ["en-US", "es-419"])).toBe("es-419");
		expect(resolveLocale("fr-FR", ["en-US", "es-419"])).toBe("en-US");
	});
});
