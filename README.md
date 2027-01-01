<div align="center">

<img src="icons/icon128.png" alt="DevTube Icon" width="92" />

# DevTube

**Keep the original YouTube.com UI, block non-tech distractions while discovering new CS/AI/engineering videos across all of YouTube, and optionally subscribe to 100 curated study channels.**

[![Version](https://img.shields.io/badge/version-v1.7.0-38bdf8?style=flat-square)](manifest.json)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-2563eb?style=flat-square)](manifest.json)
[![Study Catalog](https://img.shields.io/badge/catalog-100%20Essential%20Channels-22c55e?style=flat-square)](catalog.json)
[![Trusted Types Safe](https://img.shields.io/badge/CSP-Trusted%20Types%20Safe-0ea5e9?style=flat-square)](#security--privacy)
[![Isolated AI](https://img.shields.io/badge/Gemini%20Key-Service%20Worker%20Isolated-8b5cf6?style=flat-square)](#security--privacy)
[![MIT License](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](LICENSE)

</div>

---

## Preview

<p align="center">
  <img src="assets/demo-preview.png" alt="DevTube Research Feed & Focus Workstation Preview" width="100%" />
</p>

<p align="center">
  <sub>Rendered demo preview using generic sample lecture cards — zero personal account data.</sub>
</p>

---

## DevTube vs Other YouTube Focus Extensions

| Feature | **DevTube v1.7** | Unhook | BlockTube | PocketTube | DF Tube | Dehook |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Actively maintained (MV3) | **Yes** | Yes | Often lags | Yes | Removed | Yes |
| **Original YouTube.com UI preserved by default** | **Yes** | Yes | Yes | Yes | Legacy | Yes |
| **Endless-scroll Open-YouTube Discovery** (64+ unique CS/engineering sub-topics) | **Yes** | No | No | No | No | No |
| **Gap-free grid reflow + non-tech chip hiding** | **Yes** | No | Partial | No | No | No |
| Instant UI debloater (Shorts, Mixes, Sidebar, Chat, Badge) | **Yes** | Yes | Partial | No | Legacy | Partial |
| Shorts `/shorts/` URL redirect + Autoplay off | **Yes** | Partial | No | No | No | No |
| Calm greyscale thumbnails (colour on hover) | **Yes** | No | No | No | No | No |
| Min-duration & custom allow/block keyword rules | **Yes** | No | Yes | No | No | Partial |
| Semantic AI filter (clickbait-proof, **isolated key**) | **Yes** | No | No | No | No | Paid |
| **100 Essential Channels** — **1-click Subscribe All** (single worker tab + live verification) | **Yes** | No | No | Manual folders | No | No |
| Optional zero-quota Custom RSS Feed (`YouTube` / `Desk` / `Syllabus`) | **Yes** | No | No | No | No | No |
| **Theme option** (`Original` / `Focused` warm low-glare mode) | **Yes** | No | No | No | No | No |
| Built-in Pomodoro timer + persistent Study Queue | **Yes** | No | No | No | No | No |
| Portable Profile JSON export/import (no secrets) | **Yes** | No | Yes | Partial | No | No |
| Free & open-source (zero telemetry / zero paywall) | **100% Free** | Free | Free | Freemium | Dead | Freemium |

---

## Three Layers of Focus

1. **Instant YouTube Debloater (`document_start` CSS + Player Guards)**
   - Removes **Shorts** (Home shelf, sidebar, search + redirects `/shorts/...` URLs), **Music Mixes**, **Live Chat**, **Notification Badge**, **end-screen cards**, and optionally **Watch sidebar** & **comments**.
   - Adds **Calm Greyscale Thumbnails** (revealing colour on hover), **Autoplay Off**, a persistent **Pomodoro Focus Timer** across Home & `/watch`, and a **Study Queue** pill.
2. **Open Discovery Filtering on Original YouTube UI (Default)**
   - Keeps YouTube's real Home grid, real thumbnails, avatars, hover previews, topic chips, and infinite scroll — with a slim `DevTube` control ribbon tucked cleanly beneath the chip bar.
   - **Tech-only strict filtering (`strictMode: true` by default):** Blocks Shorts, Mixes, music, chess, mantras, gaming, vlogs, memes, news, politics, exam clickbait, and fake-AI pranks — while automatically allowing genuine CS/AI/ML/engineering videos from *any* creator across YouTube.
   - **Gap-free native YouTube grid + clean topic chips:** Flattens `ytd-rich-grid-row` so hidden videos never leave empty holes, and hides distracting topic chips (`Music`, `Gaming`, `Chess`, `Chants`, `Comedy`, `News`, etc.).
   - **Endless-scroll Open-YouTube Discovery (`Fresh across YouTube`):** Shuffles **64+ unique CS, AI/ML & engineering sub-topics** (compilers, OS kernels, B-trees, Raft consensus, CP/DP, CPU pipelines, eBPF, ray tracing, BCI/EEG, transformers, RL, Ghidra, ZKP, SLAM, FPGA, etc.) across 3 time waves (**This Month → This Year → All-Time Classics**), interleaves buckets per row, and appends fresh native-styled YouTube cards seamlessly as you scroll.
   - **100 Essential Study Channels (Optional 1-Click Subscribe All):** Click **100 Study Channels** to browse 100 verified channels across 8 tracks, auto-detect channels you already follow, click **Subscribe All** (or **Subscribe All 100** / single-channel **Subscribe**) to subscribe automatically through **one** reusable background worker tab with live DOM verification, progress bar, safe pacing, and an instant **Stop** button.
   - Optional **RSS Feed mode** remains one click away with **3 layouts** (`YouTube`, `Desk`, `Syllabus`) and **Order: Balanced / Newest**.
   - Switch between **Original** and **Focused** themes anytime: **Focused** shifts surfaces to a warm, low-glare palette, dims YouTube's masthead and sidebar until hovered, hides distracting sidebar sections, and gently softens thumbnail saturation until hover.
3. **Hybrid Non-Tech Suggestion Blocker (Local Rules + Isolated Gemini AI)**
   - Real-time `MutationObserver` applies custom blocked keywords, built-in non-tech blacklist (catches clickbait like *"AI Asks Shiva, Jesus & Buddha"*), minimum video length, custom allowed keywords, and active track matching.
   - Optional **Gemini 2.5 Flash** semantic check runs strictly inside the MV3 `background.js` service worker with profile-namespaced caching.

---

## Architecture

```mermaid
flowchart LR
    A["YouTube Page (content.js)"] -->|Zero-DOM-Key Request| B["MV3 Service Worker (background.js)"]
    B -->|Atom XML RSS| C["youtube.com/feeds/videos.xml"]
    B -->|Optional x-goog-api-key| D["Gemini 2.5 Flash API"]
    E["Popup Controls (popup.html)"] -->|Stores key locally| F["chrome.storage.local"]
    F -->|Read ONLY by worker| B
```

---

## Quick Install (Load Unpacked)

1. Download **`devtube-v1.7.0.zip`** from the [latest Release](https://github.com/Srg719/DevTube/releases/latest) (and unzip), **or** clone:
   ```bash
   git clone https://github.com/Srg719/DevTube.git
   ```
2. Open Chrome and go to `chrome://extensions`.
3. Toggle **Developer mode** (top right) **On**.
4. Click **Load unpacked** and select the `devtube` folder.
5. Open `https://www.youtube.com/` — enjoy the real YouTube Home UI with non-tech clutter filtered out, or click **100 Study Channels** to optionally subscribe to curated channels across your tracks.

---

## Security & Privacy

- **Service-worker key isolation:** The optional Gemini API key is entered **only** in `popup.html`, stored in `chrome.storage.local`, and read **only** by `background.js` (sent via `x-goog-api-key` header). Profile exports **never** include your API key.
- **Trusted Types compliant:** Pure `document.createElement` / `textContent` / `appendChild` — zero `innerHTML`, `outerHTML`, or `insertAdjacentHTML`.
- **Zero telemetry / zero backend:** Everything stays inside your browser.
- **Least-privilege permissions:** Only `storage` and `activeTab`.

---

## Project Structure

```text
devtube/
├── manifest.json   # Manifest V3 config (v1.7.0)
├── background.js   # Service worker: Atom RSS parser, subscribe tab helper, isolated Gemini client
├── filter.js       # Open-discovery filter, non-tech blacklist, duration & custom keyword rules
├── content.js      # Native YT ribbon, 100-channel Subscribe modal, Pomodoro, optional RSS feed
├── styles.css      # Instant debloat CSS + Original/Focused themes + native ribbon & RSS layouts
├── popup.html      # 3-tab control center (Focus / Channels / AI Filter)
├── popup.js        # Live storage sync, rules, profile export/import & key isolation
├── catalog.json    # 100 curated live-verified channels across 8 engineering tracks
└── icons/          # Extension icons (16, 48, 128 px)
```

---

<div align="center">

Released under the [MIT License](LICENSE).

</div>
