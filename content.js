(() => {
  if (window.__devTubeLoaded) return;
  window.__devTubeLoaded = true;

  const LOG = (...args) => console.log("[DevTube]", ...args);
  const {
    UI_THEMES,
    COLOR_THEMES,
    LANGUAGE_OPTIONS,
    TOPICS,
    MAJORS,
    STARTER_CHANNELS,
    DEFAULT_SETTINGS,
    NON_TECH_CHIP_RE,
    TRACK_DISCOVERY_QUERIES,
    getMajorById,
    parseDurationSeconds,
    matchesLanguageFilter,
    scoreVideoLocal,
    getProfileRecommendedChannels,
    interleaveVideos,
  } = window.DevTubeFilter;

  const FOCUS_SEC = 25 * 60;
  const BREAK_SEC = 5 * 60;
  const AUTO_REFRESH_MS = 10 * 60 * 1000;

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    channels: [...STARTER_CHANNELS],
    videos: [],
    discoverVideos: [],
    discoverDeck: [],
    discoverCursor: 0,
    discoverSeenIds: new Set(),
    loadingDiscover: false,
    discoverRetries: 0,
    queue: [],
    studyPlans: [],
    watchStats: window.DevTubeWellbeing
      ? window.DevTubeWellbeing.createEmptyStats()
      : { version: 1, days: {}, overrides: {}, lastWatched: null },
    wellbeingRange: "today",
    wellbeingOpen: false,
    blockedChannels: new Set(),
    watchedDiscoveryIds: new Set(),
    watchStudyDismissedFor: "",
    timer: { mode: "focus", running: false, endAt: 0, remainingSec: FOCUS_SEC },
    breakMode: { active: false, endAt: 0, durationMin: 0 },
    breakMenuOpen: false,
    updatedAt: 0,
    activeTopic: "All",
    search: "",
    addOpen: false,
    loadingFeed: false,
    catalog: [],
    catalogOpen: false,
    catalogTopic: "Suggested for You",
    catalogSearch: "",
    subscribedIds: new Set(),
    selectedSubIds: new Set(),
    subPromptDismissed: false,
    bulkSub: {
      running: false,
      cancelled: false,
      total: 0,
      done: 0,
      subscribed: 0,
      already: 0,
      failed: 0,
      currentName: "",
      lastError: "",
    },
    sessionBlocked: 0,
    blockedIds: new Set(),
    verdictMap: new Map(), // videoId -> { allow, reason }
    aiPending: new Map(),  // videoId -> { id, title, channel, cards: Set<Element> }
  };

  let feedRoot = null;
  let feedEls = {};
  let studyRoot = null;
  let studyPomoEl = null;
  let watchStudyEl = null;
  let lastSpeedVideoId = "";
  let ribbonRoot = null;
  let ribbonEls = {};
  let discoverRoot = null;
  let discoverEls = {};
  let discoverObserver = null;
  let watchPomoEl = null;
  let breakPillEl = null;
  let breakToastEl = null;
  let breakToastTimer = null;
  let catalogBackdrop = null;
  let catalogEls = {};
  let wellbeingBackdrop = null;
  let observer = null;
  let scanTimer = null;
  let aiTimer = null;

  function clearEl(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props) {
      for (const [key, val] of Object.entries(props)) {
        if (val === undefined || val === null || val === false) continue;
        if (key === "className") el.className = val;
        else if (key === "textContent") el.textContent = val;
        else if (key === "dataset") {
          for (const [dk, dv] of Object.entries(val)) el.dataset[dk] = dv;
        } else if (key === "on" && typeof val === "object") {
          for (const [ev, fn] of Object.entries(val)) el.addEventListener(ev, fn);
        } else if (key === "disabled" || key === "checked" || key === "selected") {
          el[key] = Boolean(val);
        } else if (key === "value") {
          el.value = String(val);
        } else {
          el.setAttribute(key, String(val));
        }
      }
    }
    for (const child of children) {
      if (child === undefined || child === null || child === false) continue;
      el.appendChild(
        typeof child === "string" || typeof child === "number"
          ? document.createTextNode(String(child))
          : child
      );
    }
    return el;
  }

  const isHomePage = () => location.pathname === "/" || location.pathname === "";
  const isSearchPage = () => location.pathname === "/results";
  const isWatchPage = () => location.pathname === "/watch";

  const intervalIds = [];
  let contextDead = false;

  function isExtensionAlive() {
    if (contextDead) return false;
    try {
      return Boolean(typeof chrome !== "undefined" && chrome?.runtime?.id);
    } catch {
      return false;
    }
  }

  function teardownOrphanedContext() {
    if (contextDead) return;
    contextDead = true;
    while (intervalIds.length > 0) {
      clearInterval(intervalIds.pop());
    }
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
    if (observer && typeof observer.disconnect === "function") {
      try { observer.disconnect(); } catch {}
    }
    if (discoverObserver && typeof discoverObserver.disconnect === "function") {
      try { discoverObserver.disconnect(); } catch {}
    }
  }

  function registerInterval(fn, ms) {
    const id = setInterval(() => {
      if (!isExtensionAlive()) {
        teardownOrphanedContext();
        return;
      }
      fn();
    }, ms);
    intervalIds.push(id);
    return id;
  }

  function storageGet(keys) {
    return new Promise((resolve) => {
      if (!isExtensionAlive() || !chrome?.storage?.local) {
        teardownOrphanedContext();
        return resolve({});
      }
      try {
        chrome.storage.local.get(keys, (res) => {
          if (!isExtensionAlive() || chrome.runtime?.lastError) return resolve({});
          resolve(res || {});
        });
      } catch {
        teardownOrphanedContext();
        resolve({});
      }
    });
  }

  function storageSet(obj) {
    return new Promise((resolve) => {
      if (!isExtensionAlive() || !chrome?.storage?.local) {
        teardownOrphanedContext();
        return resolve();
      }
      try {
        chrome.storage.local.set(obj, () => {
          // Swallow lastError if extension reloaded mid-write
          void chrome.runtime?.lastError;
          resolve();
        });
      } catch {
        teardownOrphanedContext();
        resolve();
      }
    });
  }

  function sendBg(msg) {
    return new Promise((resolve) => {
      if (!isExtensionAlive()) {
        teardownOrphanedContext();
        return resolve({ ok: false, error: "Extension context invalidated" });
      }
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (!isExtensionAlive() || chrome.runtime?.lastError) {
            resolve({ ok: false, error: chrome.runtime?.lastError?.message || "Extension context invalidated" });
          } else {
            resolve(res || { ok: false, error: "Empty response" });
          }
        });
      } catch (err) {
        teardownOrphanedContext();
        resolve({ ok: false, error: err.message || String(err) });
      }
    });
  }

  function timeAgo(iso) {
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    const days = Math.floor(diffSec / 86400);
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo ago`;
    return `${Math.floor(months / 12)}y ago`;
  }

  function getWhitelistedNames() {
    const names = new Set();
    for (const c of state.channels) {
      const n = (c?.name || "").trim().toLowerCase();
      if (n) names.add(n);
    }
    for (const c of state.catalog) {
      const n = (c?.name || "").trim().toLowerCase();
      if (n) names.add(n);
    }
    return names;
  }

  function getActiveColorTheme() {
    return state.settings.colorTheme === "focused" ? "focused" : "original";
  }

  const BREAK_PRESETS = [5, 10, 25];

  function isBreakActive(brk = state.breakMode, now = Date.now()) {
    return Boolean(brk && brk.active && Number(brk.endAt) > now);
  }

  function getBreakRemainingSec(brk = state.breakMode, now = Date.now()) {
    if (!isBreakActive(brk, now)) return 0;
    return Math.max(0, Math.ceil((Number(brk.endAt) - now) / 1000));
  }

  function isFilteringActive() {
    return Boolean(state.settings.enabled) && !isBreakActive();
  }

  function showBreakToast(message) {
    if (!document.body) return;
    if (breakToastEl && breakToastEl.isConnected) breakToastEl.remove();
    if (breakToastTimer) clearTimeout(breakToastTimer);
    breakToastEl = h(
      "div",
      { id: "dt-break-toast", role: "status", "aria-live": "polite" },
      h("span", { className: "dt-break-toast-dot" }),
      h("span", { textContent: message })
    );
    document.body.appendChild(breakToastEl);
    breakToastTimer = setTimeout(() => {
      if (breakToastEl && breakToastEl.isConnected) breakToastEl.remove();
      breakToastEl = null;
    }, 4000);
  }

  async function startBreak(minutes) {
    const mins = Number(minutes) || 5;
    state.breakMode = {
      active: true,
      endAt: Date.now() + mins * 60 * 1000,
      durationMin: mins,
    };
    state.breakMenuOpen = false;
    await storageSet({ devtubeBreak: state.breakMode });
    clearBlockedMarks();
    applyAll();
    renderTimers();
  }

  async function endBreak(autoExpired = false) {
    state.breakMode = { active: false, endAt: 0, durationMin: 0 };
    state.breakMenuOpen = false;
    await storageSet({ devtubeBreak: state.breakMode });
    applyAll();
    renderTimers();
    if (autoExpired) {
      showBreakToast("Break finished — DevTube Focus is back on");
    }
  }

  function checkBreakExpiry() {
    if (state.breakMode?.active && Number(state.breakMode.endAt) <= Date.now()) {
      endBreak(true);
    }
  }

  function applyHtmlClasses() {
    const root = document.documentElement;
    if (!root) return;
    const on = isFilteringActive();
    const customPageActive = on && isHomePage() && (state.settings.homeMode === "research" || state.settings.homeMode === "study");

    root.dataset.dtTheme = on ? getActiveColorTheme() : "original";
    root.classList.toggle("dt-hide-shorts", on && state.settings.hideShorts);
    root.classList.toggle("dt-hide-mixes", on && state.settings.hideMixes);
    root.classList.toggle("dt-hide-sidebar", on && state.settings.hideWatchSidebar);
    root.classList.toggle("dt-hide-comments", on && state.settings.hideComments);
    root.classList.toggle("dt-hide-endscreens", on && state.settings.hideEndScreens);
    root.classList.toggle("dt-calm-thumbs", on && Boolean(state.settings.calmThumbnails));
    root.classList.toggle("dt-hide-livechat", on && Boolean(state.settings.hideLiveChat));
    root.classList.toggle("dt-hide-notif-badge", on && Boolean(state.settings.hideNotifBadge));
    root.classList.toggle("dt-research-active", customPageActive);
    root.classList.toggle(
      "dt-filter-active",
      on && isHomePage() && state.settings.homeMode === "filtered" && Boolean(state.settings.filterSuggestions)
    );
  }

  function guardShortsUrl() {
    if (
      isFilteringActive() &&
      state.settings.hideShorts &&
      state.settings.blockShortsUrl &&
      location.pathname.startsWith("/shorts/")
    ) {
      location.replace("https://www.youtube.com/");
    }
  }

  function disableWatchAutoplay() {
    if (!isFilteringActive() || !state.settings.disableAutoplay || !isWatchPage()) return;
    const toggle = document.querySelector('.ytp-autonav-toggle-button[aria-checked="true"]');
    if (toggle && typeof toggle.click === "function") {
      toggle.click();
    }
  }

  // --- Persistent Pomodoro Focus Timer ---
  function getTimerRemainingSec() {
    if (state.timer.running && state.timer.endAt > 0) {
      return Math.max(0, Math.ceil((state.timer.endAt - Date.now()) / 1000));
    }
    return Math.max(0, Math.floor(state.timer.remainingSec || 0));
  }

  function formatTimer(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  async function saveTimer() {
    await storageSet({ devtubeTimer: state.timer });
  }

  async function toggleTimer() {
    if (state.timer.running) {
      state.timer.remainingSec = getTimerRemainingSec();
      state.timer.running = false;
      state.timer.endAt = 0;
    } else {
      const rem = getTimerRemainingSec() || (state.timer.mode === "focus" ? FOCUS_SEC : BREAK_SEC);
      state.timer.remainingSec = rem;
      state.timer.endAt = Date.now() + rem * 1000;
      state.timer.running = true;
    }
    await saveTimer();
    renderTimers();
  }

  async function resetTimer(nextMode) {
    const mode = nextMode || state.timer.mode || "focus";
    state.timer = {
      mode,
      running: false,
      endAt: 0,
      remainingSec: mode === "focus" ? FOCUS_SEC : BREAK_SEC,
    };
    await saveTimer();
    renderTimers();
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ICON_DEFS = {
    play: [["polygon", { points: "6 4 20 12 6 20 6 4" }]],
    pause: [
      ["rect", { x: "6", y: "4", width: "4", height: "16" }],
      ["rect", { x: "14", y: "4", width: "4", height: "16" }],
    ],
    reset: [
      ["path", { d: "M3 12a9 9 0 1 0 3-6.7L3 8" }],
      ["path", { d: "M3 3v5h5" }],
    ],
    swap: [
      ["path", { d: "M7 10l-4 4 4 4" }],
      ["path", { d: "M3 14h18" }],
      ["path", { d: "M17 6l4 4-4 4" }],
      ["path", { d: "M21 10H3" }],
    ],
    refresh: [
      ["path", { d: "M21 12a9 9 0 1 1-2.64-6.36" }],
      ["path", { d: "M21 3v6h-6" }],
    ],
    plus: [
      ["path", { d: "M12 5v14" }],
      ["path", { d: "M5 12h14" }],
    ],
  };

  function svgIcon(name) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.5");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "dt-icon");
    const shapes = ICON_DEFS[name] || [];
    for (const [tag, attrs] of shapes) {
      const node = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      svg.appendChild(node);
    }
    return svg;
  }

  function setButtonIcon(btn, iconName) {
    clearEl(btn);
    btn.appendChild(svgIcon(iconName));
  }

  function createPomoWidget(extraId) {
    const dot = h("span", { className: "dt-pomo-dot" });
    const label = h("span", { className: "dt-pomo-label" });
    const time = h("span", { className: "dt-pomo-time" });
    const playBtn = h(
      "button",
      {
        type: "button",
        className: "dt-pomo-btn",
        title: "Start / Pause",
        "aria-label": "Start or pause timer",
        on: { click: () => toggleTimer() },
      },
      svgIcon("play")
    );
    const resetBtn = h(
      "button",
      {
        type: "button",
        className: "dt-pomo-btn",
        title: "Reset timer",
        "aria-label": "Reset timer",
        on: { click: () => resetTimer() },
      },
      svgIcon("reset")
    );
    const modeBtn = h(
      "button",
      {
        type: "button",
        className: "dt-pomo-btn",
        title: "Switch Focus / Break",
        "aria-label": "Switch between focus and break",
        on: { click: () => resetTimer(state.timer.mode === "focus" ? "break" : "focus") },
      },
      svgIcon("swap")
    );

    const props = { className: "dt-pomo" };
    if (extraId) props.id = extraId;
    const root = h("div", props, dot, label, time, playBtn, resetBtn, modeBtn);
    root._refs = { label, time, playBtn, lastIcon: "play" };
    return root;
  }

  function applyTimerToWidget(widget) {
    if (!widget?._refs) return;
    const rem = getTimerRemainingSec();
    widget._refs.label.textContent = state.timer.mode === "focus" ? "Focus" : "Break";
    widget._refs.time.textContent = formatTimer(rem);
    const nextIcon = state.timer.running ? "pause" : "play";
    if (widget._refs.lastIcon !== nextIcon) {
      setButtonIcon(widget._refs.playBtn, nextIcon);
      widget._refs.lastIcon = nextIcon;
    }
    widget.classList.toggle("dt-pomo-running", state.timer.running && state.timer.mode === "focus");
    widget.classList.toggle("dt-pomo-break", state.timer.mode === "break");
  }

  function renderTimers() {
    checkBreakExpiry();

    if (state.timer.running && getTimerRemainingSec() === 0) {
      const doneFocus = state.timer.mode === "focus";
      state.timer = {
        mode: doneFocus ? "break" : "focus",
        running: false,
        endAt: 0,
        remainingSec: doneFocus ? BREAK_SEC : FOCUS_SEC,
      };
      saveTimer();
      if (feedEls.statusLine) {
        feedEls.statusLine.textContent = doneFocus
          ? "Sprint complete — take a 5m break"
          : "Break over — ready for the next focus sprint";
      }
    }

    if (feedEls.pomoWidget) applyTimerToWidget(feedEls.pomoWidget);
    if (ribbonEls.pomoWidget) applyTimerToWidget(ribbonEls.pomoWidget);
    if (studyPomoEl) applyTimerToWidget(studyPomoEl);

    const onBreak = isBreakActive();
    if (ribbonEls.breakTime) {
      ribbonEls.breakTime.textContent = `${formatTimer(getBreakRemainingSec())} left`;
    }

    const showBreakPill = state.settings.enabled && onBreak && !isHomePage();
    if (showBreakPill && document.body) {
      if (!breakPillEl || !breakPillEl.isConnected) {
        const pillTime = h("span", { className: "dt-break-pill-time", textContent: "" });
        const endBtn = h("button", {
          type: "button",
          className: "dt-break-pill-end",
          textContent: "End",
          on: { click: () => endBreak(false) },
        });
        breakPillEl = h(
          "div",
          { id: "dt-break-pill", role: "status", "aria-label": "Break mode active" },
          h("span", { className: "dt-break-dot" }),
          h("span", { className: "dt-break-pill-label", textContent: "Break" }),
          pillTime,
          endBtn
        );
        breakPillEl._timeEl = pillTime;
        document.body.appendChild(breakPillEl);
      }
      if (breakPillEl._timeEl) {
        breakPillEl._timeEl.textContent = formatTimer(getBreakRemainingSec());
      }
    } else if (breakPillEl && breakPillEl.isConnected) {
      breakPillEl.remove();
    }

    const showWatchPomo = isFilteringActive() && isWatchPage() && state.timer.running;
    if (showWatchPomo && document.body) {
      if (!watchPomoEl || !watchPomoEl.isConnected) {
        watchPomoEl = createPomoWidget("dt-watch-pomo");
        document.body.appendChild(watchPomoEl);
      }
      watchPomoEl.dataset.theme = getActiveColorTheme();
      applyTimerToWidget(watchPomoEl);
    } else if (watchPomoEl && watchPomoEl.isConnected) {
      watchPomoEl.remove();
    }
  }

  // --- Study Queue helpers ---
  async function toggleQueueVideo(video) {
    if (!video?.id) return;
    const idx = state.queue.findIndex((q) => q.id === video.id);
    if (idx >= 0) {
      state.queue.splice(idx, 1);
    } else {
      state.queue.unshift({
        id: video.id,
        title: video.title,
        channelName: video.channelName,
        topic: video.topic,
        url: video.url,
        thumbnail: video.thumbnail,
        published: video.published,
      });
    }
    await storageSet({ devtubeQueue: state.queue });
    renderFeedPills();
    renderFeedGrid();
  }

  function safeWatchUrl(rawUrl, videoId) {
    if (rawUrl && rawUrl.startsWith("https://www.youtube.com/")) return rawUrl;
    if (videoId && /^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
      return `https://www.youtube.com/watch?v=${videoId}`;
    }
    return "https://www.youtube.com/";
  }

  function safeThumbUrl(rawUrl, videoId) {
    if (rawUrl && rawUrl.startsWith("https://i.ytimg.com/")) return rawUrl;
    if (videoId && /^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
      return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    }
    return "";
  }

  // --- Custom Research Feed (Home page) ---
  function applyStudyPlaybackSpeed() {
    if (!isFilteringActive() || !isWatchPage()) return;
    const rate = Number(state.settings.studyPlaybackRate) || 0;
    if (rate < 1.25) return;
    const vidMatch = location.search.match(/[?&]v=([A-Za-z0-9_-]{6,20})/);
    const vidId = vidMatch ? vidMatch[1] : location.href;
    if (lastSpeedVideoId === vidId) return;
    const video = document.querySelector("video.html5-main-video");
    if (video) {
      video.playbackRate = rate;
      lastSpeedVideoId = vidId;
    }
  }

  function createLanguageSelect() {
    const sel = h(
      "select",
      {
        className: "dt-select dt-lang-select",
        "aria-label": "Language filter",
        title: "Filter videos by language",
        on: {
          change: () => updateSettings({ languageFilter: sel.value }),
        },
      },
      ...LANGUAGE_OPTIONS.map((opt) =>
        h("option", { value: opt.id, textContent: opt.shortLabel })
      )
    );
    return sel;
  }

  function syncTopClearance(targetEl) {
    const el = targetEl || (feedRoot && feedRoot.isConnected ? feedRoot : studyRoot);
    if (!el || !el.isConnected) return;
    const masthead = document.querySelector("#masthead-container") || document.querySelector("ytd-masthead");
    const mastheadBottom = masthead ? Math.max(0, masthead.getBoundingClientRect().bottom) : 56;
    const parentTop = el.parentElement ? el.parentElement.getBoundingClientRect().top : 0;
    const offset = Math.max(0, Math.ceil(mastheadBottom - parentTop));
    el.style.setProperty("--dt-masthead-offset", `${offset}px`);
  }

  function buildFeedRoot() {
    if (feedRoot && feedRoot.isConnected) return feedRoot;

    const subtitle = h("div", {
      className: "dt-subtitle",
      textContent: "CS & Engineering RSS feed",
    });

    const btnStudyPlan = h("button", {
      type: "button",
      className: "dt-seg-btn",
      textContent: "Study Plan",
      on: {
        click: () => updateSettings({ homeMode: "study" }),
      },
    });
    const btnResearch = h("button", {
      type: "button",
      className: "dt-seg-btn",
      textContent: "RSS Feed",
      on: {
        click: () => updateSettings({ homeMode: "research" }),
      },
    });
    const btnFiltered = h("button", {
      type: "button",
      className: "dt-seg-btn",
      textContent: "Original YT",
      on: {
        click: () => updateSettings({ homeMode: "filtered" }),
      },
    });
    const langSelect = createLanguageSelect();

    const themeButtons = UI_THEMES.map((t) =>
      h("button", {
        type: "button",
        className: "dt-seg-btn",
        dataset: { theme: t.id },
        title: t.label,
        textContent: t.shortLabel,
        on: {
          click: () => updateSettings({ uiTheme: t.id }),
        },
      })
    );

    const colorThemeButtons = COLOR_THEMES.map((c) =>
      h("button", {
        type: "button",
        className: "dt-seg-btn",
        dataset: { colorTheme: c.id },
        title: `${c.label} theme`,
        textContent: c.label,
        on: {
          click: () => updateSettings({ colorTheme: c.id }),
        },
      })
    );

    const refreshBtn = h(
      "button",
      {
        type: "button",
        className: "dt-btn dt-btn-icon",
        title: "Refresh feeds",
        "aria-label": "Refresh feeds",
        on: { click: () => loadFeed(true) },
      },
      svgIcon("refresh")
    );

    const catalogBtn = h("button", {
      type: "button",
      className: "dt-btn",
      textContent: "100 Channels",
      on: { click: () => openCatalogModal() },
    });

    const addToggleBtn = h(
      "button",
      {
        type: "button",
        className: "dt-btn dt-btn-primary",
        on: {
          click: () => {
            state.addOpen = !state.addOpen;
            feedEls.addBar.classList.toggle("dt-hidden", !state.addOpen);
          },
        },
      },
      svgIcon("plus"),
      "Channel"
    );

    const pomoWidget = createPomoWidget();

    const orderBtn = h("button", {
      type: "button",
      className: "dt-btn dt-order-btn",
      textContent: "Order: Balanced",
      title: "Toggle between interleaved Balanced order and chronological Newest first",
      on: {
        click: () => {
          const next = (state.settings.feedOrder || "balanced") === "balanced" ? "newest" : "balanced";
          updateSettings({ feedOrder: next });
        },
      },
    });

    const searchInput = h("input", {
      type: "search",
      className: "dt-input dt-search",
      placeholder: "Filter feed",
      on: {
        input: () => {
          state.search = searchInput.value;
          renderFeedGrid();
        },
      },
    });

    const pills = h("div", { className: "dt-pills" });

    const addInput = h("input", {
      type: "text",
      className: "dt-input dt-add-input",
      placeholder: "@handle, channel URL, or UC ID",
    });
    const addTopic = h(
      "select",
      { className: "dt-select" },
      ...TOPICS.map((t) => h("option", { value: t, textContent: t }))
    );
    const addMsg = h("span", { className: "dt-add-msg" });
    const addSaveBtn = h("button", {
      type: "button",
      className: "dt-btn dt-btn-primary",
      textContent: "Add",
      on: { click: () => handleAddChannel() },
    });
    const addBar = h(
      "div",
      { className: "dt-add-bar dt-hidden" },
      addInput,
      addTopic,
      addSaveBtn,
      addMsg
    );

    const statusLine = h("div", { className: "dt-status", textContent: "" });
    const grid = h("div", { className: "dt-grid" });

    const shell = h(
      "div",
      { className: "dt-shell" },
      h(
        "div",
        { className: "dt-header" },
        h(
          "div",
          { className: "dt-brand" },
          h("div", { className: "dt-brand-badge", textContent: ">_" }),
          h("div", { className: "dt-brand-text" }, h("div", { className: "dt-title", textContent: "DevTube" }), subtitle)
        ),
        h(
          "div",
          { className: "dt-header-actions" },
          h("div", { className: "dt-seg", role: "group", "aria-label": "Home mode" }, btnFiltered, btnStudyPlan, btnResearch),
          h("div", { className: "dt-seg", role: "group", "aria-label": "UI layout" }, ...themeButtons),
          h("div", { className: "dt-seg", role: "group", "aria-label": "Theme" }, ...colorThemeButtons),
          langSelect,
          pomoWidget,
          catalogBtn,
          refreshBtn,
          addToggleBtn
        )
      ),
      h(
        "div",
        { className: "dt-controls" },
        pills,
        h("div", { className: "dt-controls-right" }, orderBtn, searchInput)
      ),
      addBar,
      statusLine,
      grid
    );

    feedRoot = h("section", { id: "dt-feed-root", dataset: { ui: "youtube", theme: "original" } }, shell);

    feedEls = {
      subtitle,
      btnResearch,
      btnFiltered,
      btnStudyPlan,
      langSelect,
      themeButtons,
      colorThemeButtons,
      refreshBtn,
      pomoWidget,
      orderBtn,
      pills,
      addBar,
      addInput,
      addTopic,
      addSaveBtn,
      addMsg,
      statusLine,
      grid,
    };

    return feedRoot;
  }

  async function handleAddChannel() {
    const raw = feedEls.addInput.value.trim();
    const topic = feedEls.addTopic.value || TOPICS[0];
    if (!raw) {
      feedEls.addMsg.textContent = "Enter a @handle or URL";
      return;
    }
    feedEls.addSaveBtn.disabled = true;
    feedEls.addMsg.textContent = "Resolving channel & checking RSS";

    const res = await sendBg({ type: "RESOLVE_CHANNEL", input: raw, topic });
    feedEls.addSaveBtn.disabled = false;

    if (!res?.ok || !res.channel) {
      feedEls.addMsg.textContent = res?.error || "Could not add channel";
      return;
    }

    if (state.channels.some((c) => c.id === res.channel.id)) {
      feedEls.addMsg.textContent = `${res.channel.name} is already in your feed`;
      return;
    }

    state.channels.push(res.channel);
    await storageSet({ devtubeChannels: state.channels });
    feedEls.addInput.value = "";
    feedEls.addMsg.textContent = `Added ${res.channel.name} (${topic})`;
    await loadFeed(true);
  }

  // --- Native YouTube Home Ribbon (Default: Original YouTube UI) ---
  function buildRibbonRoot() {
    if (ribbonRoot && ribbonRoot.isConnected) return ribbonRoot;

    const status = h("div", {
      className: "dt-subtitle",
      textContent: "0 blocked · Open discovery",
    });

    const btnOriginal = h("button", {
      type: "button",
      className: "dt-seg-btn",
      textContent: "Original YT",
      on: { click: () => updateSettings({ homeMode: "filtered" }) },
    });
    const btnStudy = h("button", {
      type: "button",
      className: "dt-seg-btn",
      textContent: "Study Plan",
      on: { click: () => updateSettings({ homeMode: "study" }) },
    });
    const btnRss = h("button", {
      type: "button",
      className: "dt-seg-btn",
      textContent: "RSS Feed",
      on: { click: () => updateSettings({ homeMode: "research" }) },
    });
    const langSelect = createLanguageSelect();

    const colorThemeButtons = COLOR_THEMES.map((c) =>
      h("button", {
        type: "button",
        className: "dt-seg-btn",
        dataset: { colorTheme: c.id },
        title: `${c.label} theme`,
        textContent: c.label,
        on: { click: () => updateSettings({ colorTheme: c.id }) },
      })
    );

    const pomoWidget = createPomoWidget();
    const refreshBtn = h(
      "button",
      {
        type: "button",
        className: "dt-btn dt-btn-icon",
        title: "Refresh fresh CS & engineering videos",
        "aria-label": "Refresh fresh picks",
        on: { click: () => resetDiscovery() },
      },
      svgIcon("refresh")
    );
    const wellbeingBtn = h("button", {
      type: "button",
      className: "dt-btn dt-ribbon-wb-btn",
      title: "Open Watch Wellbeing ring",
      "aria-label": "Watch Wellbeing",
      on: { click: () => openWellbeingModal() },
    });
    const breakWellbeingBtn = h("button", {
      type: "button",
      className: "dt-btn dt-ribbon-wb-btn",
      title: "Open Watch Wellbeing ring",
      "aria-label": "Watch Wellbeing",
      on: { click: () => openWellbeingModal() },
    });

    const breakMenu = h(
      "div",
      { className: "dt-break-menu dt-hidden", role: "menu", "aria-label": "Take a break duration" },
      ...BREAK_PRESETS.map((mins) =>
        h("button", {
          type: "button",
          className: "dt-break-opt",
          role: "menuitem",
          textContent: `${mins} min`,
          on: { click: () => startBreak(mins) },
        })
      )
    );
    const breakToggleBtn = h("button", {
      type: "button",
      className: "dt-btn dt-break-trigger",
      "aria-haspopup": "menu",
      "aria-expanded": "false",
      "aria-label": "Take a break",
      textContent: "Take a break",
      on: {
        click: (e) => {
          e.stopPropagation();
          state.breakMenuOpen = !state.breakMenuOpen;
          renderRibbonState();
        },
      },
    });
    const breakWrap = h("div", { className: "dt-break-wrap" }, breakToggleBtn, breakMenu);

    const channelsBtn = h("button", {
      type: "button",
      className: "dt-btn",
      textContent: "100 Study Channels",
      on: { click: () => openCatalogModal("Suggested for You") },
    });

    const breakTime = h("span", { className: "dt-break-time", textContent: "05:00 left" });
    const breakEndBtn = h("button", {
      type: "button",
      className: "dt-btn dt-btn-primary",
      textContent: "End break",
      on: { click: () => endBreak(false) },
    });
    const breakBar = h(
      "div",
      { className: "dt-break-bar dt-hidden", role: "status" },
      h(
        "div",
        { className: "dt-break-bar-info" },
        h("span", { className: "dt-break-dot" }),
        h("span", { className: "dt-break-bar-title", textContent: "Break mode" }),
        breakTime,
        h("span", { className: "dt-break-bar-sub", textContent: "All YouTube videos, music & suggestions unlocked" })
      ),
      h("div", { className: "dt-header-actions" }, breakWellbeingBtn, breakEndBtn)
    );

    const promptText = h("span", {
      className: "dt-ribbon-prompt-text",
      textContent: "Optional: Subscribe to curated CS, AI & engineering channels to train your YouTube feed",
    });
    const promptBrowse = h("button", {
      type: "button",
      className: "dt-btn dt-btn-primary",
      textContent: "Browse 100",
      on: { click: () => openCatalogModal("Suggested for You") },
    });
    const promptDismiss = h("button", {
      type: "button",
      className: "dt-btn",
      textContent: "Dismiss",
      on: {
        click: async () => {
          state.subPromptDismissed = true;
          await storageSet({ devtubeSubPromptDismissed: true });
          renderRibbonState();
        },
      },
    });
    const promptBar = h(
      "div",
      { className: "dt-ribbon-prompt dt-hidden" },
      promptText,
      h("div", { className: "dt-ribbon-prompt-actions" }, promptBrowse, promptDismiss)
    );

    const bar = h(
      "div",
      { className: "dt-ribbon-bar" },
      h(
        "div",
        { className: "dt-brand" },
        h("div", { className: "dt-brand-badge", textContent: ">_" }),
        h("div", { className: "dt-brand-text" }, h("div", { className: "dt-title", textContent: "DevTube" }), status)
      ),
      h(
        "div",
        { className: "dt-header-actions" },
        h("div", { className: "dt-seg", role: "group", "aria-label": "Home mode" }, btnOriginal, btnStudy, btnRss),
        h("div", { className: "dt-seg", role: "group", "aria-label": "Theme" }, ...colorThemeButtons),
        langSelect,
        pomoWidget,
        refreshBtn,
        wellbeingBtn,
        breakWrap,
        channelsBtn
      )
    );

    ribbonRoot = h("section", { id: "dt-ribbon", dataset: { theme: "original" } }, bar, breakBar, promptBar);
    ribbonEls = {
      bar,
      breakBar,
      breakTime,
      breakMenu,
      breakToggleBtn,
      breakWellbeingBtn,
      status,
      btnOriginal,
      btnStudy,
      btnRss,
      langSelect,
      colorThemeButtons,
      pomoWidget,
      wellbeingBtn,
      promptBar,
    };
    return ribbonRoot;
  }

  function renderRibbonState() {
    if (!ribbonRoot || !ribbonEls.btnOriginal) return;
    const onBreak = isBreakActive();
    const colorTheme = onBreak ? "original" : getActiveColorTheme();
    ribbonRoot.dataset.theme = colorTheme;
    if (wellbeingBackdrop) wellbeingBackdrop.dataset.theme = colorTheme;
    if (ribbonEls.bar) ribbonEls.bar.classList.toggle("dt-hidden", onBreak);
    if (ribbonEls.breakBar) ribbonEls.breakBar.classList.toggle("dt-hidden", !onBreak);
    if (ribbonEls.breakTime && onBreak) {
      ribbonEls.breakTime.textContent = `${formatTimer(getBreakRemainingSec())} left`;
    }
    if (ribbonEls.breakMenu) {
      ribbonEls.breakMenu.classList.toggle("dt-hidden", !state.breakMenuOpen || onBreak);
    }
    if (ribbonEls.breakToggleBtn) {
      ribbonEls.breakToggleBtn.setAttribute("aria-expanded", String(Boolean(state.breakMenuOpen && !onBreak)));
    }
    ribbonEls.btnOriginal.classList.toggle("dt-active", state.settings.homeMode === "filtered");
    if (ribbonEls.btnStudy) ribbonEls.btnStudy.classList.toggle("dt-active", state.settings.homeMode === "study");
    ribbonEls.btnRss.classList.toggle("dt-active", state.settings.homeMode === "research");
    if (ribbonEls.langSelect) ribbonEls.langSelect.value = state.settings.languageFilter || "all";
    for (const btn of ribbonEls.colorThemeButtons) {
      btn.classList.toggle("dt-active", btn.dataset.colorTheme === colorTheme);
    }
    if (window.DevTubeWellbeing) {
      const summary = window.DevTubeWellbeing.aggregateWatchStats(state.watchStats, "today");
      const label =
        summary.totalSec > 0
          ? `${window.DevTubeWellbeing.formatRingCenterDuration(summary.totalSec)} · ${summary.focusPct}%`
          : "Wellbeing";
      for (const wbBtn of [ribbonEls.wellbeingBtn, ribbonEls.breakWellbeingBtn]) {
        if (!wbBtn) continue;
        clearEl(wbBtn);
        wbBtn.appendChild(window.DevTubeWellbeing.buildMiniRingSvg(summary, 16));
        wbBtn.appendChild(h("span", { textContent: label }));
      }
    }
    const modeLabel = state.settings.strictMode ? "Tech-only" : "Open";
    ribbonEls.status.textContent = `${state.sessionBlocked} blocked · ${modeLabel}`;
    const showPrompt = !onBreak && !state.subPromptDismissed && state.subscribedIds.size === 0;
    ribbonEls.promptBar.classList.toggle("dt-hidden", !showPrompt);
    applyTimerToWidget(ribbonEls.pomoWidget);
  }

  function buildCatalogModal() {
    if (catalogBackdrop && catalogBackdrop.isConnected) return catalogBackdrop;

    const subtitle = h("div", { className: "dt-modal-sub", textContent: "Loading 100 curated channels..." });
    const closeBtn = h("button", {
      type: "button",
      className: "dt-modal-close",
      textContent: "\u00d7",
      on: { click: () => closeCatalogModal() },
    });

    const majorSelect = h(
      "select",
      {
        className: "dt-select",
        on: {
          change: async () => {
            const m = getMajorById(majorSelect.value);
            await updateSettings({ major: m.id, tracks: [...m.defaultTracks] });
            renderProfileBar();
            renderCatalogGrid();
          },
        },
      },
      ...MAJORS.map((m) => h("option", { value: m.id, textContent: m.label }))
    );

    const selectRecBtn = h("button", {
      type: "button",
      className: "dt-btn",
      textContent: "Select suggested (10)",
      on: { click: () => selectRecommendedChannels(10) },
    });

    const subViewBtn = h("button", {
      type: "button",
      className: "dt-btn dt-btn-primary",
      textContent: "Subscribe All",
      on: { click: () => startBulkSubscribeAction("view") },
    });

    const subAll100Btn = h("button", {
      type: "button",
      className: "dt-btn",
      textContent: "Subscribe All 100",
      on: { click: () => startBulkSubscribeAction("all") },
    });

    const stopBulkBtn = h("button", {
      type: "button",
      className: "dt-btn dt-btn-danger dt-hidden",
      textContent: "Stop",
      on: { click: () => sendBg({ type: "STOP_BULK_SUBSCRIBE" }) },
    });

    const bulkText = h("div", { className: "dt-bulk-progress-text", textContent: "" });
    const bulkFill = h("div", { className: "dt-bulk-fill" });
    const bulkBar = h(
      "div",
      { className: "dt-bulk-progress dt-hidden" },
      bulkText,
      h("div", { className: "dt-bulk-track" }, bulkFill)
    );

    const trackChips = h("div", { className: "dt-track-chips" });

    const profileBar = h(
      "div",
      { className: "dt-profile-bar" },
      h(
        "div",
        { className: "dt-profile-row" },
        h("span", { className: "dt-profile-label", textContent: "Major:" }),
        majorSelect,
        selectRecBtn,
        subViewBtn,
        subAll100Btn,
        stopBulkBtn
      ),
      h(
        "div",
        { className: "dt-profile-row" },
        h("span", { className: "dt-profile-label", textContent: "Tracks:" }),
        trackChips
      )
    );

    const pills = h("div", { className: "dt-pills" });
    const search = h("input", {
      type: "search",
      className: "dt-input dt-search",
      placeholder: "Search channels",
      on: {
        input: () => {
          state.catalogSearch = search.value;
          renderCatalogGrid();
        },
      },
    });
    const noteBar = h("div", {
      className: "dt-cat-warn",
      textContent: "Optional: Subscribing teaches YouTube your interests — Home still recommends new channels across all of YouTube",
    });
    const grid = h("div", { className: "dt-cat-grid" });

    const modal = h(
      "div",
      {
        className: "dt-modal",
        on: { click: (e) => e.stopPropagation() },
      },
      h(
        "div",
        { className: "dt-modal-header" },
        h("div", null, h("div", { className: "dt-modal-title", textContent: "100 Study Channels (Optional)" }), subtitle),
        closeBtn
      ),
      profileBar,
      bulkBar,
      h("div", { className: "dt-cat-toolbar" }, pills, search),
      noteBar,
      grid
    );

    catalogBackdrop = h(
      "div",
      {
        className: "dt-modal-backdrop dt-hidden",
        on: { click: () => closeCatalogModal() },
      },
      modal
    );

    catalogEls = { subtitle, majorSelect, trackChips, selectRecBtn, subViewBtn, subAll100Btn, stopBulkBtn, bulkBar, bulkText, bulkFill, pills, search, noteBar, grid };
    document.body.appendChild(catalogBackdrop);
    return catalogBackdrop;
  }

  function detectGuideSubscriptions() {
    if (!state.catalog.length) return;
    const links = document.querySelectorAll('ytd-guide-renderer a[href*="/@"], ytd-guide-renderer a[href*="/channel/"]');
    if (!links.length) return;
    const handles = new Set();
    const ids = new Set();
    for (const a of links) {
      const href = a.getAttribute("href") || "";
      const hm = href.match(/\/(@[A-Za-z0-9._-]+)/);
      if (hm) handles.add(hm[1].toLowerCase());
      const cm = href.match(/\/channel\/(UC[A-Za-z0-9_-]{22})/);
      if (cm) ids.add(cm[1]);
    }
    let changed = false;
    for (const ch of state.catalog) {
      if (state.subscribedIds.has(ch.id)) continue;
      if (ids.has(ch.id) || (ch.handle && handles.has(ch.handle.toLowerCase()))) {
        state.subscribedIds.add(ch.id);
        changed = true;
      }
    }
    if (changed) {
      storageSet({ devtubeSubscribedIds: [...state.subscribedIds] });
    }
  }

  function selectRecommendedChannels(limit = 10) {
    const recs = getProfileRecommendedChannels(state.catalog, state.settings.major, state.settings.tracks, 30);
    let added = 0;
    for (const ch of recs) {
      if (state.subscribedIds.has(ch.id) || state.selectedSubIds.has(ch.id)) continue;
      state.selectedSubIds.add(ch.id);
      added++;
      if (added >= limit) break;
    }
    renderCatalogGrid();
    if (catalogEls.subtitle) {
      catalogEls.subtitle.textContent = `Selected ${state.selectedSubIds.size} channel(s) — opens up to 5 tabs per click`;
    }
  }

  function getVisibleCatalogList() {
    const q = state.catalogSearch.trim().toLowerCase();
    const sourceList =
      state.catalogTopic === "Suggested for You"
        ? getProfileRecommendedChannels(state.catalog, state.settings.major, state.settings.tracks, 32)
        : state.catalog.filter((c) => state.catalogTopic === "All" || c.topic === state.catalogTopic);
    return sourceList.filter((c) => {
      if (!q) return true;
      return (
        (c.name || "").toLowerCase().includes(q) ||
        (c.handle || "").toLowerCase().includes(q) ||
        (c.topic || "").toLowerCase().includes(q)
      );
    });
  }

  function renderBulkSubStatus() {
    if (!catalogEls.bulkBar || !catalogEls.bulkText || !catalogEls.bulkFill) return;
    const bs = state.bulkSub || {};
    const show = bs.running || bs.total > 0;
    catalogEls.bulkBar.classList.toggle("dt-hidden", !show);
    if (catalogEls.stopBulkBtn) catalogEls.stopBulkBtn.classList.toggle("dt-hidden", !bs.running);
    if (catalogEls.subViewBtn) catalogEls.subViewBtn.disabled = Boolean(bs.running);
    if (catalogEls.subAll100Btn) catalogEls.subAll100Btn.disabled = Boolean(bs.running);

    if (!show) return;
    const pct = bs.total > 0 ? Math.min(100, Math.round((bs.done / bs.total) * 100)) : 0;
    catalogEls.bulkFill.style.setProperty("width", `${pct}%`);
    if (bs.running) {
      catalogEls.bulkText.textContent = `[${bs.done}/${bs.total}] Subscribing to ${bs.currentName || "..."} · ${bs.subscribed} new · ${bs.already} already${bs.failed ? ` · ${bs.failed} failed` : ""}`;
    } else if (bs.cancelled) {
      catalogEls.bulkText.textContent = `Stopped at ${bs.done}/${bs.total} · ${bs.subscribed} new · ${bs.already} already${bs.failed ? ` · ${bs.failed} failed` : ""}`;
    } else {
      const errSuffix = bs.lastError ? ` · ${bs.lastError}` : "";
      catalogEls.bulkText.textContent = `Done (${bs.done}/${bs.total}) · ${bs.subscribed} subscribed · ${bs.already} already${bs.failed ? ` · ${bs.failed} failed` : ""}${errSuffix}`;
    }
  }

  async function startBulkSubscribeAction(mode) {
    if (state.bulkSub.running) return;
    let targets = [];
    if (mode === "all") {
      targets = state.catalog.filter((c) => !state.subscribedIds.has(c.id));
    } else if (state.selectedSubIds.size > 0) {
      targets = state.catalog.filter((c) => state.selectedSubIds.has(c.id) && !state.subscribedIds.has(c.id));
    } else {
      targets = getVisibleCatalogList().filter((c) => !state.subscribedIds.has(c.id));
    }
    if (!targets.length) {
      if (catalogEls.subtitle) catalogEls.subtitle.textContent = "All matching channels are already subscribed";
      return;
    }
    state.selectedSubIds.clear();
    const res = await sendBg({
      type: "START_BULK_SUBSCRIBE",
      channels: targets.map((c) => ({ id: c.id, name: c.name })),
    });
    if (!res?.ok) {
      if (catalogEls.subtitle) catalogEls.subtitle.textContent = res?.error || "Could not start bulk subscribe";
      return;
    }
    renderCatalogGrid();
    renderBulkSubStatus();
  }

  async function subscribeSingleChannel(ch) {
    if (!ch?.id || !/^UC[A-Za-z0-9_-]{22}$/.test(ch.id)) return;
    if (state.subscribedIds.has(ch.id)) {
      state.subscribedIds.delete(ch.id);
      await storageSet({ devtubeSubscribedIds: [...state.subscribedIds] });
      renderCatalogGrid();
      renderRibbonState();
      return;
    }
    if (state.bulkSub.running) return;
    const res = await sendBg({
      type: "START_BULK_SUBSCRIBE",
      channels: [{ id: ch.id, name: ch.name }],
    });
    if (!res?.ok && catalogEls.subtitle) {
      catalogEls.subtitle.textContent = res?.error || "Could not start subscribe";
    }
  }

  function renderProfileBar() {
    if (!catalogEls.majorSelect || !catalogEls.trackChips) return;
    const major = getMajorById(state.settings.major);
    catalogEls.majorSelect.value = major.id;
    const chosen = new Set(Array.isArray(state.settings.tracks) ? state.settings.tracks : major.defaultTracks);

    clearEl(catalogEls.trackChips);
    for (const track of TOPICS) {
      const active = chosen.has(track);
      const chip = h("button", {
        type: "button",
        className: `dt-track-chip${active ? " dt-active" : ""}`,
        textContent: active ? `\u2713 ${track}` : track,
        on: {
          click: async () => {
            const next = new Set(Array.isArray(state.settings.tracks) ? state.settings.tracks : major.defaultTracks);
            if (next.has(track)) {
              if (next.size > 1) next.delete(track);
            } else {
              next.add(track);
            }
            await updateSettings({ tracks: [...next] });
            renderProfileBar();
            renderCatalogGrid();
          },
        },
      });
      catalogEls.trackChips.appendChild(chip);
    }
  }

  async function ensureCatalogLoaded() {
    if (state.catalog.length > 0) return;
    const res = await sendBg({ type: "GET_CATALOG" });
    if (res?.ok && Array.isArray(res.catalog)) {
      state.catalog = res.catalog;
    }
  }

  async function openCatalogModal(defaultTab) {
    const modal = buildCatalogModal();
    modal.dataset.theme = getActiveColorTheme();
    state.catalogOpen = true;
    if (defaultTab) state.catalogTopic = defaultTab;
    modal.classList.remove("dt-hidden");

    await ensureCatalogLoaded();
    detectGuideSubscriptions();
    const bsRes = await sendBg({ type: "GET_BULK_SUB_STATE" });
    if (bsRes?.ok && bsRes.state) state.bulkSub = bsRes.state;
    renderProfileBar();
    renderCatalogPills();
    renderCatalogGrid();
    renderBulkSubStatus();
  }

  function closeCatalogModal() {
    state.catalogOpen = false;
    if (catalogBackdrop) catalogBackdrop.classList.add("dt-hidden");
  }

  function ensureWellbeingBackdrop() {
    if (wellbeingBackdrop && wellbeingBackdrop.isConnected) return wellbeingBackdrop;
    wellbeingBackdrop = h("div", {
      className: "dt-modal-backdrop dt-hidden",
      dataset: { theme: getActiveColorTheme() },
      on: { click: () => closeWellbeingModal() },
    });
    document.body.appendChild(wellbeingBackdrop);
    return wellbeingBackdrop;
  }

  function renderWellbeingModal() {
    if (!window.DevTubeWellbeing || !wellbeingBackdrop) return;
    wellbeingBackdrop.dataset.theme = getActiveColorTheme();
    clearEl(wellbeingBackdrop);
    const widget = window.DevTubeWellbeing.buildWellbeingWidget({
      stats: state.watchStats,
      blockedToday: state.sessionBlocked,
      range: state.wellbeingRange,
      compact: false,
      onClose: () => closeWellbeingModal(),
      onRangeChange: (nextRange) => {
        state.wellbeingRange = nextRange;
        renderWellbeingModal();
      },
      onResetToday: async () => {
        state.watchStats = window.DevTubeWellbeing.resetDayStats(state.watchStats);
        await storageSet({ devtubeWatchStats: state.watchStats });
        renderRibbonState();
        renderWellbeingModal();
        if (isHomePage() && state.settings.homeMode === "study") mountStudyPlan();
      },
      onReclassify: async (videoId, newCat) => {
        state.watchStats = window.DevTubeWellbeing.reclassifyVideo(state.watchStats, videoId, newCat);
        await storageSet({ devtubeWatchStats: state.watchStats });
        renderRibbonState();
        renderWellbeingModal();
        if (isHomePage() && state.settings.homeMode === "study") mountStudyPlan();
      },
    });
    const modal = h(
      "div",
      {
        className: "dt-modal dt-wb-modal",
        role: "dialog",
        "aria-modal": "true",
        "aria-label": "Watch Wellbeing",
        on: { click: (e) => e.stopPropagation() },
      },
      widget
    );
    wellbeingBackdrop.appendChild(modal);
  }

  function openWellbeingModal() {
    if (!window.DevTubeWellbeing) return;
    const backdrop = ensureWellbeingBackdrop();
    state.wellbeingOpen = true;
    renderWellbeingModal();
    backdrop.classList.remove("dt-hidden");
  }

  function closeWellbeingModal() {
    state.wellbeingOpen = false;
    if (wellbeingBackdrop) wellbeingBackdrop.classList.add("dt-hidden");
  }

  function getWhitelistedChannelNames() {
    const names = new Set();
    for (const ch of state.channels || []) {
      if (ch?.name) names.add(String(ch.name).trim().toLowerCase());
    }
    for (const ch of state.catalog || []) {
      if (ch?.name) names.add(String(ch.name).trim().toLowerCase());
    }
    return names;
  }

  function tickWatchTime() {
    if (!window.DevTubeWellbeing || !state.settings.enabled || !isWatchPage()) return;
    if (document.visibilityState !== "visible") return;
    const video = document.querySelector("video.html5-main-video");
    if (!video || video.paused || video.ended || video.readyState < 2) return;

    const params = new URLSearchParams(location.search);
    const videoId = params.get("v") || "";
    const titleEl = document.querySelector(
      "ytd-watch-metadata h1 yt-formatted-string, h1.ytd-watch-metadata, h1.ytd-video-primary-info-renderer"
    );
    const rawTitle = (titleEl?.textContent || document.title || "").replace(/\s*-\s*YouTube\s*$/i, "").trim();
    const channelEl = document.querySelector("ytd-watch-metadata ytd-channel-name a, #owner #channel-name a");
    const channel = (channelEl?.textContent || "").trim();

    const category = window.DevTubeWellbeing.classifyWatchCategory({
      title: rawTitle,
      channel,
      videoId,
      whitelistedNames: getWhitelistedChannelNames(),
      studyPlans: state.studyPlans,
      overrides: state.watchStats?.overrides || {},
    });

    state.watchStats = window.DevTubeWellbeing.recordWatchTick(state.watchStats, {
      videoId,
      title: rawTitle,
      channel,
      category,
      deltaSec: 5,
    });
    storageSet({ devtubeWatchStats: state.watchStats });
    renderRibbonState();
  }

  async function toggleCatalogChannel(ch) {
    const idx = state.channels.findIndex((c) => c.id === ch.id);
    if (idx >= 0) {
      state.channels.splice(idx, 1);
    } else {
      state.channels.push({ id: ch.id, name: ch.name, topic: ch.topic });
    }
    await storageSet({ devtubeChannels: state.channels });
    renderFeedHeaderState();
    renderCatalogGrid();
    if (isHomePage() && state.settings.homeMode === "research") loadFeed(true);
  }

  function renderCatalogPills() {
    if (!catalogEls.pills) return;
    clearEl(catalogEls.pills);
    for (const topic of ["Suggested for You", "All", ...TOPICS]) {
      const btn = h("button", {
        type: "button",
        className: `dt-pill${state.catalogTopic === topic ? " dt-active" : ""}`,
        textContent: topic,
        on: {
          click: () => {
            state.catalogTopic = topic;
            renderCatalogPills();
            renderCatalogGrid();
          },
        },
      });
      catalogEls.pills.appendChild(btn);
    }
  }

  function renderCatalogGrid() {
    if (!catalogEls.grid) return;
    clearEl(catalogEls.grid);

    const activeIds = new Set(state.channels.map((c) => c.id));
    const list = getVisibleCatalogList();
    const unsubInView = list.filter((c) => !state.subscribedIds.has(c.id)).length;
    const unsubAll = state.catalog.filter((c) => !state.subscribedIds.has(c.id)).length;
    if (catalogEls.subViewBtn) {
      const sel = state.selectedSubIds.size;
      catalogEls.subViewBtn.textContent = sel > 0
        ? `Subscribe selected (${sel})`
        : `Subscribe All (${unsubInView})`;
      catalogEls.subViewBtn.disabled = Boolean(state.bulkSub.running) || (sel === 0 && unsubInView === 0);
    }
    if (catalogEls.subAll100Btn) {
      catalogEls.subAll100Btn.textContent = `Subscribe All ${state.catalog.length || 100}`;
      catalogEls.subAll100Btn.classList.toggle("dt-hidden", state.catalogTopic === "All" && !state.catalogSearch.trim());
      catalogEls.subAll100Btn.disabled = Boolean(state.bulkSub.running) || unsubAll === 0;
    }
    catalogEls.subtitle.textContent = `${state.catalog.length} curated channels · ${state.subscribedIds.size} subscribed · ${state.channels.length} RSS`;
    renderBulkSubStatus();

    if (!list.length) {
      catalogEls.grid.appendChild(
        h("div", { className: "dt-empty", textContent: state.catalog.length ? "No channels match your filter" : "Catalog could not be loaded" })
      );
      return;
    }

    const frag = document.createDocumentFragment();
    for (const ch of list) {
      const isSub = state.subscribedIds.has(ch.id);
      const isSel = state.selectedSubIds.has(ch.id);
      const isRss = activeIds.has(ch.id);
      const safeHref = /^UC[A-Za-z0-9_-]{22}$/.test(ch.id)
        ? `https://www.youtube.com/channel/${ch.id}`
        : "https://www.youtube.com/";

      const check = h("input", {
        type: "checkbox",
        className: "dt-cat-check",
        checked: isSel,
        "aria-label": `Select ${ch.name}`,
        on: {
          change: () => {
            if (check.checked) state.selectedSubIds.add(ch.id);
            else state.selectedSubIds.delete(ch.id);
            renderCatalogGrid();
          },
        },
      });

      const subBtn = h("button", {
        type: "button",
        className: `dt-cat-btn${isSub ? " dt-added" : " dt-cat-btn-sub"}`,
        textContent: isSub ? "Subscribed" : "Subscribe",
        title: isSub ? "Click to mark unsubscribed" : "Open YouTube subscribe confirmation in background tab",
        on: { click: () => subscribeSingleChannel(ch) },
      });

      const rssBtn = h("button", {
        type: "button",
        className: `dt-cat-btn dt-cat-btn-rss${isRss ? " dt-added" : ""}`,
        textContent: isRss ? "RSS ✓" : "+ RSS",
        title: "Optionally add to RSS Feed mode",
        on: { click: () => toggleCatalogChannel(ch) },
      });

      frag.appendChild(
        h(
          "div",
          { className: `dt-cat-card${isSub ? " dt-added" : ""}` },
          h(
            "div",
            { className: "dt-cat-left" },
            check,
            h(
              "div",
              { className: "dt-cat-info" },
              h("a", {
                className: "dt-cat-name",
                href: safeHref,
                target: "_blank",
                rel: "noopener noreferrer",
                textContent: ch.name,
              }),
              h("div", { className: "dt-cat-meta", textContent: `${ch.topic} · ${ch.handle || ch.id}` })
            )
          ),
          h("div", { className: "dt-cat-actions" }, subBtn, rssBtn)
        )
      );
    }
    catalogEls.grid.appendChild(frag);
  }

  function getActiveUiTheme() {
    const t = state.settings.uiTheme;
    return t === "desk" || t === "syllabus" || t === "youtube" ? t : "youtube";
  }

  function renderFeedHeaderState() {
    if (!feedRoot || !feedEls.btnResearch) return;
    const uiTheme = getActiveUiTheme();
    const colorTheme = getActiveColorTheme();
    feedRoot.dataset.ui = uiTheme;
    feedRoot.dataset.theme = colorTheme;
    document.documentElement.dataset.dtUi = uiTheme;
    document.documentElement.dataset.dtTheme = state.settings.enabled ? colorTheme : "original";
    if (catalogBackdrop) catalogBackdrop.dataset.theme = colorTheme;
    feedEls.btnResearch.classList.toggle("dt-active", state.settings.homeMode === "research");
    if (feedEls.btnStudyPlan) feedEls.btnStudyPlan.classList.toggle("dt-active", state.settings.homeMode === "study");
    feedEls.btnFiltered.classList.toggle("dt-active", state.settings.homeMode === "filtered");
    if (feedEls.langSelect) feedEls.langSelect.value = state.settings.languageFilter || "all";
    if (Array.isArray(feedEls.themeButtons)) {
      for (const btn of feedEls.themeButtons) {
        btn.classList.toggle("dt-active", btn.dataset.theme === uiTheme);
      }
    }
    if (Array.isArray(feedEls.colorThemeButtons)) {
      for (const btn of feedEls.colorThemeButtons) {
        btn.classList.toggle("dt-active", btn.dataset.colorTheme === colorTheme);
      }
    }
    if (feedEls.orderBtn) {
      const balanced = (state.settings.feedOrder || "balanced") === "balanced";
      feedEls.orderBtn.textContent = balanced ? "Order: Balanced" : "Order: Newest";
    }
    const major = getMajorById(state.settings.major);
    feedEls.subtitle.textContent = `${major.shortLabel} · ${state.channels.length} feeds · ${state.sessionBlocked} blocked`;
  }

  function renderFeedPills() {
    if (!feedEls.pills) return;
    clearEl(feedEls.pills);
    const list = ["All", `Queue (${state.queue.length})`, ...TOPICS];
    for (const label of list) {
      const key = label.startsWith("Queue") ? "Study Queue" : label;
      const btn = h("button", {
        type: "button",
        className: `dt-pill${state.activeTopic === key ? " dt-active" : ""}`,
        textContent: label,
        on: {
          click: () => {
            state.activeTopic = key;
            renderFeedPills();
            renderFeedGrid();
          },
        },
      });
      feedEls.pills.appendChild(btn);
    }
  }

  function renderFeedGrid() {
    if (!feedEls.grid) return;
    clearEl(feedEls.grid);

    const queueIds = new Set(state.queue.map((q) => q.id));
    const q = state.search.trim().toLowerCase();
    const baseList = state.activeTopic === "Study Queue" ? state.queue : state.videos;
    const filteredRaw = baseList.filter((v) => {
      if (state.activeTopic !== "All" && state.activeTopic !== "Study Queue" && v.topic !== state.activeTopic) {
        return false;
      }
      if (!matchesLanguageFilter(v.title || "", v.channelName || "", state.settings.languageFilter || "all")) {
        return false;
      }
      if (!q) return true;
      return (
        (v.title || "").toLowerCase().includes(q) ||
        (v.channelName || "").toLowerCase().includes(q) ||
        (v.topic || "").toLowerCase().includes(q)
      );
    });

    const filtered =
      state.activeTopic !== "Study Queue" && (state.settings.feedOrder || "balanced") === "balanced"
        ? interleaveVideos(filteredRaw, 2)
        : filteredRaw;

    if (filtered.length === 0) {
      feedEls.grid.appendChild(
        h("div", {
          className: "dt-empty",
          textContent: state.activeTopic === "Study Queue"
            ? "Your study queue is empty — click + Queue on any lecture to save it here"
            : state.loadingFeed
              ? "Loading CS, AI/ML & research videos"
              : "No matching videos — try another track or refresh",
        })
      );
      return;
    }

    const frag = document.createDocumentFragment();
    for (const v of filtered) {
      const thumbUrl = safeThumbUrl(v.thumbnail, v.id);
      const isQueued = queueIds.has(v.id);
      const queueBtn = h("button", {
        type: "button",
        className: `dt-queue-btn${isQueued ? " dt-queued" : ""}`,
        textContent: isQueued ? "Queued" : "+ Queue",
        on: {
          click: (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleQueueVideo(v);
          },
        },
      });
      const card = h(
        "a",
        {
          className: "dt-card",
          href: safeWatchUrl(v.url, v.id),
        },
        h(
          "div",
          { className: "dt-thumb-wrap" },
          thumbUrl ? h("img", { className: "dt-thumb", src: thumbUrl, alt: "", loading: "lazy" }) : null
        ),
        h(
          "div",
          { className: "dt-card-body" },
          h(
            "div",
            { className: "dt-card-main" },
            h("div", { className: "dt-card-title", textContent: v.title }),
            h(
              "div",
              { className: "dt-card-sub" },
              h("span", { className: "dt-card-channel", textContent: v.channelName }),
              h(
                "span",
                { className: "dt-card-track" },
                h("span", { className: "dt-track-dot" }),
                v.topic
              )
            )
          ),
          h(
            "div",
            { className: "dt-card-aside" },
            h("span", { className: "dt-card-time", textContent: timeAgo(v.published) }),
            queueBtn
          )
        )
      );
      frag.appendChild(card);
    }
    feedEls.grid.appendChild(frag);
  }

  async function loadFeed(forceRefresh = false) {
    if (state.loadingFeed) return;
    state.loadingFeed = true;
    if (feedEls.refreshBtn) feedEls.refreshBtn.disabled = true;
    if (feedEls.statusLine) feedEls.statusLine.textContent = "Fetching latest CS, AI/ML & research uploads";
    renderFeedGrid();

    const res = await sendBg({
      type: "FETCH_RSS_FEED",
      channels: state.channels,
      hideShorts: state.settings.hideShorts,
      forceRefresh,
    });

    state.loadingFeed = false;
    if (feedEls.refreshBtn) feedEls.refreshBtn.disabled = false;

    if (!res?.ok) {
      if (feedEls.statusLine) {
        feedEls.statusLine.textContent = `Could not load feeds: ${res?.error || "Unknown error"}`;
      }
      renderFeedGrid();
      return;
    }

    state.videos = Array.isArray(res.videos) ? res.videos : [];
    state.updatedAt = res.updatedAt || Date.now();
    if (feedEls.statusLine) {
      const errNote = res.errors?.length ? ` · ${res.errors.length} channel(s) skipped` : "";
      const cacheNote = res.cached ? " · cached" : "";
      const orderNote = (state.settings.feedOrder || "balanced") === "balanced" ? " · balanced" : " · newest";
      feedEls.statusLine.textContent = `${state.videos.length} videos · ${state.channels.length} channels${orderNote}${cacheNote}${errNote}`;
    }
    renderFeedGrid();
  }

  // --- Endless-Scroll Open-YouTube Discovery Section (Native YouTube card UI) ---
  const DISCOVERY_WAVES = [
    { sp: "EgQIBBAB", label: "This month" },
    { sp: "EgQIBRAB", label: "This year" },
    { sp: "EgIQAQ%253D%253D", label: "Classics" },
  ];

  function shuffleArray(arr) {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function buildDiscoveryDeck() {
    const major = getMajorById(state.settings.major);
    const tracks = Array.isArray(state.settings.tracks) && state.settings.tracks.length
      ? state.settings.tracks
      : major.defaultTracks;

    // Shuffle within each track, then round-robin across tracks so every batch mixes topics
    const buckets = tracks
      .filter((t) => Array.isArray(TRACK_DISCOVERY_QUERIES[t]) && TRACK_DISCOVERY_QUERIES[t].length)
      .map((t) => shuffleArray(TRACK_DISCOVERY_QUERIES[t].map((q) => ({ topic: t, q }))));

    const base = [];
    let idx = 0;
    while (true) {
      let added = false;
      for (const b of buckets) {
        if (idx < b.length) {
          base.push(b[idx]);
          added = true;
        }
      }
      if (!added) break;
      idx++;
    }

    if (base.length === 0) {
      base.push(
        { topic: "CS & DSA", q: "building a compiler interpreter from scratch" },
        { topic: "CS & DSA", q: "operating system kernel memory allocator internals" },
        { topic: "CS & DSA", q: "database b-tree storage engine internals" },
        { topic: "CS & DSA", q: "distributed systems raft consensus explained" }
      );
    }

    // Repeat across 3 time waves so scrolling keeps revealing hundreds of unique videos
    const deck = [];
    for (const wave of DISCOVERY_WAVES) {
      const waveList = wave.sp === "EgQIBBAB" ? base : shuffleArray(base);
      for (const item of waveList) {
        deck.push({ topic: item.topic, q: item.q, sp: wave.sp, waveLabel: wave.label });
      }
    }
    state.discoverDeck = deck;
    state.discoverCursor = 0;
  }

  function createDiscoverCard(v) {
    const thumbUrl = safeThumbUrl(v.thumbnail, v.id);
    const avUrl = safeAvatarUrl(v.avatar);
    const initial = (v.channelName || "C").trim().slice(0, 1).toUpperCase();
    const metaParts = [v.viewsText, v.published].filter(Boolean).join(" · ");

    const hideBtn = h("button", {
      type: "button",
      className: "dt-yt-hide-ch",
      textContent: "\u00d7",
      title: `Hide ${v.channelName || "channel"}`,
      "aria-label": `Hide ${v.channelName || "channel"}`,
      on: {
        click: async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const norm = (v.channelName || "").trim().toLowerCase();
          if (!norm) return;
          state.blockedChannels.add(norm);
          await storageSet({ devtubeBlockedChannels: [...state.blockedChannels] });
          // Remove matching cards immediately from #dt-discover
          if (discoverEls.grid) {
            for (const card of [...discoverEls.grid.children]) {
              if (card.dataset && card.dataset.ch === norm) card.remove();
            }
          }
          scheduleScan();
        },
      },
    });

    const card = h(
      "a",
      {
        className: "dt-yt-card",
        href: safeWatchUrl(v.url, v.id),
        dataset: { ch: (v.channelName || "").trim().toLowerCase() },
        on: {
          click: () => {
            if (!v.id) return;
            state.watchedDiscoveryIds.add(v.id);
            const trimmed = [...state.watchedDiscoveryIds].slice(-500);
            state.watchedDiscoveryIds = new Set(trimmed);
            storageSet({ devtubeWatchedDiscoveryIds: trimmed });
          },
        },
      },
      h(
        "div",
        { className: "dt-yt-thumb-wrap" },
        thumbUrl ? h("img", { className: "dt-yt-thumb", src: thumbUrl, alt: "", loading: "lazy" }) : null,
        v.duration ? h("span", { className: "dt-yt-dur", textContent: v.duration }) : null,
        hideBtn
      ),
      h(
        "div",
        { className: "dt-yt-row" },
        avUrl
          ? h("img", { className: "dt-yt-av", src: avUrl, alt: "", loading: "lazy" })
          : h("div", { className: "dt-yt-av dt-yt-av-fallback", textContent: initial }),
        h(
          "div",
          { className: "dt-yt-meta" },
          h("div", { className: "dt-yt-title", textContent: v.title }),
          h("div", { className: "dt-yt-channel", textContent: v.channelName }),
          metaParts ? h("div", { className: "dt-yt-stats", textContent: metaParts }) : null
        )
      )
    );
    return card;
  }

  function updateDiscoverFooter(message) {
    if (!discoverEls.footerStatus || !discoverEls.loadMoreBtn) return;
    if (message) {
      discoverEls.footerStatus.textContent = message;
    } else if (state.loadingDiscover) {
      discoverEls.footerStatus.textContent = "Loading more CS & engineering videos...";
    } else if (state.discoverCursor >= state.discoverDeck.length && state.discoverDeck.length > 0) {
      discoverEls.footerStatus.textContent = `${state.discoverVideos.length} videos loaded — click Refresh picks for a new shuffle`;
    } else {
      discoverEls.footerStatus.textContent = `${state.discoverVideos.length} videos · Scroll for more`;
    }
    discoverEls.loadMoreBtn.disabled = state.loadingDiscover;
    discoverEls.loadMoreBtn.classList.toggle(
      "dt-hidden",
      state.discoverDeck.length > 0 && state.discoverCursor >= state.discoverDeck.length
    );
  }

  function attachDiscoverObserver() {
    if (discoverObserver || typeof IntersectionObserver !== "function" || !discoverEls.sentinel) return;
    discoverObserver = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        if (!state.settings.enabled || !isHomePage() || state.settings.homeMode !== "filtered") return;
        if (state.loadingDiscover || state.discoverCursor >= state.discoverDeck.length) return;
        loadMoreDiscovery(false);
      },
      { rootMargin: "600px 0px" }
    );
    discoverObserver.observe(discoverEls.sentinel);
  }

  function buildDiscoverRoot() {
    if (discoverRoot && discoverRoot.isConnected) return discoverRoot;
    const sub = h("span", { className: "dt-discover-sub", textContent: "" });
    const autoRefreshLabel = h("span", { textContent: "Auto refresh: Off" });
    const autoRefreshBtn = h(
      "button",
      {
        type: "button",
        className: "dt-btn dt-auto-btn",
        title: "Automatically shuffle fresh CS & engineering picks on each Home visit and every 10 minutes at top of page",
        "aria-pressed": "false",
        on: {
          click: () => {
            const next = !Boolean(state.settings.autoRefreshPicks);
            updateSettings({ autoRefreshPicks: next });
            if (next && isHomePage() && state.settings.homeMode === "filtered") {
              resetDiscovery();
            }
          },
        },
      },
      h("span", { className: "dt-auto-dot" }),
      autoRefreshLabel
    );
    const refreshBtn = h("button", {
      type: "button",
      className: "dt-btn",
      textContent: "Refresh picks",
      on: { click: () => resetDiscovery() },
    });
    const grid = h("div", { className: "dt-yt-grid" });
    const footerStatus = h("span", { className: "dt-discover-footer-text", textContent: "" });
    const loadMoreBtn = h("button", {
      type: "button",
      className: "dt-btn",
      textContent: "Load more",
      on: { click: () => loadMoreDiscovery(false) },
    });
    const sentinel = h("div", { className: "dt-discover-sentinel", "aria-hidden": "true" });
    const footer = h("div", { className: "dt-discover-footer" }, footerStatus, loadMoreBtn, sentinel);

    discoverRoot = h(
      "section",
      { id: "dt-discover", dataset: { theme: getActiveColorTheme() } },
      h(
        "div",
        { className: "dt-discover-head" },
        h(
          "div",
          { className: "dt-discover-title-wrap" },
          h("span", { className: "dt-discover-title", textContent: "Fresh across YouTube" }),
          sub
        ),
        h("div", { className: "dt-discover-actions" }, autoRefreshBtn, refreshBtn)
      ),
      grid,
      footer
    );
    discoverEls = { sub, autoRefreshBtn, autoRefreshLabel, refreshBtn, grid, footerStatus, loadMoreBtn, sentinel };
    attachDiscoverObserver();
    return discoverRoot;
  }

  function safeAvatarUrl(raw) {
    if (typeof raw !== "string") return "";
    if (raw.startsWith("https://yt3.ggpht.com/") || raw.startsWith("https://yt3.googleusercontent.com/")) {
      return raw;
    }
    return "";
  }

  function renderDiscoveryHeader() {
    if (!discoverRoot || !discoverEls.sub) return;
    discoverRoot.dataset.theme = getActiveColorTheme();
    const major = getMajorById(state.settings.major);
    const tracks = Array.isArray(state.settings.tracks) && state.settings.tracks.length
      ? state.settings.tracks
      : major.defaultTracks;
    discoverEls.sub.textContent = `${tracks.join(" · ")} · 64+ sub-topics`;
    if (discoverEls.autoRefreshBtn && discoverEls.autoRefreshLabel) {
      const autoOn = Boolean(state.settings.autoRefreshPicks);
      discoverEls.autoRefreshBtn.classList.toggle("dt-active", autoOn);
      discoverEls.autoRefreshBtn.setAttribute("aria-pressed", autoOn ? "true" : "false");
      discoverEls.autoRefreshLabel.textContent = autoOn ? "Auto refresh: On" : "Auto refresh: Off";
    }
  }

  function renderDiscoveryGrid() {
    if (!discoverRoot || !discoverEls.grid) return;
    renderDiscoveryHeader();
    if (state.discoverVideos.length > 0 && discoverEls.grid.children.length === 0) {
      const frag = document.createDocumentFragment();
      for (const v of state.discoverVideos) frag.appendChild(createDiscoverCard(v));
      discoverEls.grid.appendChild(frag);
    } else if (state.discoverVideos.length === 0 && discoverEls.grid.children.length === 0) {
      discoverEls.grid.appendChild(
        h("div", {
          className: "dt-discover-empty",
          textContent: state.loadingDiscover
            ? "Finding diverse CS, AI & engineering videos across YouTube..."
            : "Click Refresh picks to discover new videos across YouTube",
        })
      );
    }
    updateDiscoverFooter();
  }

  function appendDiscoveryCards(newVideos) {
    if (!discoverEls.grid || newVideos.length === 0) return;
    // Remove placeholder node if present
    for (const child of [...discoverEls.grid.children]) {
      if (child.classList && child.classList.contains("dt-discover-empty")) {
        child.remove();
      }
    }
    const frag = document.createDocumentFragment();
    for (const v of newVideos) frag.appendChild(createDiscoverCard(v));
    discoverEls.grid.appendChild(frag);
  }

  function resetDiscovery() {
    state.discoverVideos = [];
    state.discoverSeenIds = new Set();
    state.discoverDeck = [];
    state.discoverCursor = 0;
    state.discoverRetries = 0;
    if (discoverEls.grid) clearEl(discoverEls.grid);
    loadMoreDiscovery(true);
  }

  async function loadMoreDiscovery(forceRefresh = false) {
    if (state.loadingDiscover) return;
    if (state.discoverDeck.length === 0) buildDiscoveryDeck();
    if (state.discoverCursor >= state.discoverDeck.length) {
      updateDiscoverFooter();
      return;
    }

    const batchSize = state.discoverVideos.length === 0 ? 4 : 3;
    const waveSp = state.discoverDeck[state.discoverCursor].sp;
    const batch = [];
    while (batch.length < batchSize && state.discoverCursor < state.discoverDeck.length) {
      const next = state.discoverDeck[state.discoverCursor];
      if (batch.length > 0 && next.sp !== waveSp) break;
      batch.push({ topic: next.topic, q: next.q });
      state.discoverCursor++;
    }

    state.loadingDiscover = true;
    if (discoverEls.refreshBtn) discoverEls.refreshBtn.disabled = true;
    renderDiscoveryHeader();
    if (state.discoverVideos.length === 0) renderDiscoveryGrid();
    updateDiscoverFooter();

    const res = await sendBg({
      type: "FETCH_YT_DISCOVERY",
      queries: batch,
      sp: waveSp,
      excludeIds: [...state.discoverSeenIds],
      forceRefresh,
    });

    state.loadingDiscover = false;
    if (discoverEls.refreshBtn) discoverEls.refreshBtn.disabled = false;

    const major = getMajorById(state.settings.major);
    const tracks = Array.isArray(state.settings.tracks) && state.settings.tracks.length
      ? state.settings.tracks
      : major.defaultTracks;

    const added = [];
    if (res?.ok && Array.isArray(res.videos)) {
      for (const v of res.videos) {
        if (!v?.id || state.discoverSeenIds.has(v.id) || state.watchedDiscoveryIds.has(v.id)) continue;
        const check = scoreVideoLocal({
          title: v.title || "",
          channel: v.channelName || "",
          isShort: false,
          isMix: false,
          whitelistedNames: new Set(),
          blockedChannels: state.blockedChannels,
          activeTracks: tracks,
          languageFilter: state.settings.languageFilter || "all",
          customBlockWords: state.settings.customBlockWords,
          customAllowWords: state.settings.customAllowWords,
        });
        if (check.decision === "block") continue;
        state.discoverSeenIds.add(v.id);
        state.discoverVideos.push(v);
        added.push(v);
      }
    }

    if (added.length > 0) {
      state.discoverRetries = 0;
      appendDiscoveryCards(added);
      positionDiscoverSection();
    } else if (state.discoverVideos.length === 0) {
      renderDiscoveryGrid();
    }

    updateDiscoverFooter();

    // Auto-advance up to 2 times if a wave batch yielded very few new videos
    if (added.length < 4 && state.discoverCursor < state.discoverDeck.length && state.discoverRetries < 2) {
      state.discoverRetries++;
      loadMoreDiscovery(false);
    }
  }

  function positionDiscoverSection() {
    if (!discoverRoot || !discoverRoot.isConnected) return;
    const grid = document.querySelector('ytd-browse[page-subtype="home"] ytd-rich-grid-renderer');
    const contents = grid ? grid.querySelector("#contents") : null;
    if (!contents || !contents.parentNode) return;
    const nativeCards = contents.querySelectorAll("ytd-rich-item-renderer");
    const visibleNative = [...nativeCards].filter((c) => !c.classList.contains("dt-blocked-card")).length;
    if (visibleNative < 4 && ribbonRoot && ribbonRoot.parentNode === contents.parentNode) {
      // Put Fresh Picks directly under #dt-ribbon so Home never looks blank!
      if (discoverRoot.nextSibling !== contents) {
        contents.parentNode.insertBefore(discoverRoot, contents);
      }
    } else if (contents.nextSibling !== discoverRoot) {
      contents.parentNode.insertBefore(discoverRoot, contents.nextSibling);
    }
  }

  function filterHomeChips() {
    if (!NON_TECH_CHIP_RE) return;
    const chips = document.querySelectorAll('ytd-browse[page-subtype="home"] yt-chip-cloud-chip-renderer');
    for (const chip of chips) {
      const label = (chip.textContent || "").replace(/\s+/g, " ").trim();
      if (!label || label.toLowerCase() === "all") continue;
      if (NON_TECH_CHIP_RE.test(label)) {
        chip.classList.add("dt-blocked-card");
      }
    }
  }

  function mountStudyPlan() {
    if (!window.DevTubeStudyPlan) return;
    const host =
      document.querySelector('ytd-browse[page-subtype="home"]') ||
      document.querySelector("#page-manager");
    if (!host) return;
    if (studyRoot && studyRoot.isConnected) studyRoot.remove();
    const pomo = createPomoWidget();
    studyPomoEl = pomo;
    applyTimerToWidget(pomo);
    studyRoot = window.DevTubeStudyPlan.buildStudyPlanPage({
      state,
      h,
      clearEl,
      svgIcon,
      pomoWidget: pomo,
      onModeChange: (homeMode) => updateSettings({ homeMode }),
      onThemeChange: (colorTheme) => updateSettings({ colorTheme }),
      onSavePlans: async (nextPlans) => {
        state.studyPlans = nextPlans;
        await storageSet({ devtubeStudyPlans: nextPlans });
        mountStudyPlan();
      },
      onSpeedChange: (autoRate) => {
        lastSpeedVideoId = "";
        updateSettings({ studyPlaybackRate: autoRate });
      },
      onStartSprint: async () => {
        state.timer = { mode: "focus", running: true, endAt: Date.now() + FOCUS_SEC * 1000, remainingSec: FOCUS_SEC };
        await saveTimer();
        renderTimers();
      },
      onImportQueue: async () => {
        if (!state.queue.length) return;
        const imported = {
          id: `course_q_${Date.now().toString(36)}`,
          title: "Imported Study Queue",
          deadline: "",
          topics: state.queue.map((q, i) => ({
            id: `tq_${i}_${q.id || Date.now()}`,
            title: q.title || "Lecture",
            minutes: 30,
            url: q.url || "",
            done: false,
          })),
        };
        state.studyPlans = [imported, ...state.studyPlans];
        await storageSet({ devtubeStudyPlans: state.studyPlans });
        mountStudyPlan();
      },
      onImportPlaylist: async (rawUrl, deadline) => {
        const res = await sendBg({ type: "FETCH_PLAYLIST_ITEMS", input: rawUrl });
        if (!res?.ok || !Array.isArray(res.topics) || !res.topics.length) {
          return { ok: false, error: res?.error || "Could not import playlist" };
        }
        const newCourse = {
          id: `course_pl_${Date.now().toString(36)}`,
          title: res.title || "Imported Playlist",
          deadline: deadline || "",
          topics: res.topics,
        };
        state.studyPlans = [newCourse, ...state.studyPlans];
        await storageSet({ devtubeStudyPlans: state.studyPlans });
        mountStudyPlan();
        return { ok: true, count: res.topics.length };
      },
      onOpenCatalog: () => openCatalogModal("Suggested for You"),
      watchStats: state.watchStats,
      wellbeingRange: state.wellbeingRange,
      blockedToday: state.sessionBlocked,
      onWellbeingRangeChange: (nextRange) => {
        state.wellbeingRange = nextRange;
        mountStudyPlan();
      },
      onResetWatchToday: async () => {
        if (!window.DevTubeWellbeing) return;
        state.watchStats = window.DevTubeWellbeing.resetDayStats(state.watchStats);
        await storageSet({ devtubeWatchStats: state.watchStats });
        renderRibbonState();
        mountStudyPlan();
      },
      onReclassifyVideo: async (videoId, newCat) => {
        if (!window.DevTubeWellbeing) return;
        state.watchStats = window.DevTubeWellbeing.reclassifyVideo(state.watchStats, videoId, newCat);
        await storageSet({ devtubeWatchStats: state.watchStats });
        renderRibbonState();
        mountStudyPlan();
      },
    });
    host.prepend(studyRoot);
    syncTopClearance(studyRoot);
  }

  function syncFeedMount() {
    const on = state.settings.enabled && isHomePage();
    if (!on) {
      if (feedRoot && feedRoot.isConnected) feedRoot.remove();
      if (studyRoot && studyRoot.isConnected) studyRoot.remove();
      if (ribbonRoot && ribbonRoot.isConnected) ribbonRoot.remove();
      if (discoverRoot && discoverRoot.isConnected) discoverRoot.remove();
      return;
    }

    if (isBreakActive()) {
      if (feedRoot && feedRoot.isConnected) feedRoot.remove();
      if (studyRoot && studyRoot.isConnected) studyRoot.remove();
      if (discoverRoot && discoverRoot.isConnected) discoverRoot.remove();
      const grid = document.querySelector('ytd-browse[page-subtype="home"] ytd-rich-grid-renderer');
      const contents = grid ? grid.querySelector("#contents") : null;
      const ribbon = buildRibbonRoot();
      if (contents && contents.parentNode) {
        if (!ribbon.isConnected || ribbon.parentNode !== contents.parentNode) {
          contents.parentNode.insertBefore(ribbon, contents);
        }
      } else {
        const host =
          document.querySelector('ytd-browse[page-subtype="home"]') ||
          document.querySelector("#page-manager");
        if (host && (!ribbon.isConnected || ribbon.parentNode !== host)) {
          host.prepend(ribbon);
        }
      }
      renderRibbonState();
      return;
    }

    if (state.settings.homeMode === "study") {
      if (feedRoot && feedRoot.isConnected) feedRoot.remove();
      if (ribbonRoot && ribbonRoot.isConnected) ribbonRoot.remove();
      if (discoverRoot && discoverRoot.isConnected) discoverRoot.remove();
      mountStudyPlan();
      return;
    }

    if (studyRoot && studyRoot.isConnected) studyRoot.remove();

    if (state.settings.homeMode === "research") {
      if (ribbonRoot && ribbonRoot.isConnected) ribbonRoot.remove();
      if (discoverRoot && discoverRoot.isConnected) discoverRoot.remove();
      const host =
        document.querySelector('ytd-browse[page-subtype="home"]') ||
        document.querySelector("#page-manager");
      if (!host) return;
      const root = buildFeedRoot();
      if (!root.isConnected || root.parentNode !== host) {
        host.prepend(root);
      }
      syncTopClearance();
      renderFeedHeaderState();
      renderFeedPills();
      if (state.videos.length === 0 && !state.loadingFeed) {
        loadFeed(false);
      } else {
        renderFeedGrid();
      }
      return;
    }

    // Default: Original YouTube UI with slim #dt-ribbon + native-styled Live Discovery
    if (feedRoot && feedRoot.isConnected) feedRoot.remove();
    const grid = document.querySelector('ytd-browse[page-subtype="home"] ytd-rich-grid-renderer');
    const contents = grid ? grid.querySelector("#contents") : null;
    const ribbon = buildRibbonRoot();
    const discover = buildDiscoverRoot();
    if (contents && contents.parentNode) {
      if (!ribbon.isConnected || ribbon.parentNode !== contents.parentNode) {
        contents.parentNode.insertBefore(ribbon, contents);
      }
      if (!discover.isConnected || discover.parentNode !== contents.parentNode) {
        contents.parentNode.insertBefore(discover, contents.nextSibling);
      }
      positionDiscoverSection();
    } else {
      const host =
        document.querySelector('ytd-browse[page-subtype="home"]') ||
        document.querySelector("#page-manager");
      if (!host) return;
      if (!ribbon.isConnected || ribbon.parentNode !== host) {
        host.prepend(ribbon);
      }
      if (!discover.isConnected || discover.parentNode !== host) {
        host.appendChild(discover);
      }
    }
    renderRibbonState();
    if (state.discoverVideos.length === 0 && !state.loadingDiscover) {
      loadMoreDiscovery(Boolean(state.settings.autoRefreshPicks));
    } else {
      renderDiscoveryGrid();
    }
  }

  // --- Real-Time Suggestion Blocker ---
  function extractVideoInfo(card) {
    const link =
      card.querySelector("a#thumbnail[href], a#video-title-link[href], a#video-title[href], a.yt-lockup-metadata-view-model__title[href], a[href*='/watch?v='], a[href*='/shorts/']");
    const href = link?.getAttribute("href") || "";
    const isShort = /\/shorts\//i.test(href) || card.tagName.toLowerCase().includes("shorts");
    const isMix = /start_radio=1/i.test(href) || card.tagName.toLowerCase().includes("radio");

    let id = "";
    const vMatch = href.match(/[?&]v=([A-Za-z0-9_-]{6,20})/);
    const sMatch = href.match(/\/shorts\/([A-Za-z0-9_-]{6,20})/);
    if (vMatch) id = vMatch[1];
    else if (sMatch) id = sMatch[1];

    const titleEl = card.querySelector(
      "#video-title, #video-title-link, .yt-lockup-metadata-view-model__title, h3 a, h3 span"
    );
    const channelEl = card.querySelector(
      "ytd-channel-name #text, ytd-channel-name a, .yt-content-metadata-view-model__metadata-text, #channel-name"
    );
    const durEl = card.querySelector(
      "ytd-thumbnail-overlay-time-status-renderer span, badge-shape .badge-shape-wiz__text, .yt-badge-shape__text"
    );

    const title = (titleEl?.textContent || link?.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    const channel = (channelEl?.textContent || "").replace(/\s+/g, " ").trim();
    const durText = (durEl?.textContent || "").trim();
    const durationSec = parseDurationSeconds(durText);
    const hasArtistBadge = Boolean(
      card.querySelector('[aria-label="Official Artist Channel"], [badge-style-type="BADGE_STYLE_TYPE_VERIFIED_ARTIST"]')
    );
    const hasMusicNoteBadge =
      /[♪♫]/.test(durText) ||
      Boolean(
        card.querySelector(
          "ytd-thumbnail-overlay-time-status-renderer .yt-icon, ytd-thumbnail-overlay-time-status-renderer svg, badge-shape .yt-badge-shape__icon, yt-badge-view-model .yt-badge-shape__icon"
        ) && /\d+:\d{2}/.test(durText)
      );
    const isMusic = hasArtistBadge || hasMusicNoteBadge || /\s-\sTopic$/i.test(channel);
    return { id, title, channel, isShort, isMix, isMusic, durationSec };
  }

  function markBlocked(card, id) {
    if (card.classList.contains("dt-blocked-card")) return;
    card.classList.remove("dt-checking-card");
    card.classList.add("dt-blocked-card");
    const key = id || card.textContent.slice(0, 40);
    if (key && !state.blockedIds.has(key)) {
      state.blockedIds.add(key);
      state.sessionBlocked = state.blockedIds.size;
      renderFeedHeaderState();
      renderRibbonState();
    }
  }

  function markAllowed(card) {
    card.classList.remove("dt-checking-card");
    card.classList.remove("dt-blocked-card");
  }

  function queueAiCheck(info, card) {
    if (!info.id) return;
    let entry = state.aiPending.get(info.id);
    if (!entry) {
      entry = { id: info.id, title: info.title, channel: info.channel, cards: new Set() };
      state.aiPending.set(info.id, entry);
    }
    entry.cards.add(card);
    card.classList.add("dt-checking-card");

    if (aiTimer) clearTimeout(aiTimer);
    aiTimer = setTimeout(flushAiQueue, 350);
  }

  async function flushAiQueue() {
    if (state.aiPending.size === 0) return;
    const batch = [...state.aiPending.values()];
    state.aiPending.clear();

    const major = getMajorById(state.settings.major);
    const res = await sendBg({
      type: "AI_CLASSIFY_VIDEOS",
      items: batch.map((b) => ({ id: b.id, title: b.title, channel: b.channel })),
      profile: {
        major: major.id,
        majorLabel: major.label,
        tracks: Array.isArray(state.settings.tracks) && state.settings.tracks.length ? state.settings.tracks : major.defaultTracks,
      },
    });

    for (const item of batch) {
      const verdict = res?.verdicts?.[item.id];
      if (verdict) {
        state.verdictMap.set(item.id, verdict);
        for (const card of item.cards) {
          if (verdict.allow) markAllowed(card);
          else markBlocked(card, item.id);
        }
      } else {
        // If AI key missing or failed, fall back cleanly to strictMode setting
        for (const card of item.cards) {
          if (state.settings.strictMode) markBlocked(card, item.id);
          else markAllowed(card);
        }
      }
    }
  }

  function scanSuggestions() {
    if (!isFilteringActive() || !state.settings.filterSuggestions) return;
    // Never filter explicit user search results (Shorts are still hidden via CSS)
    if (isSearchPage()) return;
    // In Research Feed or Study Plan mode on Home, YouTube's grid is already hidden
    if (isHomePage() && (state.settings.homeMode === "research" || state.settings.homeMode === "study")) return;

    const selectors = isWatchPage()
      ? "ytd-compact-video-renderer, yt-lockup-view-model"
      : "ytd-rich-item-renderer, ytd-video-renderer";

    const cards = document.querySelectorAll(selectors);
    const whitelisted = getWhitelistedNames();

    if (isHomePage() && state.settings.homeMode === "filtered") {
      filterHomeChips();
    }

    for (const card of cards) {
      if (card.closest("#dt-feed-root") || card.closest("#dt-ribbon") || card.closest("#dt-discover")) continue;
      const info = extractVideoInfo(card);
      if (!info.title && !info.isShort && !info.isMix) continue;

      if (info.id && state.verdictMap.has(info.id)) {
        const cached = state.verdictMap.get(info.id);
        if (cached.allow) markAllowed(card);
        else markBlocked(card, info.id);
        continue;
      }

      const local = scoreVideoLocal({
        title: info.title,
        channel: info.channel,
        isShort: info.isShort && state.settings.hideShorts,
        isMix: info.isMix && state.settings.hideMixes,
        isMusic: info.isMusic && (state.settings.hideMixes || state.settings.strictMode),
        durationSec: info.durationSec,
        whitelistedNames: whitelisted,
        blockedChannels: state.blockedChannels,
        activeTracks: state.settings.tracks,
        languageFilter: state.settings.languageFilter || "all",
        minDurationMin: state.settings.minDurationMin,
        customBlockWords: state.settings.customBlockWords,
        customAllowWords: state.settings.customAllowWords,
      });

      if (local.decision === "block") {
        markBlocked(card, info.id);
      } else if (local.decision === "allow") {
        markAllowed(card);
      } else if (state.settings.aiEnabled && info.id) {
        queueAiCheck(info, card);
      } else if (state.settings.strictMode) {
        markBlocked(card, info.id);
      } else {
        markAllowed(card);
      }
    }

    // Keep Fresh Picks right below #dt-ribbon whenever native Home has < 4 clean videos
    if (isHomePage() && state.settings.homeMode === "filtered") {
      positionDiscoverSection();
      const visible = [...cards].filter((c) => !c.classList.contains("dt-blocked-card")).length;
      if (cards.length > 0 && visible < 6 && typeof window.dispatchEvent === "function") {
        try {
          window.dispatchEvent(new Event("scroll"));
        } catch {}
      }
    }
  }

  function clearBlockedMarks() {
    for (const el of document.querySelectorAll(".dt-blocked-card, .dt-checking-card")) {
      el.classList.remove("dt-blocked-card", "dt-checking-card");
    }
  }

  function scheduleScan() {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(scanSuggestions, 220);
  }

  async function updateSettings(patch) {
    const tracksChanged = "tracks" in patch || "major" in patch;
    const langChanged = "languageFilter" in patch;
    state.settings = { ...state.settings, ...patch };
    await storageSet({ devtubeSettings: state.settings });
    if (tracksChanged || langChanged) {
      state.discoverVideos = [];
      state.discoverSeenIds = new Set();
      state.discoverDeck = [];
      state.discoverCursor = 0;
      if (discoverEls.grid) clearEl(discoverEls.grid);
    }
    if (langChanged) {
      clearBlockedMarks();
    }
    applyAll();
  }

  // --- Watch-Page Study Companion (Mark Done + Timestamped Notes) ---
  function getCurrentWatchVideoId() {
    if (!isWatchPage()) return "";
    const m = (location.search || "").match(/[?&]v=([A-Za-z0-9_-]{6,20})/);
    return m ? m[1] : "";
  }

  function findMatchedStudyTopic(videoId) {
    if (!videoId || !Array.isArray(state.studyPlans)) return null;
    for (const course of state.studyPlans) {
      for (const topic of course.topics || []) {
        if (topic.url && topic.url.includes(`v=${videoId}`)) {
          return { course, topic };
        }
      }
    }
    return null;
  }

  function formatTimestamp(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    return hrs > 0
      ? `${hrs}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`
      : `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }

  function syncWatchStudyCompanion() {
    const vid = getCurrentWatchVideoId();
    const match = isFilteringActive() && vid && state.watchStudyDismissedFor !== vid
      ? findMatchedStudyTopic(vid)
      : null;

    if (!match || !document.body) {
      if (watchStudyEl && watchStudyEl.isConnected) watchStudyEl.remove();
      return;
    }

    const { course, topic } = match;
    if (watchStudyEl && watchStudyEl.isConnected) watchStudyEl.remove();

    const noteInput = h("input", {
      type: "text",
      className: "dt-input dt-ws-input",
      placeholder: "Save note at current timestamp",
    });

    const addNote = async () => {
      const text = noteInput.value.trim();
      if (!text) return;
      const video = document.querySelector("video.html5-main-video");
      const timeSec = Math.floor(video?.currentTime || 0);
      const timeLabel = formatTimestamp(timeSec);
      const nextPlans = state.studyPlans.map((c) =>
        c.id !== course.id
          ? c
          : {
              ...c,
              topics: c.topics.map((t) =>
                t.id !== topic.id
                  ? t
                  : { ...t, notes: [...(Array.isArray(t.notes) ? t.notes : []), { timeSec, timeLabel, text }] }
              ),
            }
      );
      state.studyPlans = nextPlans;
      await storageSet({ devtubeStudyPlans: nextPlans });
      syncWatchStudyCompanion();
    };

    const doneBtn = h("button", {
      type: "button",
      className: `dt-btn${topic.done ? " dt-ws-done" : " dt-btn-primary"}`,
      textContent: topic.done ? "Done \u2713" : "Mark done",
      on: {
        click: async () => {
          const nextPlans = state.studyPlans.map((c) =>
            c.id !== course.id
              ? c
              : {
                  ...c,
                  topics: c.topics.map((t) => (t.id === topic.id ? { ...t, done: !t.done } : t)),
                }
          );
          state.studyPlans = nextPlans;
          await storageSet({ devtubeStudyPlans: nextPlans });
          syncWatchStudyCompanion();
        },
      },
    });

    const notes = Array.isArray(topic.notes) ? topic.notes.slice(-4) : [];
    const chips = notes.length > 0
      ? h(
          "div",
          { className: "dt-ws-chips" },
          ...notes.map((n) =>
            h("button", {
              type: "button",
              className: "dt-ws-chip",
              title: n.text || "",
              textContent: `${n.timeLabel || formatTimestamp(n.timeSec)}`,
              on: {
                click: () => {
                  const v = document.querySelector("video.html5-main-video");
                  if (v && Number.isFinite(n.timeSec)) v.currentTime = n.timeSec;
                },
              },
            })
          )
        )
      : null;

    watchStudyEl = h(
      "aside",
      { id: "dt-watch-study", dataset: { theme: getActiveColorTheme() } },
      h(
        "div",
        { className: "dt-ws-head" },
        h(
          "div",
          { className: "dt-ws-titles" },
          h("div", { className: "dt-ws-course", textContent: course.title }),
          h("div", { className: "dt-ws-topic", textContent: topic.title })
        ),
        h(
          "div",
          { className: "dt-ws-head-btns" },
          doneBtn,
          h("button", {
            type: "button",
            className: "dt-study-rm",
            textContent: "\u00d7",
            title: "Hide for this video",
            on: {
              click: () => {
                state.watchStudyDismissedFor = vid;
                if (watchStudyEl) watchStudyEl.remove();
              },
            },
          })
        )
      ),
      h(
        "div",
        { className: "dt-ws-note-row" },
        noteInput,
        h("button", { type: "button", className: "dt-btn", textContent: "+ Note", on: { click: addNote } })
      ),
      chips
    );

    document.body.appendChild(watchStudyEl);
  }

  function applyAll() {
    guardShortsUrl();
    applyHtmlClasses();
    syncFeedMount();
    renderTimers();
    disableWatchAutoplay();
    applyStudyPlaybackSpeed();
    syncWatchStudyCompanion();
    if (!isFilteringActive() || !state.settings.filterSuggestions) {
      clearBlockedMarks();
    } else {
      scheduleScan();
    }
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver(() => {
      scheduleScan();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  async function init() {
    const stored = await storageGet([
      "devtubeSettings",
      "devtubeChannels",
      "devtubeQueue",
      "devtubeStudyPlans",
      "devtubeWatchStats",
      "devtubeBlockedChannels",
      "devtubeWatchedDiscoveryIds",
      "devtubeTimer",
      "devtubeBreak",
      "devtubeSubscribedIds",
      "devtubeSubPromptDismissed",
    ]);
    if (stored.devtubeSettings && typeof stored.devtubeSettings === "object") {
      state.settings = { ...DEFAULT_SETTINGS, ...stored.devtubeSettings };
      // One-time v1.5.0 migration: Original YouTube UI + Tech-only strict filter + Live Discovery
      if ((stored.devtubeSettings.schemaVersion || 1) < 3) {
        state.settings.schemaVersion = 3;
        state.settings.homeMode = "filtered";
        state.settings.strictMode = true;
        await storageSet({ devtubeSettings: state.settings });
      }
    } else {
      await storageSet({ devtubeSettings: state.settings });
    }

    if (Array.isArray(stored.devtubeChannels) && stored.devtubeChannels.length > 0) {
      state.channels = stored.devtubeChannels;
    } else {
      state.channels = [...STARTER_CHANNELS];
      await storageSet({ devtubeChannels: state.channels });
    }

    if (Array.isArray(stored.devtubeQueue)) {
      state.queue = stored.devtubeQueue;
    }
    if (Array.isArray(stored.devtubeStudyPlans)) {
      state.studyPlans = stored.devtubeStudyPlans;
    }
    if (stored.devtubeWatchStats && typeof stored.devtubeWatchStats === "object") {
      state.watchStats = stored.devtubeWatchStats;
    }
    if (Array.isArray(stored.devtubeBlockedChannels)) {
      state.blockedChannels = new Set(stored.devtubeBlockedChannels);
    }
    if (Array.isArray(stored.devtubeWatchedDiscoveryIds)) {
      state.watchedDiscoveryIds = new Set(stored.devtubeWatchedDiscoveryIds);
    }
    if (stored.devtubeTimer && typeof stored.devtubeTimer === "object") {
      state.timer = { ...state.timer, ...stored.devtubeTimer };
    }
    if (stored.devtubeBreak && typeof stored.devtubeBreak === "object") {
      if (isBreakActive(stored.devtubeBreak)) {
        state.breakMode = stored.devtubeBreak;
      } else {
        state.breakMode = { active: false, endAt: 0, durationMin: 0 };
        if (stored.devtubeBreak.active) {
          await storageSet({ devtubeBreak: state.breakMode });
        }
      }
    }
    if (Array.isArray(stored.devtubeSubscribedIds)) {
      state.subscribedIds = new Set(stored.devtubeSubscribedIds);
    }
    state.subPromptDismissed = Boolean(stored.devtubeSubPromptDismissed);

    ensureCatalogLoaded();
    applyAll();
    startObserver();
    registerInterval(renderTimers, 1000);
    registerInterval(tickWatchTime, 5000);
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (state.wellbeingOpen) closeWellbeingModal();
        if (state.breakMenuOpen) {
          state.breakMenuOpen = false;
          renderRibbonState();
        }
      }
    });
    document.addEventListener("click", (e) => {
      if (state.breakMenuOpen && ribbonRoot && !ribbonRoot.contains(e.target)) {
        state.breakMenuOpen = false;
        renderRibbonState();
      }
    });
    registerInterval(() => {
      if (
        isFilteringActive() &&
        state.settings.autoRefreshPicks &&
        isHomePage() &&
        state.settings.homeMode === "filtered" &&
        !state.loadingDiscover &&
        document.visibilityState === "visible" &&
        (window.scrollY || 0) < 160
      ) {
        resetDiscovery();
      }
    }, AUTO_REFRESH_MS);
    window.addEventListener("resize", syncTopClearance);
    LOG("Loaded v2.2.0 (Take a Break 5/10/25m, Watch Wellbeing ring, playlist importer, timestamp notes)");
  }

  // --- Live DOM Channel Subscriber (runs inside single background worker tab) ---
  function findChannelSubscribeButton() {
    const containers = document.querySelectorAll(
      'ytd-browse[page-subtype="channels"], yt-page-header-view-model, ytd-c4-tabbed-header-renderer, #channel-header, #page-header'
    );
    const scope = containers.length ? containers : [document];
    for (const root of scope) {
      const btns = root.querySelectorAll(
        'yt-subscribe-button-view-model button, ytd-subscribe-button-renderer button, button[aria-label*="Subscribe"], button[aria-label*="Unsubscribe"]'
      );
      for (const btn of btns) {
        if (btn.closest && btn.closest("[hidden]")) continue;
        const aria = (btn.getAttribute("aria-label") || "").trim();
        const text = (btn.textContent || "").replace(/\s+/g, " ").trim();
        if (/^unsubscribe\b/i.test(aria) || /^subscribed$/i.test(text)) {
          return { btn, state: "already_subscribed" };
        }
        if (/^subscribe\b/i.test(aria) || /^subscribe$/i.test(text)) {
          return { btn, state: "can_subscribe" };
        }
      }
    }
    return null;
  }

  async function handleDoSubscribeChannel(expectedChannelId) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let found = null;
    for (let i = 0; i < 70; i++) {
      // Guard against stale-tab race during pipelined navigation
      if (expectedChannelId && !location.pathname.includes(expectedChannelId)) {
        await wait(120);
        continue;
      }
      found = findChannelSubscribeButton();
      if (found) break;
      await wait(120);
    }
    if (expectedChannelId && !location.pathname.includes(expectedChannelId)) {
      return { ok: false, reason: "Channel URL did not finish navigating" };
    }
    if (!found) {
      return { ok: false, reason: "Subscribe button not found" };
    }
    if (found.state === "already_subscribed") {
      return { ok: true, status: "already_subscribed" };
    }
    found.btn.click();
    for (let i = 0; i < 30; i++) {
      await wait(150);
      const after = findChannelSubscribeButton();
      if (after && after.state === "already_subscribed") {
        return { ok: true, status: "subscribed" };
      }
    }
    return { ok: false, reason: "Subscribe did not confirm (check YouTube sign-in)" };
  }

  if (typeof chrome !== "undefined" && chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.devtubeSettings?.newValue) {
        state.settings = { ...DEFAULT_SETTINGS, ...changes.devtubeSettings.newValue };
        clearBlockedMarks();
        applyAll();
      }
      if (Array.isArray(changes.devtubeChannels?.newValue)) {
        state.channels = changes.devtubeChannels.newValue;
        renderFeedHeaderState();
        if (isHomePage() && state.settings.homeMode === "research") {
          loadFeed(false);
        }
      }
      if (Array.isArray(changes.devtubeQueue?.newValue)) {
        state.queue = changes.devtubeQueue.newValue;
        renderFeedPills();
        if (isHomePage() && state.settings.homeMode === "research") {
          renderFeedGrid();
        }
      }
      if (changes.devtubeTimer?.newValue) {
        state.timer = { ...state.timer, ...changes.devtubeTimer.newValue };
        renderTimers();
      }
      if (changes.devtubeBreak?.newValue) {
        const nextBrk = changes.devtubeBreak.newValue;
        if (isBreakActive(nextBrk)) {
          state.breakMode = nextBrk;
          clearBlockedMarks();
          applyAll();
          renderTimers();
        } else if (nextBrk.active) {
          endBreak(true);
        } else {
          state.breakMode = { active: false, endAt: 0, durationMin: 0 };
          applyAll();
          renderTimers();
        }
      }
      if (Array.isArray(changes.devtubeSubscribedIds?.newValue)) {
        state.subscribedIds = new Set(changes.devtubeSubscribedIds.newValue);
        renderRibbonState();
        if (state.catalogOpen) renderCatalogGrid();
      }
      if (Array.isArray(changes.devtubeStudyPlans?.newValue)) {
        state.studyPlans = changes.devtubeStudyPlans.newValue;
        if (isHomePage() && state.settings.homeMode === "study") mountStudyPlan();
        if (isWatchPage()) syncWatchStudyCompanion();
      }
      if (changes.devtubeWatchStats?.newValue) {
        state.watchStats = changes.devtubeWatchStats.newValue;
        renderRibbonState();
        if (state.wellbeingOpen) renderWellbeingModal();
        if (isHomePage() && state.settings.homeMode === "study") mountStudyPlan();
      }
      if (Array.isArray(changes.devtubeBlockedChannels?.newValue)) {
        state.blockedChannels = new Set(changes.devtubeBlockedChannels.newValue);
        clearBlockedMarks();
        scheduleScan();
      }
      if (Array.isArray(changes.devtubeWatchedDiscoveryIds?.newValue)) {
        state.watchedDiscoveryIds = new Set(changes.devtubeWatchedDiscoveryIds.newValue);
      }
    });
  }

  if (typeof chrome !== "undefined" && chrome?.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === "GET_STATS") {
        sendResponse({ ok: true, blocked: state.sessionBlocked, channels: state.channels.length, breakMode: state.breakMode });
      } else if (msg?.type === "START_BREAK") {
        startBreak(msg.minutes).then(() => sendResponse({ ok: true, breakMode: state.breakMode }));
        return true;
      } else if (msg?.type === "END_BREAK") {
        endBreak(false).then(() => sendResponse({ ok: true, breakMode: state.breakMode }));
        return true;
      } else if (msg?.type === "OPEN_SUGGESTED_CATALOG") {
        if (isHomePage()) {
          openCatalogModal("Suggested for You");
          sendResponse({ ok: true });
        } else {
          sendResponse({ ok: false, reason: "not_home" });
        }
      } else if (msg?.type === "OPEN_STUDY_PLAN") {
        if (isHomePage()) {
          updateSettings({ homeMode: "study" });
          sendResponse({ ok: true });
        } else {
          sendResponse({ ok: false, reason: "not_home" });
        }
      } else if (msg?.type === "OPEN_WELLBEING") {
        openWellbeingModal();
        sendResponse({ ok: true });
      } else if (msg?.type === "DO_SUBSCRIBE_CHANNEL") {
        handleDoSubscribeChannel(msg.channelId)
          .then(sendResponse)
          .catch((err) => sendResponse({ ok: false, reason: err?.message || String(err) }));
        return true;
      } else if (msg?.type === "BULK_SUB_PROGRESS" && msg.state) {
        state.bulkSub = msg.state;
        renderBulkSubStatus();
        if (state.catalogOpen) renderCatalogGrid();
        sendResponse({ ok: true });
      }
    });
  }

  function handleRouteChange() {
    lastUrl = location.href;
    if (isFilteringActive() && state.settings.autoRefreshPicks && isHomePage() && state.settings.homeMode === "filtered") {
      applyAll();
      if (state.discoverVideos.length > 0 && !state.loadingDiscover) {
        resetDiscovery();
      }
      return;
    }
    applyAll();
  }

  let lastUrl = location.href;
  window.addEventListener("yt-navigate-finish", handleRouteChange);
  registerInterval(() => {
    if (location.href !== lastUrl) {
      handleRouteChange();
    } else if (state.settings.enabled && isHomePage()) {
      if (isBreakActive()) {
        if (!ribbonRoot || !ribbonRoot.isConnected) syncFeedMount();
      } else if (state.settings.homeMode === "research" && (!feedRoot || !feedRoot.isConnected)) {
        syncFeedMount();
      } else if (state.settings.homeMode === "study" && (!studyRoot || !studyRoot.isConnected)) {
        syncFeedMount();
      } else if (state.settings.homeMode === "filtered" && (!ribbonRoot || !ribbonRoot.isConnected)) {
        syncFeedMount();
      }
    }
  }, 800);

  init();
})();
