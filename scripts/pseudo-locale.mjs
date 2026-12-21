// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 sol pbc

// Dev/test-only en-XA pseudo-locale check for link-host.
//
// Transforms lowered Fluent static text nodes from
// i18n/generated/esm/link-host/en-US.ftl into bracketed, vowel-expanded
// `⟦...⟧` strings BEFORE placeable interpolation, keeping Fluent string-literal
// protected slots, fixed marks, and verbatim third-party trademark/badge text
// intact. Injects the transformed catalog in memory via Node's module hooks so
// committed i18n/catalog/ and i18n/generated/ bytes never change.
//
// Usage:
//   node scripts/pseudo-locale.mjs --strict
//   node scripts/pseudo-locale.mjs --host go.solstone.app --serve 8789

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import module from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FluentResource } from "../i18n/generated/esm/vendor/fluent-bundle/index.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC_DIR = path.join(ROOT, "src");
const META_DIR = path.join(ROOT, "i18n/catalog/meta");
const SOURCE_FTL_PATH = path.join(ROOT, "i18n/catalog/source/en-US.ftl");
const LOWERED_FTL_PATH = path.join(ROOT, "i18n/generated/esm/link-host/en-US.ftl");
const CATALOGS_MJS_PATH = path.join(ROOT, "i18n/generated/esm/link-host/catalogs.mjs");

// Fixed marks and literal URLs/domains preserved unmutated inside static text.
// Domains/URLs appear before bare `solstone` so `solstone.app` stays intact;
// `sol pbc` stays intact so `/` linkification continues to match.
const PRESERVED_SPAN_RE =
	/(https?:\/\/[^\s]+|github\.com\/solpbc\/link-host|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:app|org|me)(?:\/[^\s.,;:]*)?|solstone|sol pbc|\bvit\b)/g;

const VOWEL_MAP = {
	a: "áá",
	e: "éé",
	i: "íí",
	o: "óó",
	u: "úú",
	A: "ÁÁ",
	E: "ÉÉ",
	I: "ÍÍ",
	O: "ÓÓ",
	U: "ÚÚ",
};

const EXACT_LINUX_COMMAND =
	"systemctl --user stop solstone-linux\nsolstone-linux setup < pairing-link.txt\nsystemctl --user start solstone-linux";

const UAS = {
	ios: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1",
	ipadCrios:
		"Mozilla/5.0 (iPad; CPU OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/157.0.0.0 Mobile/15E148 Safari/604.1",
	android:
		"Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Mobile Safari/537.36",
	macosSafari:
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
	macosChrome:
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36",
	macosFirefox:
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:160.0) Gecko/20100101 Firefox/160.0",
	windowsChrome:
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
	windowsEdge:
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0",
	windowsFirefox:
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:161.0) Gecko/20100101 Firefox/161.0",
	linuxChrome:
		"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36",
	linuxFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:160.0) Gecko/20100101 Firefox/160.0",
	linuxSafari:
		"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/60.5 Safari/605.1.15",
	chromeos:
		"Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36",
	claudeDesktop:
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Claude/2.31226.1 Chrome/152.0.7977.130 Safari/537.36",
	unknownEmpty: "",
};

const VALID_JOURNAL_TOKEN = "_Ab-09_token~123456";
const MAX_JOURNAL_TOKEN = `${"_Ab-09".repeat(85)}AZ~235959`;
const VALID_PAIR_FRAG = "0R0J6HB7H6NWVVR1VTPVXVYAZTXBW0938NKRKAYDXW00";

function messageResourceKey(id) {
	return `m${Buffer.from(id, "utf8").toString("hex")}`;
}

function loadSourceCatalog() {
	const raw = fs.readFileSync(SOURCE_FTL_PATH, "utf8");
	const entries = new Map();
	let currentId = null;
	for (const line of raw.split(/\r?\n/)) {
		if (!line.trim() || line.trimStart().startsWith("#")) continue;
		const match = line.match(/^([a-z0-9_.-]+)\s*=\s*(.*)$/);
		if (match) {
			currentId = match[1];
			entries.set(currentId, match[2].trim());
		} else if (currentId && /^\s+/.test(line)) {
			entries.set(currentId, `${entries.get(currentId)}\n${line.trim()}`);
		}
	}
	return entries;
}

function loadMetaInfo() {
	const protectedLiterals = new Set();
	const metaById = new Map();
	for (const name of fs.readdirSync(META_DIR).sort()) {
		if (!name.endsWith(".json")) continue;
		const id = name.slice(0, -5);
		const data = JSON.parse(fs.readFileSync(path.join(META_DIR, name), "utf8"));
		metaById.set(id, data);
		for (const slot of data.protected_slots ?? []) {
			if (slot && typeof slot.value === "string") protectedLiterals.add(slot.value);
		}
	}
	return { metaById, protectedLiterals };
}

function expandVowels(segment) {
	let out = "";
	let lastIndex = 0;
	for (const match of segment.matchAll(PRESERVED_SPAN_RE)) {
		const plain = segment.slice(lastIndex, match.index);
		out += plain.replace(/[aeiouAEIOU]/g, (ch) => VOWEL_MAP[ch]);
		out += match[0];
		lastIndex = match.index + match[0].length;
	}
	out += segment.slice(lastIndex).replace(/[aeiouAEIOU]/g, (ch) => VOWEL_MAP[ch]);
	return out;
}

