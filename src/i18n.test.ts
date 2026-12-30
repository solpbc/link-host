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
		expect(resolveLocale("zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7", ALL_TEN)).toBe("en-US");
		expect(resolveLocale("zh-HK,zh-TW;q=0.9,zh;q=0.8,en;q=0.7", ALL_TEN)).toBe("en-US");
		expect(resolveLocale("zh-MO,zh;q=0.9", ALL_TEN)).toBe("en-US");
		expect(resolveLocale("zh-Hant,zh;q=0.9,de;q=0.8", ALL_TEN)).toBe("de");
		expect(resolveLocale("zh-Hant-CN,zh;q=0.9,fr;q=0.8", ALL_TEN)).toBe("fr");
		expect(resolveLocale("zh-Latn,zh;q=0.9,it;q=0.8", ALL_TEN)).toBe("it");
		expect(resolveLocale("zh-TW,zh-u-ca-gregory;q=0.9", ALL_TEN)).toBe("en-US");
		expect(resolveLocale("zh-u-ca-gregory", ALL_TEN)).toBe("zh-Hans");
		expect(resolveLocale("zh-TW,zh-CN;q=0.8", ALL_TEN)).toBe("zh-Hans");
		expect(resolveLocale("zh-CN,zh;q=0.9,en;q=0.8", ALL_TEN)).toBe("zh-Hans");
		expect(resolveLocale("zh-TW;q=0.5,zh;q=0.9", ALL_TEN)).toBe("zh-Hans");
		expect(resolveLocale("zh-TW,zh;q=0.9", [...ALL_TEN, "zh-Hant"])).toBe("zh-Hant");
	});

	it("preserves regional matching for the other prepared locales", () => {
		for (const [header, expected] of [
			["es-MX", "es-419"],
			["es-ES", "es-419"],
			["es", "es-419"],
			["es-Latn-MX-u-nu-latn", "es-419"],
			["es-GQ", "en-US"],
			["es-Cyrl-MX", "en-US"],
			["hi-Latn", "en-US"],
			["en-GB, fr;q=0.8", "en-US"],
			["de-AT", "de"],
			["it-CH", "it"],
			["fr-CA", "fr"],
			["hi-IN", "hi"],
			["te-IN", "te"],
			["th-TH", "th"],
			["my-MM", "my"],
			["de;q=0, fr;q=0.5", "fr"],
			["de;q=1.5, fr;q=0.5", "fr"],
			["de;q=abc, fr;q=0.5", "fr"],
			["*, fr;q=0.5", "fr"],
		]) {
			expect(resolveLocale(header, ALL_TEN), header).toBe(expected);
		}
		for (const header of ["pt", "pt-BR", "pt-PT", "pt-AO", "pt-PT,en;q=0.8"]) {
			expect(resolveLocale(header, ["en-US", "pt-BR"]), header).toBe("pt-BR");
			expect(resolveLocale(header), header).toBe("pt-BR");
		}
		for (const header of ["id", "id-ID", "in", "in-ID", "ms-MY,id;q=0.8"]) {
			expect(resolveLocale(header), header).toBe("id");
		}
		expect(resolveLocale("ms-MY")).toBe("en-US");
		for (const header of ["ja", "ja-JP", "ja-Jpan-JP", "tr-TR,ja;q=0.8"]) {
			expect(resolveLocale(header), header).toBe("ja");
		}
		expect(resolveLocale("ja-Latn")).toBe("en-US");
		for (const header of ["ko", "ko-KR", "ko-Kore-KR", "tr-TR,ko;q=0.8"]) {
			expect(resolveLocale(header), header).toBe("ko");
		}
		expect(resolveLocale("ko-Latn")).toBe("en-US");
		for (const header of ["mr", "mr-IN", "mr-Deva-IN", "tr-TR,mr;q=0.8"]) {
			expect(resolveLocale(header), header).toBe("mr");
		}
		expect(resolveLocale("mr-Latn")).toBe("en-US");
		for (const header of ["vi", "vi-VN", "vi-Latn-VN", "tr-TR,vi;q=0.8"]) {
			expect(resolveLocale(header), header).toBe("vi");
		}
		expect(resolveLocale("tr-TR")).toBe("en-US");
		expect(resolveLocale("pt-Cyrl", ["en-US", "pt-BR"])).toBe("en-US");
	});

	it("matches the shared generated negotiator on strict RFC 9110 and CLDR edge cases", () => {
		for (const [header, expected] of [
			["de;q=1.,fr;q=0.9", "de"],
			["de;q=0.,th;q=0.5", "th"],
			["en-Cyrl-US,de;q=0.8", "de"],
			["de;,fr;q=0.5", "fr"],
			["de;ext=1,fr;q=0.5", "fr"],
			["de;q=0.9;q=0.5,my;q=0.4", "my"],
			["es-Latn", "es-419"],
			["es-Latn-ES", "es-419"],
			["es-JP", "es-419"],
			["es-1996", "en-US"],
			["es-ES-1996", "en-US"],
			["zh-TW,zh-Hans;q=0.8", "zh-Hans"],
		] as const) {
			expect(resolveLocale(header, ALL_TEN), header).toBe(expected);
		}
		expect(resolveLocale("zh-TW,zh;q=0.9,de;q=0.8", ["en-US", "zh", "de"])).toBe("de");
		expect(resolveLocale("zh-CN", ["en-US", "zh", "zh-Hans"])).toBe("zh");
		expect(resolveLocale("en-GB", ["en", "en-US"])).toBe("en");
		expect(resolveLocale("zh-CN", ["zh-Hans"])).toBe("zh-Hans");
	});
});
