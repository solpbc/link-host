// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 sol pbc

import { describe, expect, it } from "vitest";
import { resolveLocale } from "./i18n";

const ALL_TEN = ["en-US", "es-419", "de", "it", "te", "th", "hi", "my", "zh-Hans", "fr"];

describe("resolveLocale", () => {
	it("maps Simplified Chinese variants to zh-Hans without capturing Traditional Chinese", () => {
		for (const tag of [
			"zh",
			"zh-CN",
			"zh-SG",
			"zh-MY",
			"zh-Hans",
			"zh-Hans-CN",
			"zh-Hans-SG",
			"zh-Hans-US",
			"zh-Hans-HK",
			"zh-Hans-TW",
			"zh_CN",
		]) {
			expect(resolveLocale(tag, ALL_TEN), tag).toBe("zh-Hans");
			expect(resolveLocale(tag, ["en-US"]), tag).toBe("en-US");
		}
		for (const tag of [
			"zh-TW",
			"zh-HK",
			"zh-MO",
			"zh-Hant",
			"zh-Hant-TW",
			"zh-Hant-HK",
			"zh-Hant-CN",
			"zh-TW-u-nu-hans",
			"zh-Latn",
		]) {
			expect(resolveLocale(tag, ALL_TEN), tag).toBe("en-US");
		}
		expect(resolveLocale("zh-TW, fr;q=0.8", ALL_TEN)).toBe("fr");
		expect(resolveLocale("zh-TW", [...ALL_TEN, "zh-Hant"])).toBe("zh-Hant");
	});

	it("preserves regional matching for the other prepared locales", () => {
		for (const [header, expected] of [
			["es-MX", "es-419"],
			["es-ES", "es-419"],
			["es", "es-419"],
			["de-AT", "de"],
			["it-CH", "it"],
			["fr-CA", "fr"],
			["hi-IN", "hi"],
			["te-IN", "te"],
			["th-TH", "th"],
			["my-MM", "my"],
		]) {
			expect(resolveLocale(header, ALL_TEN), header).toBe(expected);
		}
	});
});