function pseudoStaticText(text) {
	if (!text) return "";
	const leading = text.match(/^\s*/)[0];
	const trailing = text.match(/\s*$/)[0];
	const core = text.slice(leading.length, text.length - trailing.length);
	if (!core || !/[A-Za-z]/.test(core)) return text;
	return `${leading}⟦${expandVowels(core)}⟧${trailing}`;
}

function serializeFtlLiteral(value) {
	return `{ "${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}" }`;
}

function pseudoPattern(pattern) {
	if (typeof pattern === "string") {
		return pseudoStaticText(pattern);
	}
	if (Array.isArray(pattern)) {
		return pattern
			.map((el) => {
				if (typeof el === "string") return pseudoStaticText(el);
				if (el && el.type === "str") return serializeFtlLiteral(el.value);
				throw new Error(`Unsupported lowered Fluent element: ${JSON.stringify(el)}`);
			})
			.join("");
	}
	throw new Error(`Unsupported Fluent pattern: ${JSON.stringify(pattern)}`);
}

function buildPseudoFtl(sourceEntries) {
	const lowered = fs.readFileSync(LOWERED_FTL_PATH, "utf8");
	const resource = new FluentResource(lowered);
	assert.equal(
		resource.body.length,
		sourceEntries.size,
		`Lowered FTL entry count (${resource.body.length}) != source FTL (${sourceEntries.size})`,
	);

	const lines = [];
	for (const entry of resource.body) {
		assert.equal(
			Object.keys(entry.attributes ?? {}).length,
			0,
			`Unexpected Fluent attributes on ${entry.id}`,
		);
		lines.push(`${entry.id} = ${pseudoPattern(entry.value)}`);
	}
	return `${lines.join("\n\n")}\n`;
}

function registerPseudoWorkerHooks(pseudoFtl, usePseudo) {
	module.registerHooks({
		resolve(specifier, context, nextResolve) {
			if (
				(specifier.startsWith("./") || specifier.startsWith("../")) &&
				context.parentURL &&
				context.parentURL.startsWith(pathToFileURL(SRC_DIR).href) &&
				!path.extname(specifier)
			) {
				const candidate = path.resolve(path.dirname(fileURLToPath(context.parentURL)), `${specifier}.ts`);
				if (fs.existsSync(candidate)) {
					return { url: pathToFileURL(candidate).href, shortCircuit: true };
				}
			}
			return nextResolve(specifier, context);
		},
		load(url, context, nextLoad) {
			if (usePseudo && url === pathToFileURL(CATALOGS_MJS_PATH).href) {
				const loaded = nextLoad(url, context);
				const originalSource =
					typeof loaded.source === "string"
						? loaded.source
						: Buffer.from(loaded.source).toString("utf8");
				const marker = '"en-US": ';
				const idx = originalSource.indexOf(marker);
				assert.notEqual(idx, -1, "Could not locate en-US catalog entry in catalogs.mjs");
				const updated = originalSource.replace(
					/"en-US":\s*"(?:\\.|[^"\\])*"/,
					`"en-US": ${JSON.stringify(pseudoFtl)}`,
				);
				assert.notEqual(updated, originalSource, "Failed to substitute en-US with en-XA FTL");
				return { format: "module", source: updated, shortCircuit: true };
			}
			return nextLoad(url, context);
		},
	});
}

function decodeEntities(text) {
	return text
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/g, "&");
}

function stripPseudoSpans(text, label) {
	let depth = 0;
	let outside = "";
	for (const ch of text) {
		if (ch === "⟦") {
			assert.equal(depth, 0, `${label}: nested ⟦ in ${JSON.stringify(text)}`);
			depth += 1;
		} else if (ch === "⟧") {
			assert.equal(depth, 1, `${label}: unmatched ⟧ in ${JSON.stringify(text)}`);
			depth -= 1;
		} else if (depth === 0) {
			outside += ch;
		}
	}
	assert.equal(depth, 0, `${label}: unclosed ⟦ in ${JSON.stringify(text)}`);
	return outside;
}

function assertOnlyAllowlistedRuns(text, allowPhrases, label) {
	let remaining = stripPseudoSpans(text, label);
	const sorted = [...allowPhrases].sort((a, b) => b.length - a.length);
	for (const phrase of sorted) {
		if (!phrase) continue;
		remaining = remaining.split(phrase).join(" ");
	}
	const stray = remaining.match(/[A-Za-z]+/g);
	assert.equal(
		stray,
		null,
		`${label}: unallowlisted unbracketed alphabetic run(s) ${JSON.stringify(stray)} in ${JSON.stringify(text)} (after strip: ${JSON.stringify(remaining)})`,
	);
}

function stripScriptsAndStyles(html) {
	return html
		.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
		.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
}

function extractTagAttributes(html, attrName) {
	const cleaned = stripScriptsAndStyles(html);
	const results = [];
	const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "gi");
	for (const match of cleaned.matchAll(re)) {
		results.push(decodeEntities(match[1] ?? match[2] ?? ""));
	}
	return results;
}

const BLOCK_BOUNDARY_RE =
	/<\/?(?:body|div|main|section|header|footer|article|nav|aside|noscript|details|summary|h[1-6]|p|ul|ol|li|figure|figcaption|blockquote|hr|br|table|thead|tbody|tr|td|th|form|fieldset|label|button)\b[^>]*>/gi;

