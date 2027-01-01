<div align="center">

<img src="icons/icon128.png" alt="DevTube Icon" width="92" />

# DevTube

**Keep the original YouTube.com UI, take timed breaks (5 / 10 / 25 min), track your Watch Time Wellbeing ring (Educational / Music / Non-Educational), block non-tech distractions, import full playlists into a Study Plan with timestamped notes, filter by language, and discover endless CS/AI/engineering videos.**

[![CI](https://github.com/Srg719/DevTube/actions/workflows/ci.yml/badge.svg)](https://github.com/Srg719/DevTube/actions)
[![Version](https://img.shields.io/badge/version-v2.2.0-38bdf8?style=flat-square)](manifest.json)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-2563eb?style=flat-square)](manifest.json)
[![Study Catalog](https://img.shields.io/badge/catalog-100%20Essential%20Channels-22c55e?style=flat-square)](catalog.json)
[![Trusted Types Safe](https://img.shields.io/badge/CSP-Trusted%20Types%20Safe-0ea5e9?style=flat-square)](#security--privacy)
[![MIT License](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](LICENSE)

</div>

---

## Why DevTube?

YouTube's algorithm is designed for watch time, not degree progress. **DevTube** turns YouTube into a focused CS, AI/ML & engineering study environment without stripping away the real YouTube UI, without a backend, and without API quotas.

## Previews

<p align="center">
  <img src="assets/devtube-promo.gif" alt="DevTube v2.1.0 Product Demo" width="100%" />
  <br />
  <sub>30s silent preview loop · <a href="https://github.com/Srg719/DevTube/releases/download/v2.1.0/devtube-promo-1080p.mp4">Download full 1080p MP4 with audio</a></sub>
</p>

<p align="center">
  <img src="assets/demo-preview.png" alt="DevTube Original YouTube UI with Slim Ribbon and Endless Discovery" width="100%" />
</p>

<p align="center">
  <img src="assets/wellbeing-preview.png" alt="DevTube Watch Time Wellbeing Ring — Educational, Music and Non-Educational Breakdown" width="71%" />
  <img src="assets/wellbeing-popup-preview.png" alt="DevTube Popup Wellbeing Tab with Live Segmented Donut Ring" width="27%" />
</p>

<p align="center">
  <img src="assets/study-plan-preview.png" alt="DevTube Custom Study Plan Syllabus Page with Playlist Import and Pace Calculator" width="49%" />
  <img src="assets/focused-preview.png" alt="DevTube Warm Low-Glare Focused Theme" width="49%" />
</p>

<p align="center">
  <sub>Rendered demo previews using generic lecture data — zero personal account data.</sub>
</p>

---

## DevTube vs Other YouTube Focus Extensions

| Feature | **DevTube v2.2** | Unhook | BlockTube | PocketTube | DF Tube | Dehook |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Actively maintained (MV3) + automated CI tests | **Yes** | Yes | Often lags | Yes | Removed | Yes |
| **Original YouTube.com UI preserved by default** | **Yes** | Yes | Yes | Yes | Legacy | Yes |
| **Take a Break timer** (`5m / 10m / 25m`, auto-resumes Focus) | **Yes** | No | No | No | No | No |
| **Watch Time Wellbeing Ring** (`Edu` / `Music` / `Non-Edu` + `7 Days`) | **Yes** | No | No | No | No | No |
| **Endless-scroll Open-YouTube Discovery** (64+ unique CS sub-topics) | **Yes** | No | No | No | No | No |
| **1-click Playlist → Study Plan importer** (exact durations & URLs) | **Yes** | No | No | No | No | No |
| **Watch-page Companion** (`Mark done` + timestamped notes → `.md`) | **Yes** | No | No | No | No | No |
| **Language Filter** (`EN`, `EN+BN`, `EN+HI`, `BN`, `HI`, `All`) | **Yes** | No | No | No | No | No |
| **Auto lecture playback speed** (`1.25x`–`2.0x` on `/watch`) | **Yes** | No | No | No | No | No |
| **1-click Hide Channel** + **Watched Discovery Memory** | **Yes** | No | Partial | No | No | No |
| **100 Essential Channels** with pipelined **Subscribe All** | **Yes** | No | No | Manual folders | No | No |
| Gap-free grid reflow + non-tech chip hiding | **Yes** | No | Partial | No | No | No |
| Semantic AI filter (clickbait-proof, **isolated key**) | **Yes** | No | No | No | No | Paid |
| Optional zero-quota Custom RSS Feed (`YouTube` / `Desk` / `Syllabus`) | **Yes** | No | No | No | No | No |
| `Original` / `Focused` warm low-glare themes | **Yes** | No | No | No | No | No |
| Free & open-source (zero telemetry / zero paywall) | **100% Free** | Free | Free | Freemium | Dead | Freemium |

---

## Core Workflow

1. **Original YouTube Home + Zero-Leak Tech Filtering**
   - Keeps YouTube's real grid, thumbnails, avatars, and infinite scroll — flattens hidden rows so there are zero empty gaps, hides distracting topic chips (`Music`, `Gaming`, `Chess`, `Hymn`, `Soundtracks`, `Sitcoms`, `Dramedy`, etc.), and blocks non-tech clutter (politics, memes, news, gaming, JEE/NEET coaching, fake-AI pranks) across **all** languages you choose.
2. **Endless-Scroll Open-YouTube Discovery (`Fresh across YouTube`)**
   - Shuffles **64+ unique CS, AI/ML & engineering sub-topics** across 3 time waves (**This Month → This Year → All-Time Classics**), remembers videos you already clicked, offers 1-click **`×` Hide Channel**, and includes an **`Auto refresh: On / Off`** toggle.
3. **Custom Study Plan Page + Playlist Importer + Watch Companion**
   - Paste **any YouTube playlist URL** (MIT, CS50, Karpathy, etc.) to import exact lecture titles, durations, and links — or load 1-click **DSA & CP**, **AI / ML**, **CS Core**, or **CybS Lab** templates.
   - Tracks remaining workload at `1.0x`, finish time & savings at **`1.25x`–`2.0x`** (with optional auto-apply on `/watch`), exam-deadline daily pace, and an **Up Next** focus card with **`Start 25m sprint`**.
   - While watching any lecture in your Study Plan, a compact **Watch Companion** lets you click **`Mark done`** and save timestamped notes (`@ 14:22`, clickable to seek) — exportable as clean **Markdown (`.md`)** per course.

4. **Watch Time Wellbeing Ring (Digital Wellbeing Cycle)**
   - Automatically tracks active playback time on `/watch` (only while visible & playing) and classifies every video into **Educational**, **Music**, or **Non-Educational**.
   - Renders a crisp segmented SVG donut ring in **Study Plan**, the **Ribbon modal**, and the **Popup `Wellbeing` tab** — with **`Today` / `7 Days`** toggle, hover/focus slice inspection, **`Focus score`**, **1-click `Last watched` reclassification**, inline two-click `Reset today`, and 30-day local retention.
5. **Take a Break (5 / 10 / 25 min)**
   - Click **Break** on the YouTube Home ribbon (or inside the popup's **Focus** tab) to unlock all normal YouTube videos, music, mixes, and suggestions for **5**, **10**, or **25 minutes**.
   - Shows a live countdown banner on Home and a floating **Break** pill on `/watch`, keeps logging break playback inside **Watch Wellbeing**, and automatically restores full DevTube focus mode the second the timer ends (or click **End break** anytime).

---

## Quick Install (Load Unpacked)

1. Download **`devtube-v2.2.0.zip`** from the [latest Release](https://github.com/Srg719/DevTube/releases/latest) (and unzip), **or** clone:
   ```bash
   git clone https://github.com/Srg719/DevTube.git
   ```
2. Open Chrome and go to `chrome://extensions`.
3. Toggle **Developer mode** (top right) **On**.
4. Click **Load unpacked** and select the `devtube` folder.
5. Open `https://www.youtube.com/` and click **Study Plan**, **100 Study Channels**, or filter by language from the DevTube ribbon.

## Running Tests

Zero external dependencies — requires Node.js 20+:

```bash
node tests/run-tests.mjs
```

Runs syntax checks, `manifest.json`/`catalog.json` validation, static security & Trusted Types lint, playlist/RSS/discovery parser tests, language & channel-mute filter tests, Study Plan pace/Markdown tests, and a strict Trusted Types Watch Companion DOM mock.

---

## Security & Privacy

- **Service-worker key isolation:** The optional Gemini API key is entered **only** in `popup.html`, stored in `chrome.storage.local`, and read **only** by `background.js` (sent via `x-goog-api-key` header). Profile JSON exports **never** include your API key.
- **Trusted Types compliant:** Pure `document.createElement` / `textContent` / `appendChild` — zero `innerHTML`, `outerHTML`, or `insertAdjacentHTML`.
- **Zero telemetry / zero backend:** Everything stays locally inside your browser.
- **Least-privilege permissions:** Only `storage` and `activeTab`.

---

## Project Structure

```text
devtube/
├── manifest.json             # Manifest V3 config (v2.2.0)
├── background.js             # Service worker: RSS, discovery, playlist importer, 2-tab subscribe, Gemini
├── filter.js                 # Language filter, channel mute, non-tech blacklist & 64-topic deck
├── study-plan.js             # Custom Study Plan page, playlist import UI, templates & .md export
├── wellbeing.js              # Watch-time classifier, 30-day bucketing & SVG Digital Wellbeing ring
├── content.js                # Native YT ribbon, discovery scroll, Watch Companion, modal & RSS
├── styles.css                # Instant debloat CSS, Original/Focused themes, Study Plan & Wellbeing
├── popup.html / popup.js     # 4-tab control centre (Focus, Wellbeing, Channels, AI Filter)
├── catalog.json              # 100 curated live-verified channels across 8 engineering tracks
├── tests/run-tests.mjs       # Zero-dependency unit, security & Trusted Types test suite
├── .github/workflows/ci.yml  # Hardened GitHub Actions CI workflow
└── icons/                    # Extension icons (16, 48, 128 px)
```

---

<div align="center">

Released under the [MIT License](LICENSE).

</div>
