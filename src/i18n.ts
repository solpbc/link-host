// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 sol pbc

import { render } from "../i18n/generated/esm/link-host/api.mjs";
import { CATALOGS } from "../i18n/generated/esm/link-host/catalogs.mjs";

export const SOURCE_LOCALE = "en-US";
export const PACKAGED_LOCALES: readonly string[] = Object.keys(CATALOGS);

const ES_419_REGIONS = new Set([
	"AR",
	"BO",
	"BR",
	"BZ",
	"CL",
	"CO",
	"CR",
	"CU",
	"DO",
	"EC",
	"GT",
	"HN",
	"MX",
	"NI",
	"PA",
	"PE",
	"PR",
	"PY",
	"SV",
	"US",
	"UY",
	"VE",
]);
const SIBLING_LOCALES: Readonly<Record<string, string>> = {
	es: "es-419",
	"es-es": "es-419",
};
const Q_VALUE_RE = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/;

function parseLocale(rawTag: string): Intl.Locale | null {
	const normalized = rawTag.trim().replaceAll("_", "-");
	if (!normalized || normalized === "*") return null;
	try {
		return new Intl.Locale(normalized);
	} catch {
		return null;
	}
}

function matchPackagedLocale(
	loc: Intl.Locale,
	packaged: readonly string[],
	blockBareZh: boolean,
): { matched: string | undefined; blockBareZh: boolean } {
	const find = (candidate: string) =>
		packaged.find((item) => item.toLowerCase() === candidate.toLowerCase());
	const exact = find(loc.baseName);
	if (exact) return { matched: exact, blockBareZh };
	const lang = loc.language;
	if (lang === "zh" && !loc.script && !loc.region && blockBareZh) {
		return { matched: undefined, blockBareZh: true };
	}
	const max = loc.maximize();
	if (lang === "zh") {
		if (max.script === "Hans") {
			return { matched: find("zh-Hans") ?? find("zh"), blockBareZh };
		}
		if (max.script === "Hant") {
			const hant = find("zh-Hant");
			return hant ? { matched: hant, blockBareZh } : { matched: undefined, blockBareZh: true };
		}
		return { matched: undefined, blockBareZh: true };
	}
	if (loc.script && loc.region) {
		const matched = find(`${lang}-${loc.script}-${loc.region}`);
		if (matched) return { matched, blockBareZh };
	}
	if (loc.region) {
		const matched = find(`${lang}-${loc.region}`);
		if (matched) return { matched, blockBareZh };
	}
	if (lang === "es" && max.script === "Latn" && loc.region && ES_419_REGIONS.has(loc.region)) {
		const matched = find("es-419");
		if (matched) return { matched, blockBareZh };
	}
	if (loc.script) {
		const matched = find(`${lang}-${loc.script}`);
		if (matched) return { matched, blockBareZh };
	}
	if (lang === "en" && max.script === "Latn") {
		const matched = find(SOURCE_LOCALE) ?? find("en");
		if (matched) return { matched, blockBareZh };
	}
	const bare = packaged.find((item) => {
		const parsed = parseLocale(item);
		return (
			parsed !== null &&
			parsed.language === lang &&
			!parsed.region &&
			parsed.maximize().script === max.script
		);
	});
	if (bare) return { matched: bare, blockBareZh };
	if (!loc.script || loc.script === "Latn") {
		const sibling = SIBLING_LOCALES[loc.baseName.toLowerCase()];
		if (sibling) {
			const matched = find(sibling);
			if (matched) return { matched, blockBareZh };
		}
	}
	return { matched: undefined, blockBareZh };
}