function extractBlockTexts(html) {
	const withoutNonVisible = stripScriptsAndStyles(html);

	const blocks = [];
	for (const title of withoutNonVisible.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)) {
		blocks.push({ kind: "title", text: decodeEntities(title[1]).trim() });
	}
	const bodyMatch = withoutNonVisible.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
	assert.ok(bodyMatch, "HTML document missing <body>");
	let body = bodyMatch[1];
	body = body.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner) => {
		blocks.push({ kind: "pre", text: decodeEntities(inner).trim() });
		return "\n";
	});
	// Split on every block element boundary so standalone anchors like
	// `<a class="primary" id="open-app">` and any text in `<div>`/`<section>`/
	// `<noscript>` are checked while keeping inline tags inside phrasing blocks intact.
	const chunks = body.split(BLOCK_BOUNDARY_RE);
	for (const chunk of chunks) {
		const text = decodeEntities(chunk.replace(/<[^>]+>/g, " "))
			.replace(/\s+/g, " ")
			.trim();
		if (text) blocks.push({ kind: "body", text });
	}
	return blocks;
}

function checkHtmlDocument(html, { routeLabel, host, allowPhrases, expectedLiteralPhrases }) {
	const blocks = extractBlockTexts(html);
	assert.ok(blocks.length > 0, `${routeLabel}: extracted zero text blocks`);
	assert.ok(
		blocks.some((b) => b.kind === "title"),
		`${routeLabel}: missing <title>`,
	);

	const hostAllow = new Set([...allowPhrases, host]);
	for (const block of blocks) {
		if (block.kind === "pre") {
			assert.equal(
				block.text,
				EXACT_LINUX_COMMAND,
				`${routeLabel}: unexpected <pre> command text ${JSON.stringify(block.text)}`,
			);
			continue;
		}
		assertOnlyAllowlistedRuns(block.text, hostAllow, `${routeLabel} <${block.kind}>`);
	}

	for (const attr of ["placeholder", "aria-label", "title", "alt", "data-copied", "data-text", "data-failed"]) {
		for (const val of extractTagAttributes(html, attr)) {
			assertOnlyAllowlistedRuns(val, hostAllow, `${routeLabel} [${attr}]`);
		}
	}

	for (const phrase of expectedLiteralPhrases) {
		assert.ok(
			html.includes(phrase),
			`${routeLabel}: expected literal/protected phrase ${JSON.stringify(phrase)} missing or mutated`,
		);
	}
}

function createFakeJournalDom(html, { hash = "", storage = null, clipboard = null, navType = "navigate" }) {
	const mainMatch = html.match(/<main\b[^>]*data-target="([^"]*)"[^>]*>/);
	assert.ok(mainMatch, "journal HTML missing <main data-target=...>");
	const target = mainMatch[1];

	const getSectionTitle = (id) => {
		const m = html.match(new RegExp(`<section id="${id}"[^>]*>[\\s\\S]*?<h1[^>]*>([\\s\\S]*?)<\\/h1>`));
		return m ? decodeEntities(m[1]).trim() : "";
	};

	const listeners = new Map();
	const linkEvents = new Map();
	const linkAttrs = new Map();
	const createdAreas = [];
	const removedAreas = [];
	let copyClick = null;
	let autoChange = null;
	const assigned = [];

	const makeSection = (id) => ({
		hidden: new RegExp(`<section id="${id}"[^>]*\\bhidden\\b`).test(html),
		querySelector: () => ({ textContent: getSectionTitle(id) }),
	});

	const ready = makeSection("ready");
	const missing = makeSection("missing");
	const invalid = makeSection("invalid");

	const hasOpen = html.includes('id="open-app"');
	const link = hasOpen
		? {
				hidden: false,
				setAttribute: (k, v) => linkAttrs.set(k, v),
				removeAttribute: (k) => linkAttrs.delete(k),
				addEventListener: (e, fn) => linkEvents.set(e, fn),
			}
		: null;

	const hasAuto = html.includes('id="auto-open"');
	const autoLabel = hasAuto ? { hidden: true } : null;
	const autoBox = hasAuto
		? {
				checked: false,
				addEventListener: (e, fn) => {
					if (e === "change") autoChange = fn;
				},
			}
		: null;

	const copyBtnMatch = html.match(/<button\b([^>]*\bid="copy-link"[^>]*)>([\s\S]*?)<\/button>/);
	const copyAttr = (name) => {
		if (!copyBtnMatch) return null;
		const m = copyBtnMatch[1].match(new RegExp(`\\b${name}="([^"]*)"`));
		return m ? decodeEntities(m[1]) : null;
	};
	const copy = copyBtnMatch
		? {
				textContent: decodeEntities(copyBtnMatch[2]).trim(),
				getAttribute: (k) => copyAttr(k),
				addEventListener: (e, fn) => {
					if (e === "click") copyClick = fn;
				},
			}
		: null;

	const copiedMatch = html.match(/<p[^>]*id="copied"[^>]*>/);
	const copiedTag = copiedMatch ? copiedMatch[0] : "";
	const copiedAttr = (name) => {
		const m = copiedTag.match(new RegExp(`${name}="([^"]*)"`));
		return m ? decodeEntities(m[1]) : null;
	};
	const copied = copiedMatch
		? {
				textContent: "",
				getAttribute: (k) => copiedAttr(k),
			}
		: null;

	const elements = {
		ready,
		missing,
		invalid,
		"open-app": link,
		"auto-open-label": autoLabel,
		"auto-open": autoBox,
		"copy-link": copy,
		copied,
	};

	const execImpl = { fn: () => false };
	const location = {
		hash,
		origin: "https://go.solstone.app",
		pathname: "/j",
		search: "?utm_source=test",
		href: `https://go.solstone.app/j${hash}`,
		assign: (url) => assigned.push(url),
	};
	const doc = {
		title: "",
		body: {
			appendChild: (el) => createdAreas.push(el),
		},
		createElement: () => {
			const el = {
				value: "",
				select: () => undefined,
				remove: () => removedAreas.push(el),
			};
			return el;
		},
		execCommand: () => execImpl.fn(),
		getElementById: (id) => elements[id] ?? null,
		querySelector: (sel) => (sel === "main" ? { getAttribute: () => target } : null),
	};
	const win = {
		addEventListener: (e, fn) => listeners.set(e, fn),
		navigator: { clipboard: clipboard ?? undefined },
		performance: {
			getEntriesByType: (kind) => (kind === "navigation" ? [{ type: navType }] : []),
		},
	};
	if (storage === "throw") {
		Object.defineProperty(win, "localStorage", {
			get() {
				throw new Error("SecurityError");
			},
		});
	} else if (storage) {
		win.localStorage = storage;
	}

	return {
		target,
		win,
		doc,
		location,
		ready,
		missing,
		invalid,
		link,
		linkAttrs,
		autoLabel,
		autoBox,
		copy,
		copied,
		assigned,
		createdAreas,
		removedAreas,
		setExecCommand(fn) {
			execImpl.fn = fn;
		},
		fire(name) {
			listeners.get(name)?.();
		},
		clickCopy() {
			assert.ok(copyClick, "copy click handler missing");
			copyClick();
		},
		toggleAuto(checked) {
			assert.ok(autoBox && autoChange, "auto-open handler missing");
			autoBox.checked = checked;
			autoChange();
		},
		activateLink(name = "click") {
			let prevented = false;
			linkEvents.get(name)?.({
				preventDefault: () => {
					prevented = true;
				},
			});
			return prevented;
		},
	};
}

