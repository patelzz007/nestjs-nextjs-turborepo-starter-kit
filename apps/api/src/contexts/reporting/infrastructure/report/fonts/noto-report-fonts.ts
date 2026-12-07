// ============================================
// noto-report-fonts.ts — the font families this product's PDF reports are drawn with, one per script
// ============================================
// The engine (script segmentation, the validating registry, the PDF renderer) is @kit/reports; WHICH fonts — and so
// which languages a report can show — is this product's decision. Adding a language = one entry here (its code-point
// ranges, its two font files, its licence).
//
// The fonts are Noto (SIL Open Font License 1.1), kept under `apps/api/assets/fonts/<family>/` with their `OFL.txt`;
// the files are the static instances published in the `@expo-google-fonts/*` packages (Google Fonts builds),
// versions and SHA-256 below.
//
// Every file is referenced by a STATIC `new URL("<relative path>", import.meta.url)` (one literal per file): the rspack
// build emits each one as an asset next to `dist/main.js` and rewrites the URL to point at it, and unbundled (vitest,
// tsx) the URL resolves next to this source file. Either way the location does not depend on the working directory.
//
// Design: configuration as data (Open/Closed: a new script is a new entry, never new code).

import { FALLBACK_FONT_KEY, type ReportFontFamily } from "@kit/reports/pdf";

/** English, Malay, Tamil, Hindi and Simplified Chinese: the report languages of the pilot. */
export const REPORT_FONT_FAMILIES: readonly ReportFontFamily[] = [
	{
		key: FALLBACK_FONT_KEY,
		familyName: "Noto Sans",
		ranges: [],
		files: {
			regular: {
				url: new URL("../../../../../../assets/fonts/noto-sans/NotoSans-Regular.ttf", import.meta.url),
				sha256: "fe8c022f48d8dd29f17b744d16f9346f4357e16f7d4f7be58b000ae7c291b614",
			},
			bold: {
				url: new URL("../../../../../../assets/fonts/noto-sans/NotoSans-Bold.ttf", import.meta.url),
				sha256: "13a813c49624ae3ba3c5c6e72c5ebffc4b9e1e6ea32f421c04069b037c6ad431",
			},
		},
		licenceUrl: new URL("../../../../../../assets/fonts/noto-sans/OFL.txt", import.meta.url),
		source: "@expo-google-fonts/noto-sans@0.4.2",
		sampleText: "Bahasa Melayu — Jualan RM 1,234.50 … “ok”",
	},
	{
		key: "tamil",
		familyName: "Noto Sans Tamil",
		ranges: [{ first: 0x0b80, last: 0x0bff }],
		files: {
			regular: {
				url: new URL("../../../../../../assets/fonts/noto-sans-tamil/NotoSansTamil-Regular.ttf", import.meta.url),
				sha256: "f26d8b66bf6f38dd9af6326a52188fa1a8a0b9b2905c4bd7e07c865f65a85d79",
			},
			bold: {
				url: new URL("../../../../../../assets/fonts/noto-sans-tamil/NotoSansTamil-Bold.ttf", import.meta.url),
				sha256: "c4abfe6f1291568247afb568fe6a666584f9bf7c91f7e163fd628abb368af316",
			},
		},
		licenceUrl: new URL("../../../../../../assets/fonts/noto-sans-tamil/OFL.txt", import.meta.url),
		source: "@expo-google-fonts/noto-sans-tamil@0.4.3",
		sampleText: "தமிழ்",
	},
	{
		key: "devanagari",
		familyName: "Noto Sans Devanagari",
		ranges: [
			{ first: 0x0900, last: 0x097f },
			{ first: 0xa8e0, last: 0xa8ff },
		],
		files: {
			regular: {
				url: new URL("../../../../../../assets/fonts/noto-sans-devanagari/NotoSansDevanagari-Regular.ttf", import.meta.url),
				sha256: "084a94d89eb54aafb93a056e15425c34fd859f6342875165d304837b3bcfc2d2",
			},
			bold: {
				url: new URL("../../../../../../assets/fonts/noto-sans-devanagari/NotoSansDevanagari-Bold.ttf", import.meta.url),
				sha256: "67f1ec9e2ac30b261090e32953b2df0adf6c942ab26ac47efb490fa7315bddab",
			},
		},
		licenceUrl: new URL("../../../../../../assets/fonts/noto-sans-devanagari/OFL.txt", import.meta.url),
		source: "@expo-google-fonts/noto-sans-devanagari@0.4.1",
		sampleText: "हिन्दी",
	},
	{
		key: "han",
		familyName: "Noto Sans SC",
		ranges: [
			{ first: 0x2e80, last: 0x2fdf },
			{ first: 0x3000, last: 0x303f },
			{ first: 0x3400, last: 0x4dbf },
			{ first: 0x4e00, last: 0x9fff },
			{ first: 0xf900, last: 0xfaff },
			{ first: 0xff00, last: 0xffef },
			{ first: 0x20000, last: 0x2a6df },
		],
		files: {
			regular: {
				url: new URL("../../../../../../assets/fonts/noto-sans-sc/NotoSansSC-Regular.ttf", import.meta.url),
				sha256: "d45f67f0a7c0ca3f256950777ce6a61cc7ce5f9696d02900cbbaac25f8aa7d16",
			},
			bold: {
				url: new URL("../../../../../../assets/fonts/noto-sans-sc/NotoSansSC-Bold.ttf", import.meta.url),
				sha256: "9a38ae0ab28cd5a256f9ea8e00dedc688aac17f7915fcb000572990afa956b96",
			},
		},
		licenceUrl: new URL("../../../../../../assets/fonts/noto-sans-sc/OFL.txt", import.meta.url),
		source: "@expo-google-fonts/noto-sans-sc@0.4.3",
		sampleText: "中文报告",
	},
];
