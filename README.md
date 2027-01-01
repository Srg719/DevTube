<div align="center">

<img src="icons/icon128.png" alt="DevTube Icon" width="92" />

# DevTube

**Turn YouTube into a distraction-free CS, AI/ML, Cybersecurity & Engineering study workstation — zero quotas, zero fluff, isolated AI filtering.**

[![Version](https://img.shields.io/badge/version-v1.3.1-38bdf8?style=flat-square)](manifest.json)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-2563eb?style=flat-square)](manifest.json)
[![Study Catalog](https://img.shields.io/badge/catalog-361%20Verified%20Channels-22c55e?style=flat-square)](catalog.json)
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

| Feature | **DevTube v1.3** | Unhook | BlockTube | PocketTube | DF Tube | Dehook |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Actively maintained (MV3) | **Yes** | Yes | Often lags | Yes | Removed | Yes |
| Instant UI debloater (Shorts, Mixes, Sidebar, Chat, Badge) | **Yes** | Yes | Partial | No | Legacy | Partial |
| Shorts `/shorts/` URL redirect + Autoplay off | **Yes** | Partial | No | No | No | No |
| Calm greyscale thumbnails (colour on hover) | **Yes** | No | No | No | No | No |
| Min-duration & custom allow/block keyword rules | **Yes** | No | Yes | No | No | Partial |
| Semantic AI filter (clickbait-proof, **isolated key**) | **Yes** | No | No | No | No | Paid |
| Zero-quota Custom RSS Research Feed | **Yes** | No | No | No | No | No |
| **3 selectable UI layouts** (Normal YouTube / Research Desk / Syllabus List) | **Yes** | No | No | No | No | No |
| **Theme option** (`Original` / `Focused` warm low-glare deep-study mode) | **Yes** | No | No | No | No | No |
| Balanced feed interleaving (caps bulk playlist floods) | **Yes** | No | No | No | No | No |
| Major + Combined Engineering Tracks (**361 channels**) | **Yes** | No | No | Manual folders | No | No |
| Built-in Pomodoro timer + persistent Study Queue | **Yes** | No | No | No | No | No |
| Portable Profile JSON export/import (no secrets) | **Yes** | No | Yes | Partial | No | No |
| Free & open-source (zero telemetry / zero paywall) | **100% Free** | Free | Free | Freemium | Dead | Freemium |

---

## Three Layers of Focus

1. **Instant YouTube Debloater (`document_start` CSS + Player Guards)**
   - Removes **Shorts** (Home shelf, sidebar, search + redirects `/shorts/...` URLs), **Music Mixes**, **Live Chat**, **Notification Badge**, **end-screen cards**, and optionally **Watch sidebar** & **comments**.
   - Adds **Calm Greyscale Thumbnails** (revealing colour on hover), **Autoplay Off**, a persistent **Pomodoro Focus Timer** across Home & `/watch`, and a **Study Queue** pill.
2. **Major + Combined Multi-Track Custom RSS Feed (`361` Verified Channels)**
   - Pick your **Major** (`CS / CSE`, `AI & DS`, `CybS`, `Robotics`, `EEE`, `Mechanics`, `Other Engineering`) and combine **any tracks** (`CS & DSA`, `AI / ML`, `WebDev`, `CybS`, `Robotics`, `EEE`, `Mechanics`, `Other Engineering`).
   - DevTube dynamically builds a balanced lineup (`Suggested for You` + **Apply Suggested (24)**) using YouTube's public **Atom RSS feeds** (zero OAuth, zero API quota).
   - Switch between **3 UI layouts** in one click: **Normal YouTube** (frameless native-feeling grid, default), **Research Desk** (neutral graphite studio cards), and **Syllabus List** (compact horizontal lecture rows). Toggle **Order: Balanced / Newest** to keep bulk course uploads from flooding your feed.
   - Switch between **Original** and **Focused** themes: **Focused** shifts DevTube to a warm, low-glare palette, dims YouTube's top bar and sidebar until hovered, hides distracting sidebar sections, and gently softens thumbnail saturation until hover.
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

1. Download **`devtube-v1.3.1.zip`** from the [latest Release](https://github.com/Srg719/DevTube/releases/latest) (and unzip), **or** clone:
   ```bash
   git clone https://github.com/Srg719/DevTube.git
   ```
2. Open Chrome and go to `chrome://extensions`.
3. Toggle **Developer mode** (top right) **On**.
4. Click **Load unpacked** and select the `devtube` folder.
5. Open `https://www.youtube.com/` — click **Study Catalog (361)** to pick your Major & Combined Tracks, or click the **DevTube** toolbar icon to tune every layer.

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
├── manifest.json   # Manifest V3 config (v1.3.1)
├── background.js   # Service worker: Atom RSS parser, channel resolver, isolated Gemini client
├── filter.js       # Major + Combined Track engine, duration & custom keyword rules
├── content.js      # Research Feed, Study Catalog (361), Pomodoro, Queue & blocker
├── styles.css      # Instant debloat CSS + Calm Mode + dark engineering theme
├── popup.html      # 3-tab control center (Focus / Channels / AI Filter)
├── popup.js        # Live storage sync, rules, profile export/import & key isolation
├── catalog.json    # 361 live-verified channels across 8 engineering tracks
└── icons/          # Extension icons (16, 48, 128 px)
```

---

<div align="center">

Released under the [MIT License](LICENSE).

</div>