function createFakePairDom(html, hash = "") {
	const listeners = new Map();
	const linkEvents = new Map();
	const linkAttrs = new Map();
	const block = { hidden: html.includes('id="open-app-block" hidden') };
	const link = {
		setAttribute: (k, v) => linkAttrs.set(k, v),
		removeAttribute: (k) => linkAttrs.delete(k),
		addEventListener: (e, fn) => linkEvents.set(e, fn),
	};
	const elements = { "open-app-block": block, "open-app": link };
	const location = { hash };
	const doc = { getElementById: (id) => elements[id] ?? null };
	const win = { addEventListener: (e, fn) => listeners.set(e, fn) };
	return {
		win,
		doc,
		location,
		block,
		linkAttrs,
		fire: (name) => listeners.get(name)?.(),
		activate(name = "click") {
			let prevented = false;
			linkEvents.get(name)?.({
				preventDefault: () => {
					prevented = true;
				},
			});
			return prevented;
		},
	};
}

function makeMemoryStorage(initial = []) {
	const map = new Map(initial);
	return {
		map,
		getItem: (k) => map.get(k) ?? null,
		setItem: (k, v) => map.set(k, v),
		removeItem: (k) => map.delete(k),
	};
}

async function flushMicrotasks() {
	await Promise.resolve();
	await Promise.resolve();
	await Promise.resolve();
}