export function resolveLocale(
	acceptLanguage: string | null | undefined,
	packaged: readonly string[] = PACKAGED_LOCALES,
): string {
	if (!acceptLanguage || packaged.length <= 1) return SOURCE_LOCALE;
	const entries = acceptLanguage
		.split(",")
		.map((part, index) => {
			const [rawTag, ...params] = part.trim().split(";");
			let q = 1;
			let valid = true;
			for (const param of params) {
				const trimmed = param.trim().toLowerCase();
				if (trimmed.startsWith("q=")) {
					const rawQ = trimmed.slice(2);
					if (!Q_VALUE_RE.test(rawQ)) {
						valid = false;
						break;
					}
					q = Number(rawQ);
				}
			}
			return { tag: rawTag.trim(), q, valid, index };
		})
		.filter((entry) => entry.valid && entry.tag.length > 0 && entry.tag !== "*" && entry.q > 0)
		.sort((a, b) => b.q - a.q || a.index - b.index);

	let blockBareZh = false;
	for (const { tag } of entries) {
		const loc = parseLocale(tag);
		if (!loc) continue;
		const result = matchPackagedLocale(loc, packaged, blockBareZh);
		blockBareZh = result.blockBareZh;
		if (result.matched) return result.matched;
	}
	return SOURCE_LOCALE;
}

export function htmlLang(locale: string): string {
	return locale === SOURCE_LOCALE ? "en" : locale;
}

export const MESSAGE_IDS = [
	"link.journal.title",
	"link.journal.body",
	"link.journal.open",
	"link.journal.autoopen",
	"link.journal.fallbacktitle",
	"link.journal.fallbackbody",
	"link.journal.panebody",
	"link.journal.copylink",
	"link.journal.copied",
	"link.journal.pastehint",
	"link.journal.installtitle",
	"link.journal.installbody",
	"link.journal.installdesktop",
	"link.journal.missing",
	"link.journal.invalid",
	"link.journal.copyagain",
	"link.journal.footer",
	"link.journal.applebadge",
	"link.journal.googlebadge",
	"link.journal.attribution",

	"link.garmin.title",
	"link.garmin.heading",
	"link.garmin.body",
	"link.garmin.cta",
	"link.garmin.cta.iphone",

	"link.extro.openextrolinksolpbcorg",
	"link.extro.openextroonyourphone",
	"link.extro.solpbcopensourcethispagecollectsnothing",
	"link.extro.thislinkwakesupextromobiletosync",
	"link.host.operatedbysolpbc",
	"link.host.thisissolpbcsuniversalapphandoff",
	"link.http.methodnotallowed",
	"link.http.notfound",
	"link.pair.donthavethesolstoneapponthis",
	"link.pair.finishpairinggosolstoneapp",
	"link.pair.finishpairingyourphonewithyourjournal",
	"link.pair.getsolstoneforandroid",
	"link.pair.getsolstoneforiphone",
	"link.pair.onlinuxyoucanalsosaveitas",
	"link.pair.openinthesolstoneapp",
	"link.pair.orpasteitinyourself",
	"link.pair.pairadevicegosolstoneapp",
	"link.pair.pairingaphoneinstead",
	"link.pair.pairthiscomputerwithyourjournal",
	"link.pair.solpbcopensourcethispagecollectsnothing",
	"link.pair.solstoneappinstall",
	"link.pair.thislinkworksonceandonlyfora",
	"link.pair.thispagesaddressisyourpairinglink",
	"link.pair.youopenedapairinglinkbutsolstonemobile",
] as const;

export type MessageId = (typeof MESSAGE_IDS)[number];

/**
 * Render a catalog message in the English source locale (`en-US`).
 *
 * The ESM target lowers `protected_slots` to Fluent string-literal placeables
 * (`{ "value" }`), which `@fluent/bundle` wraps in U+2068/U+2069 bidi isolation
 * marks. Every message in `link-host` is parameterless (`arguments: []`), so
 * stripping those marks preserves the exact literal slot bytes in `<title>` and
 * body text.
 */
export function t(id: MessageId, locale: string = SOURCE_LOCALE): string {
	return render(locale, id).replace(/[\u2068\u2069]/g, "");
}
