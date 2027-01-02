# Mingpan — Deterministic Chinese Metaphysics Calculator for AI Agents

**简体中文（主文档）** | English (this page) | [日本語](README.ja.md)

An open-source [MCP](https://modelcontextprotocol.io) calculation engine for traditional Chinese metaphysics — **BaZi, Zi Wei Dou Shu, LiuYao, MeiHua YiShu, Da Liu Ren, and Qi Men Dun Jia** — with calendar-grade rigor, so your AI agent can focus on interpretation. BaziWei also operates the official hosted service.

> **Just want to see your own chart, without setting up MCP?** Enter your birth details on [BaziWei](https://bzwai.com/en) for your BaZi and Zi Wei charts, plus one free AI reading per device. No sign-up.

```text
https://mingpan.bzwai.com/mcp
```

Add this endpoint to any AI client that supports Remote MCP / Streamable HTTP. No Node.js installation or server deployment is required. Visit the [Mingpan open-source project site](https://mingpan.bzwai.com) for the capability overview and connection guide. The service is operated by [BaziWei](https://bzwai.com); the source and calculation conventions remain open here for inspection and collaboration.

For local development or data that must remain on-device, the stdio package remains available:

```json
{ "mcpServers": { "mingpan": { "command": "npx", "args": ["-y", "mingpan"] } } }
```

## The problem it solves

LLMs are unreliable at the computational half of Chinese divination: deriving ganzhi pillars from solar terms, converting between lunar and solar calendars, adjusting for timezones and true solar time. They hallucinate these values. Mingpan is the deterministic other half:

- **Deterministic-only output policy.** Every value a tool returns — four pillars, hidden stems, ten gods, na yin, life palace, palaces & stars, mutagens, hexagram lines — is a verifiable fact from classical lookup tables. Fortune scores, auspiciousness labels, and interpretive judgments are deliberately excluded: those belong to your AI.
- **Traditional Chinese results.** Qimen accepts both Simplified and Traditional option values.
- **Same dependencies as the hosted service.** Each npm release bundles the runtime dependencies locked for the hosted Worker of the same version.
- **Correctness discipline.** Tests cover minute-level LiChun (Start of Spring) boundaries, golden cases from historical records and classical texts, all 384 MeiHua line changes and 64 nuclear hexagrams, MCP boundaries, and localized project-site contracts.
- **Timezone & true-solar-time aware.** IANA timezone input with historical DST handling; without a `timezone`, input is read as Beijing standard time (UTC+8). Pass a Gregorian date with `Asia/Shanghai` for clock times recorded during China's 1986–1991 summer time; lunar dates are never timezone-converted. From v0.1.9, such an input is flagged at the top of the output whenever no timezone conversion was applied (pillars unchanged). In BaZi, supplying `longitude` uses local apparent solar time for the day and hour pillars, including the 23:00 day boundary. The year and month pillars and the start of the first luck cycle are determined by the birth instant relative to the solar terms, independently of longitude. Zi Wei uses the normalized Beijing time. CI enforces cross-timezone reproducibility.
- **Hardened official service.** The stateless remote service does not store, cache, or log birth inputs or chart results, and enforces Host/Origin validation, request-size limits, and rate limiting.

## Tools (18)

| Domain | Tools | Notes |
|---|---|---|
| BaZi (Four Pillars) | `bazi_basic`, `bazi_dayun`, `bazi_liunian`, `bazi_liuyue`, `bazi_liuri` | Pillars w/ na yin, hidden stems & ten gods (all hidden stems), 12 growth stages, life palace & conception pillar, void; decade/year/month/day cycles |
| Zi Wei Dou Shu | `ziwei_basic`, `ziwei_daxian`, `ziwei_xiaoxian`, `ziwei_liunian`, `ziwei_liuyue`, `ziwei_liuri` | 12 palaces, stars & brightness, five-element bureau, soul/body masters, four transformations; time-cycle lists |
| LiuYao | `liuyao_basic` | Najia, six relatives, six spirits, ying/shi, void, hidden spirits, advance/retreat |
| MeiHua YiShu | `meihua_basic` | Time- or number-cast hexagrams, mutual/transformed, ti-yong relation |
| Da Liu Ren | `daliuren_basic` | Just supply a Gregorian time — seasonal general, pillars, four lessons, three transmissions, twelve generals |
| Qi Men Dun Jia | `qimen_basic`, `qimen_yongshen` | Rotating & flying styles, four pan types, chaibu/maoshan; yong-shen analysis with deterministic facts only |
| Calendar primitives | `jieqi_query`, `calendar_convert` | 24 solar terms to the second (AI's most-hallucinated value) · Solar↔lunar conversion with leap months |

BaZi annual, monthly and daily queries accept years from 1900 to 2100, starting no earlier than the normalized Gregorian birth year. For monthly and daily queries, use a four-digit year such as `ganzhiYear: 2027`. A stem-branch year repeats every 60 years. If `"丁未"` matches multiple years, the tool returns an error listing the possible years and nominal ages. For daily queries, `ganzhiMonth` is a solar-term month number (1 = 寅, 12 = 丑) or a matching stem-branch pair. For the first month of 2027, use `1` or `"壬寅"`.

`ziwei_basic` returns the natal chart by default. Add `targetYear: 2027` for the same annual table as `ziwei_liunian` for that year (1900–2100, no earlier than the lunar birth year on the chart). Set `includeDecades: false` to hide decade ages, the decade column and decade transformations, or `includeMutagen: false` to hide all transformations. With `detail: "simple"`, the natal summary can still be followed by the annual table.

Zi Wei counts the lunar birth year as age one and adds a year at each Lunar New Year. The chart uses the next day from 23:00 Beijing time. The birth date shown is still the Beijing civil date. For example, January 20, 1990 falls in lunar year 1989, so the nominal age in lunar year 1994 is six.

`calendar_convert` labels whole dates in UTC+8. The zodiac animal changes at Lunar New Year. The stem-branch year and month change at midnight on the date of Lichun and the respective monthly solar term (jie). For birth charts, `bazi_basic` uses the exact transition time and changes the day pillar at 23:00. Omit `hour` to see possible pillar combinations by time interval.

## Example output (`bazi_basic`)

The chart text is Chinese by design (terms are canonical). Structure: birth data → four pillars with na yin → void → life palace & conception pillar → stem ten gods → hidden-stem ten gods → 12 growth stages.

```text
=== 命主資料 ===
性別：男
公曆：1992-04-12 07:30:00
農曆：壬申年三月初十辰時

=== 八字命盤 ===
年柱：壬申（劍鋒金）  月柱：甲辰（覆燈火）  日柱：戊午（天上火）  時柱：丙辰（沙中土）
日柱旬空：子丑
命宮：己酉　胎元：乙未
天干十神：年干水=偏財　月干木=七殺　時干火=偏印
藏干十神（※本氣）：年申[庚食神※ 壬偏財 戊比肩]　月辰[戊比肩※ 乙正官 癸正財]　日午[丁正印※ 己劫財]　時辰[戊比肩※ 乙正官 癸正財]
十二長生（自坐）：年長生　月衰　日帝旺　時冠帶
```

## Scope

Year range 1900–2100 · Beijing time (UTC+8) as internal canonical representation · interpretation intentionally left to the AI.

### MeiHua line order and v0.1.8 fix

Lines are numbered 1–6 from bottom to top. The changed hexagram flips the moving line; the nuclear hexagram uses lines 2–4 below and 3–5 above, following [MeiHua YiShu, volume 1](https://zh.wikisource.org/wiki/梅花易數/卷一). Qian and Kun use the same extraction rule; the alternative of taking their changed hexagram's nuclear hexagram is not implemented.

**0.1.8** fixes the reversed trigram mapping reported in [issue #2](https://github.com/ChesterRa/mingpan/issues/2). Under this rule, 256 of 384 changed-hexagram combinations and 60 of 64 nuclear hexagrams were wrong in the old implementation. Both time and number casting are affected. Inputs, text structure, base hexagrams, moving-line numbers, and base ti-yong relations stay the same. After upgrading, recalculate and review interpretations based on old changed/nuclear hexagrams.

## Documentation

- [README（简体中文 · authoritative）](README.md) — full parameter reference, calendar conventions, version history
- [v0.1.18 release notes (Chinese)](docs/release-notes-0.1.18.md)
- [v0.1.17 release notes (Chinese)](docs/release-notes-0.1.17.md)
- [v0.1.16 release notes (Chinese)](docs/release-notes-0.1.16.md)
- [v0.1.15 release notes (Chinese)](docs/release-notes-0.1.15.md)
- [v0.1.14 release notes (Chinese)](docs/release-notes-0.1.14.md)
- [v0.1.13 release notes (Chinese)](docs/release-notes-0.1.13.md)
- [v0.1.12 release notes (Chinese)](docs/release-notes-0.1.12.md)
- [v0.1.11 release notes (Chinese)](docs/release-notes-0.1.11.md)
- [v0.1.10 release notes (Chinese)](docs/release-notes-0.1.10.md)
- [v0.1.9 release notes (Chinese)](docs/release-notes-0.1.9.md)
- [v0.1.8 release notes (Chinese)](docs/release-notes-0.1.8.md)

Apache-2.0 · This is a condensed edition; the Chinese README is the single source of truth. Last synced: **v0.1.18**