async function runStrictChecks(worker, sourceEntries, metaInfo) {
	const { protectedLiterals } = metaInfo;
	const allowPhrases = new Set([...protectedLiterals]);
	const pseudoFtl = buildPseudoFtl(sourceEntries);

	// 1. Check that every catalog message was pseudo-localized
	// and that protected_slots literals remain intact outside ⟦...⟧.
	assert.ok(
		sourceEntries.size >= 53,
		`Expected at least 53 catalog messages, found ${sourceEntries.size}`,
	);
	const pseudoResource = new FluentResource(pseudoFtl);
	const pseudoByKey = new Map(pseudoResource.body.map((e) => [e.id, e.value]));
	for (const [id] of sourceEntries) {
		const key = messageResourceKey(id);
		assert.ok(pseudoByKey.has(key), `Missing pseudo entry for ${id}`);
		const value = pseudoByKey.get(key);
		const flattened =
			typeof value === "string"
				? value
				: value.map((el) => (typeof el === "string" ? el : el.value)).join("");
		assert.ok(
			flattened.includes("⟦") && flattened.includes("⟧"),
			`Catalog message ${id} was not bracketed in en-XA: ${JSON.stringify(flattened)}`,
		);
		const outside = stripPseudoSpans(flattened, `catalog:${id}`);
		assertOnlyAllowlistedRuns(flattened, allowPhrases, `catalog:${id}`);
		for (const slot of metaInfo.metaById.get(id)?.protected_slots ?? []) {
			assert.ok(
				outside.includes(slot.value),
				`protected_slot ${JSON.stringify(slot.value)} in ${id} was not kept outside ⟦...⟧`,
			);
		}
	}

	const get = (url, init) => worker.fetch(new Request(url, init));
	let scenarioCount = 0;
	const checkRoute = async (label, url, opts, assertions = {}) => {
		scenarioCount += 1;
		const res = await get(url, opts);
		assert.equal(res.status, assertions.status ?? 200, `${label}: unexpected status`);
		assert.equal(res.headers.get("Set-Cookie"), null, `${label}: unexpected Set-Cookie`);
		if (assertions.html) {
			const html = await res.text();
			assert.match(res.headers.get("Content-Type") ?? "", /text\/html/, `${label}: wrong MIME`);
			assert.match(res.headers.get("Content-Security-Policy") ?? "", /connect-src 'none'/, `${label}: missing connect-src 'none'`);
			assert.match(res.headers.get("Content-Security-Policy") ?? "", /script-src 'self'/, `${label}: missing script-src 'self'`);
			assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), `${label}: unexpected inline <script>`);
			checkHtmlDocument(html, {
				routeLabel: label,
				host: new URL(url).hostname,
				allowPhrases,
				expectedLiteralPhrases: assertions.expectedLiterals ?? [],
			});
			return html;
		}
		return res;
	};

	// 2. go.solstone.app routes
	const goIndex = await checkRoute("go:/", "https://go.solstone.app/", undefined, {
		html: true,
		expectedLiterals: [
			'<a href="https://github.com/solpbc/link-host">github.com/solpbc/link-host</a>',
			'<a href="https://solpbc.org">sol pbc</a>',
		],
	});
	assert.ok(goIndex.includes("<h1>go.solstone.app</h1>"), "go:/ missing host h1");

	for (const uaKey of ["ios", "android", "macosSafari", "windowsChrome", "linuxFirefox", "chromeos"]) {
		const html = await checkRoute(
			`go:/p:${uaKey}`,
			"https://go.solstone.app/p",
			{ headers: { "User-Agent": UAS[uaKey] } },
			{ html: true, expectedLiterals: ["go.solstone.app"] },
		);
		if (uaKey === "macosSafari" || uaKey === "windowsChrome" || uaKey === "linuxFirefox") {
			assert.ok(html.includes('src="/p.js"'), `go:/p:${uaKey} missing /p.js`);
			assert.ok(html.includes("pairing-link.txt"), `go:/p:${uaKey} missing pairing-link.txt`);
			assert.ok(html.includes("solstone-linux confirm"), `go:/p:${uaKey} missing confirm command`);
		} else {
			assert.ok(!html.includes('src="/p.js"'), `go:/p:${uaKey} should not load /p.js`);
		}
		if (uaKey === "android") {
			assert.ok(html.indexOf("cta-android") < html.indexOf("cta-ios"), "go:/p:android CTA order");
		}
		if (uaKey === "ios") {
			assert.ok(html.indexOf("cta-ios") < html.indexOf("cta-android"), "go:/p:ios CTA order");
		}
	}

	const pairJs = await (await checkRoute("go:/p.js", "https://go.solstone.app/p.js")).text();
	const desktopPairHtml = await (
		await get("https://go.solstone.app/p", { headers: { "User-Agent": UAS.linuxFirefox } })
	).text();
	const pairNoFrag = createFakePairDom(desktopPairHtml, "");
	new Function("window", "document", "location", pairJs)(pairNoFrag.win, pairNoFrag.doc, pairNoFrag.location);
	assert.equal(pairNoFrag.block.hidden, true, "/p.js should hide button without fragment");
	pairNoFrag.location.hash = `#${VALID_PAIR_FRAG}`;
	pairNoFrag.fire("hashchange");
	assert.equal(pairNoFrag.block.hidden, false, "/p.js should reveal button on hashchange");
	assert.equal(pairNoFrag.linkAttrs.get("href"), `solstone://pair#${VALID_PAIR_FRAG}`);
	pairNoFrag.location.hash = "";
	assert.equal(pairNoFrag.activate("click"), true, "/p.js should preventDefault on empty hash");
	assert.equal(pairNoFrag.block.hidden, true);
	scenarioCount += 1;

	const journalEligible = [
		"windowsEdge",
		"windowsChrome",
		"windowsFirefox",
		"macosChrome",
		"macosFirefox",
		"linuxChrome",
		"linuxFirefox",
	];
	const journalExcluded = [
		"macosSafari",
		"ios",
		"ipadCrios",
		"linuxSafari",
		"android",
		"claudeDesktop",
		"chromeos",
		"unknownEmpty",
	];
	let journalSchemeHtml = "";
	let journalAndroidHtml = "";
	let journalClaudeHtml = "";
	let journalChromeOsHtml = "";
	let journalUnknownHtml = "";
	for (const uaKey of [...journalEligible, ...journalExcluded]) {
		const html = await checkRoute(
			`go:/j:${uaKey}`,
			"https://go.solstone.app/j",
			{ headers: { "User-Agent": UAS[uaKey] } },
			{ html: true },
		);
		if (journalEligible.includes(uaKey)) {
			assert.ok(html.includes('id="auto-open"'), `go:/j:${uaKey} should include #auto-open`);
		} else {
			assert.ok(!html.includes('id="auto-open"'), `go:/j:${uaKey} should omit #auto-open`);
		}
		assert.ok(html.includes('<section id="missing" hidden>'), `go:/j:${uaKey} #missing must start hidden`);
		assert.ok(html.includes('<noscript><section id="nojs">'), `go:/j:${uaKey} missing <noscript> state`);
		if (uaKey === "linuxChrome") journalSchemeHtml = html;
		if (uaKey === "android") journalAndroidHtml = html;
		if (uaKey === "claudeDesktop") journalClaudeHtml = html;
		if (uaKey === "chromeos") journalChromeOsHtml = html;
		if (uaKey === "unknownEmpty") journalUnknownHtml = html;
	}

	const journalJs = await (await checkRoute("go:/j.js", "https://go.solstone.app/j.js")).text();

	// /j.js runtime transitions: scheme + auto-open
	const mem = makeMemoryStorage();
	const jScheme = createFakeJournalDom(journalSchemeHtml, { hash: "", storage: mem });
	new Function("window", "document", "location", journalJs)(jScheme.win, jScheme.doc, jScheme.location);
	assert.equal(jScheme.missing.hidden, false);
	assert.equal(jScheme.ready.hidden, true);
	assert.equal(jScheme.autoLabel.hidden, false);
	assert.equal(jScheme.autoBox.checked, false);
	assertOnlyAllowlistedRuns(jScheme.doc.title, allowPhrases, "j.js:missing:title");

	jScheme.location.hash = "#A/B";
	jScheme.fire("hashchange");
	assert.equal(jScheme.invalid.hidden, false);
	assert.equal(jScheme.ready.hidden, true);
	assert.equal(jScheme.link.hidden, true);
	assert.equal(jScheme.linkAttrs.has("href"), false);
	assertOnlyAllowlistedRuns(jScheme.doc.title, allowPhrases, "j.js:invalid:title");

	jScheme.location.hash = `#${VALID_JOURNAL_TOKEN}`;
	jScheme.fire("hashchange");
	assert.equal(jScheme.ready.hidden, false);
	assert.equal(jScheme.link.hidden, false);
	assert.equal(jScheme.linkAttrs.get("href"), `solstone://open#${VALID_JOURNAL_TOKEN}`);
	assertOnlyAllowlistedRuns(jScheme.doc.title, allowPhrases, "j.js:ready:title");

	jScheme.toggleAuto(true);
	assert.equal(mem.map.get("solstone.journal.auto_open"), "1");
	assert.equal(jScheme.assigned.length, 0);
	jScheme.location.hash = `#${MAX_JOURNAL_TOKEN}`;
	jScheme.fire("hashchange");
	assert.deepEqual(jScheme.assigned, [`solstone://open#${MAX_JOURNAL_TOKEN}`]);
	jScheme.fire("pageshow");
	assert.equal(jScheme.assigned.length, 1);
	jScheme.toggleAuto(false);
	assert.equal(mem.map.has("solstone.journal.auto_open"), false);
	scenarioCount += 1;

	// /j.js runtime transitions: android intent
	const jAndroid = createFakeJournalDom(journalAndroidHtml, { hash: `#${MAX_JOURNAL_TOKEN}` });
	new Function("window", "document", "location", journalJs)(jAndroid.win, jAndroid.doc, jAndroid.location);
	assert.equal(jAndroid.ready.hidden, false);
	assert.equal(
		jAndroid.linkAttrs.get("href"),
		`intent://go.solstone.app/j#${MAX_JOURNAL_TOKEN}#Intent;scheme=https;package=app.solstone.observer.phone;end`,
	);
	scenarioCount += 1;

	// /j.js runtime transitions: Claude built-in browser copy success, reset, fallback, and failures
	const written = [];
	const jCopyOk = createFakeJournalDom(journalClaudeHtml, {
		hash: `#${VALID_JOURNAL_TOKEN}`,
		clipboard: {
			writeText: async (txt) => {
				written.push(txt);
			},
		},
	});
	new Function("window", "document", "location", journalJs)(jCopyOk.win, jCopyOk.doc, jCopyOk.location);
	jCopyOk.clickCopy();
	await flushMicrotasks();
	assert.deepEqual(written, [`https://go.solstone.app/j#${VALID_JOURNAL_TOKEN}`]);
	assertOnlyAllowlistedRuns(jCopyOk.copy.textContent, allowPhrases, "j.js:copy-ok:button");
	assertOnlyAllowlistedRuns(jCopyOk.copied.textContent, allowPhrases, "j.js:copy-ok:status");
	jCopyOk.location.hash = "#_second_token";
	jCopyOk.fire("hashchange");
	assert.equal(jCopyOk.copied.textContent, "");

	const jCopyFallback = createFakeJournalDom(journalClaudeHtml, {
		hash: `#${VALID_JOURNAL_TOKEN}`,
		clipboard: {
			writeText: async () => {
				throw new Error("denied");
			},
		},
	});
	jCopyFallback.setExecCommand(() => true);
	new Function("window", "document", "location", journalJs)(
		jCopyFallback.win,
		jCopyFallback.doc,
		jCopyFallback.location,
	);
	jCopyFallback.clickCopy();
	await flushMicrotasks();
	assert.equal(jCopyFallback.createdAreas.length, 1);
	assert.equal(jCopyFallback.removedAreas.length, 1);
	assertOnlyAllowlistedRuns(jCopyFallback.copy.textContent, allowPhrases, "j.js:copy-fallback:button");
	assertOnlyAllowlistedRuns(jCopyFallback.copied.textContent, allowPhrases, "j.js:copy-fallback:status");
	scenarioCount += 1;

	// /j.js runtime transitions: ChromeOS & empty/unknown UA (target="")
	for (const [label, html] of [
		["chromeos", journalChromeOsHtml],
		["unknownEmpty", journalUnknownHtml],
	]) {
		const dom = createFakeJournalDom(html, { hash: `#${VALID_JOURNAL_TOKEN}` });
		new Function("window", "document", "location", journalJs)(dom.win, dom.doc, dom.location);
		assert.equal(dom.target, "", `go:/j:${label} must have empty data-target`);
		assert.equal(dom.ready.hidden, false);
		assert.equal(dom.link, null);
		assert.ok(!html.includes('class="recovery"'), `go:/j:${label} must omit recovery block`);
		assert.ok(html.includes('<section class="install">'), `go:/j:${label} must render open install section`);
		assert.ok(
			!html.includes(pseudoByKey.get(messageResourceKey("link.journal.installbody"))),
			`go:/j:${label} must omit link.journal.installbody`,
		);
		scenarioCount += 1;
	}

	// /j-assets/*
	for (const assetPath of [
		"/j-assets/Comfortaa-Variable.woff2",
		"/j-assets/badge-app-store.svg",
		"/j-assets/badge-google-play.png",
	]) {
		await checkRoute(`go:${assetPath}`, `https://go.solstone.app${assetPath}`);
	}

	// /garmin
	for (const uaKey of ["ios", "android", "linuxChrome"]) {
		const html = await checkRoute(
			`go:/garmin:${uaKey}`,
			"https://go.solstone.app/garmin",
			{ headers: { "User-Agent": UAS[uaKey] } },
			{ html: true, expectedLiterals: ["go.solstone.app"] },
		);
		if (uaKey === "android") {
			assert.ok(html.indexOf("cta-android") < html.indexOf("cta-ios"), "garmin:android CTA order");
		} else {
			assert.ok(html.indexOf("cta-ios") < html.indexOf("cta-android"), `garmin:${uaKey} CTA order`);
		}
	}

	// 3. link.solpbc.org routes
	const linkIndex = await checkRoute("link:/", "https://link.solpbc.org/", undefined, {
		html: true,
		expectedLiterals: [
			'<a href="https://github.com/solpbc/link-host">github.com/solpbc/link-host</a>',
			'<a href="https://solpbc.org">sol pbc</a>',
		],
	});
	assert.ok(linkIndex.includes("<h1>link.solpbc.org</h1>"), "link:/ missing host h1");

	await checkRoute("link:/x/sync", "https://link.solpbc.org/x/sync", undefined, { html: true });

	// 4. Discovery & robots sanity
	await checkRoute(
		"go:aasa",
		"https://go.solstone.app/.well-known/apple-app-site-association",
	);
	await checkRoute("go:assetlinks", "https://go.solstone.app/.well-known/assetlinks.json");
	await checkRoute("go:robots", "https://go.solstone.app/robots.txt");
	await checkRoute(
		"link:aasa",
		"https://link.solpbc.org/.well-known/apple-app-site-association",
	);
	await checkRoute("link:robots", "https://link.solpbc.org/robots.txt");

	// 5. Cross-host, unknown-host, unknown-path 404 & 405
	const notFoundUrls = [
		"https://link.solpbc.org/p",
		"https://link.solpbc.org/p.js",
		"https://link.solpbc.org/j",
		"https://link.solpbc.org/j.js",
		"https://link.solpbc.org/garmin",
		"https://link.solpbc.org/.well-known/assetlinks.json",
		"https://go.solstone.app/x/sync",
		"https://unknown.invalid/p",
		"https://unknown.invalid/j",
		"https://unknown.invalid/garmin",
		"https://unknown.invalid/x/sync",
		"https://unknown.invalid/.well-known/apple-app-site-association",
		"https://go.solstone.app/nope",
		"https://link.solpbc.org/nope",
	];
	for (const url of notFoundUrls) {
		const res = await checkRoute(`404:${url}`, url, undefined, { status: 404 });
		const body = await res.text();
		assertOnlyAllowlistedRuns(body, allowPhrases, `404:${url}`);
		assert.ok(body.includes("⟦"), `404:${url} body was not pseudo-localized: ${JSON.stringify(body)}`);
	}

	const methodNotAllowedUrls = [
		"https://go.solstone.app/p",
		"https://go.solstone.app/j",
		"https://go.solstone.app/garmin",
		"https://link.solpbc.org/x/sync",
	];
	for (const url of methodNotAllowedUrls) {
		const res = await checkRoute(
			`405:${url}`,
			url,
			{ method: "POST" },
			{ status: 405 },
		);
		assert.equal(res.headers.get("Allow"), "GET, HEAD", `405:${url} Allow header`);
		const body = await res.text();
		assertOnlyAllowlistedRuns(body, allowPhrases, `405:${url}`);
		assert.ok(body.includes("⟦"), `405:${url} body was not pseudo-localized: ${JSON.stringify(body)}`);
	}

	// Copy failure branches (execCommand false + throw + success->fail reset + pageshow reset)
	let shouldFail = false;
	const jFailFalse = createFakeJournalDom(journalClaudeHtml, {
		hash: `#${VALID_JOURNAL_TOKEN}`,
		clipboard: {
			writeText: async () => {
				if (shouldFail) throw new Error("denied");
			},
		},
	});
	const preClickLabel = jFailFalse.copy.textContent;
	jFailFalse.setExecCommand(() => false);
	new Function("window", "document", "location", journalJs)(
		jFailFalse.win,
		jFailFalse.doc,
		jFailFalse.location,
	);
	jFailFalse.clickCopy();
	await flushMicrotasks();
	assert.equal(
		jFailFalse.copy.textContent,
		jFailFalse.copy.getAttribute("data-copied"),
		"copy-ok must switch button to data-copied",
	);
	shouldFail = true;
	jFailFalse.clickCopy();
	await flushMicrotasks();
	assert.equal(jFailFalse.removedAreas.length, 1, "copy-fail-false must remove textarea");
	assert.equal(jFailFalse.copy.textContent, preClickLabel, "copy-fail-false must restore pre-click button label");
	assert.equal(
		jFailFalse.copied.textContent,
		jFailFalse.copied.getAttribute("data-failed"),
		"copy-fail-false must show data-failed",
	);
	assertOnlyAllowlistedRuns(jFailFalse.copy.textContent, allowPhrases, "j.js:copy-fail-false:button");
	assertOnlyAllowlistedRuns(jFailFalse.copied.textContent, allowPhrases, "j.js:copy-fail-false:status");
	jFailFalse.fire("pageshow");
	assert.equal(jFailFalse.copy.textContent, preClickLabel, "pageshow must reset copy button");
	assert.equal(jFailFalse.copied.textContent, "", "pageshow must clear copy status");

	const jFailThrow = createFakeJournalDom(journalClaudeHtml, {
		hash: `#${VALID_JOURNAL_TOKEN}`,
		clipboard: {
			writeText: async () => {
				throw new Error("denied");
			},
		},
	});
	const preClickThrowLabel = jFailThrow.copy.textContent;
	jFailThrow.setExecCommand(() => {
		throw new Error("blocked");
	});
	new Function("window", "document", "location", journalJs)(
		jFailThrow.win,
		jFailThrow.doc,
		jFailThrow.location,
	);
	jFailThrow.clickCopy();
	await flushMicrotasks();
	assert.equal(jFailThrow.removedAreas.length, 1, "copy-fail-throw must remove textarea");
	assert.equal(jFailThrow.copy.textContent, preClickThrowLabel, "copy-fail-throw must keep pre-click button label");
	assert.equal(
		jFailThrow.copied.textContent,
		jFailThrow.copied.getAttribute("data-failed"),
		"copy-fail-throw must show data-failed",
	);
	assertOnlyAllowlistedRuns(jFailThrow.copy.textContent, allowPhrases, "j.js:copy-fail-throw:button");
	assertOnlyAllowlistedRuns(jFailThrow.copied.textContent, allowPhrases, "j.js:copy-fail-throw:status");
	scenarioCount += 2;

	const EXPECTED_SCENARIOS = 63;
	assert.equal(
		scenarioCount,
		EXPECTED_SCENARIOS,
		`Scenario count mismatch: expected ${EXPECTED_SCENARIOS}, got ${scenarioCount}`,
	);
	console.log(
		`pseudo-locale: PASS (${scenarioCount} scenarios, ${sourceEntries.size} catalog messages, ${protectedLiterals.size} protected literals, 0 verbatim keys)`,
	);
}

async function serveHost(worker, host, port) {
	const server = http.createServer(async (req, res) => {
		const reqUrl = new URL(req.url ?? "/", `https://${host}`);
		const headers = new Headers();
		for (const [key, value] of Object.entries(req.headers)) {
			if (value === undefined || key.toLowerCase() === "host") continue;
			headers.set(key, Array.isArray(value) ? value.join(", ") : value);
		}
		const workerRes = await worker.fetch(
			new Request(reqUrl.toString(), {
				method: req.method ?? "GET",
				headers,
			}),
		);
		res.statusCode = workerRes.status;
		for (const [key, value] of workerRes.headers.entries()) {
			res.setHeader(key, value);
		}
		if (req.method === "HEAD") {
			res.end();
			return;
		}
		const buf = Buffer.from(await workerRes.arrayBuffer());
		res.end(buf);
	});
	await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
	console.log(`pseudo-locale serving https://${host} on http://127.0.0.1:${port}`);
}

async function main() {
	const args = process.argv.slice(2);
	let strict = false;
	let servePort = null;
	let host = "go.solstone.app";
	let usePseudo = true;

	for (let i = 0; i < args.length; i += 1) {
		const arg = args[i];
		if (arg === "--strict") {
			strict = true;
		} else if (arg === "--serve" && i + 1 < args.length) {
			servePort = Number(args[++i]);
			assert.ok(Number.isInteger(servePort) && servePort > 0 && servePort < 65536, "Invalid --serve port");
		} else if (arg === "--host" && i + 1 < args.length) {
			host = args[++i];
		} else if (arg === "--english") {
			usePseudo = false;
		} else {
			throw new Error(`Unknown argument: ${arg}`);
		}
	}

	const sourceEntries = loadSourceCatalog();
	const metaInfo = loadMetaInfo();
	const pseudoFtl = buildPseudoFtl(sourceEntries);
	registerPseudoWorkerHooks(pseudoFtl, usePseudo);

	const { default: worker } = await import(pathToFileURL(path.join(SRC_DIR, "index.ts")).href);

	if (servePort !== null) {
		await serveHost(worker, host, servePort);
		return;
	}
	if (!strict) {
		console.log("Pass --strict to run checks or --serve <port> --host <hostname> to serve locally.");
		process.exitCode = 1;
		return;
	}
	await runStrictChecks(worker, sourceEntries, metaInfo);
}

main().catch((err) => {
	console.error(err);
	process.exitCode = 1;
});
