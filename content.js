(() => {
  if (window.__devTubeLoaded) return;
  window.__devTubeLoaded = true;

  const LOG = (...args) => console.log("[DevTube]", ...args);
  const {
    UI_THEMES,
    COLOR_THEMES,
    TOPICS,
    MAJORS,
    STARTER_CHANNELS,
    DEFAULT_SETTINGS,
    getMajorById,
    parseDurationSeconds,
    scoreVideoLocal,
    getProfileRecommendedChannels,
    interleaveVideos,
  } = window.DevTubeFilter;

  const FOCUS_SEC = 25 * 60;
  const BREAK_SEC = 5 * 60;

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    channels: [...STARTER_CHANNELS],
    videos: [],
    queue: [],
    timer: { mode: "focus", running: false, endAt: 0, remainingSec: FOCUS_SEC },
    updatedAt: 0,
    activeTopic: "All",
    search: "",
    addOpen: false,
    loadingFeed: false,
    catalog: [],
    catalogOpen: false,
    catalogTopic: "Suggested for You",
    catalogSearch: "",
    sessionBlocked: 0,
    blockedIds: new Set(),
    verdictMap: new Map(), // videoId -> { allow, reason }
    aiPending: new Map(),  // videoId -> { id, title, channel, cards: Set<Element> }
  };

  let feedRoot = null;
  let feedEls = {};
  let watchPomoEl = null;
  let catalogBackdrop = null;
  let catalogEls = {};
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

  function storageGet(keys) {
    return new Promise((resolve) => {
      if (!chrome?.storage?.local) return resolve({});
      chrome.storage.local.get(keys, resolve);
    });
  }

  function storageSet(obj) {
    return new Promise((resolve) => {
      if (!chrome?.storage?.local) return resolve();
      chrome.storage.local.set(obj, resolve);
    });
  }

  function sendBg(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(res || { ok: false, error: "Empty response" });
          }
        });
      } catch (err) {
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
    return new Set(state.channels.map((c) => (c.name || "").trim().toLowerCase()).filter(Boolean));
  }

  function getActiveColorTheme() {
    return state.settings.colorTheme === "focused" ? "focused" : "original";
  }

  function applyHtmlClasses() {
    const root = document.documentElement;
    if (!root) return;
    const on = Boolean(state.settings.enabled);
    const researchActive = on && isHomePage() && state.settings.homeMode === "research";

    root.dataset.dtTheme = on ? getActiveColorTheme() : "original";
    root.classList.toggle("dt-hide-shorts", on && state.settings.hideShorts);
    root.classList.toggle("dt-hide-mixes", on && state.settings.hideMixes);
    root.classList.toggle("dt-hide-sidebar", on && state.settings.hideWatchSidebar);
    root.classList.toggle("dt-hide-comments", on && state.settings.hideComments);
    root.classList.toggle("dt-hide-endscreens", on && state.settings.hideEndScreens);
    root.classList.toggle("dt-calm-thumbs", on && Boolean(state.settings.calmThumbnails));
    root.classList.toggle("dt-hide-livechat", on && Boolean(state.settings.hideLiveChat));
    root.classList.toggle("dt-hide-notif-badge", on && Boolean(state.settings.hideNotifBadge));
    root.classList.toggle("dt-research-active", researchActive);
  }

  function guardShortsUrl() {
    if (
      state.settings.enabled &&
      state.settings.hideShorts &&
      state.settings.blockShortsUrl &&
      location.pathname.startsWith("/shorts/")
    ) {
      location.replace("https://www.youtube.com/");
    }
  }

  function disableWatchAutoplay() {
    if (!state.settings.enabled || !state.settings.disableAutoplay || !isWatchPage()) return;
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

    const showWatchPomo = state.settings.enabled && isWatchPage() && state.timer.running;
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
  function syncTopClearance() {
    if (!feedRoot || !feedRoot.isConnected) return;
    const masthead = document.querySelector("#masthead-container") || document.querySelector("ytd-masthead");
    const mastheadBottom = masthead ? Math.max(0, masthead.getBoundingClientRect().bottom) : 56;
    const parentTop = feedRoot.parentElement ? feedRoot.parentElement.getBoundingClientRect().top : 0;
    const offset = Math.max(0, Math.ceil(mastheadBottom - parentTop));
    feedRoot.style.setProperty("--dt-masthead-offset", `${offset}px`);
  }

  function buildFeedRoot() {
    if (feedRoot && feedRoot.isConnected) return feedRoot;

    const subtitle = h("div", {
      className: "dt-subtitle",
      textContent: "CS & Engineering RSS feed",
    });

    const btnResearch = h("button", {
      type: "button",
      className: "dt-seg-btn",
      textContent: "Feed",
      on: {
        click: () => updateSettings({ homeMode: "research" }),
      },
    });
    const btnFiltered = h("button", {
      type: "button",
      className: "dt-seg-btn",
      textContent: "Filtered YT",
      on: {
        click: () => updateSettings({ homeMode: "filtered" }),
      },
    });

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
      textContent: "Catalog (361)",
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
          h("div", { className: "dt-seg", role: "group", "aria-label": "Home mode" }, btnResearch, btnFiltered),
          h("div", { className: "dt-seg", role: "group", "aria-label": "UI layout" }, ...themeButtons),
          h("div", { className: "dt-seg", role: "group", "aria-label": "Theme" }, ...colorThemeButtons),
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

  const STUDY_PACKS = [
    { id: "ai-research", label: "AI / ML" },
    { id: "cs-core", label: "CS Core" },
    { id: "dsa-cp", label: "DSA & CP" },
    { id: "fullstack-devops", label: "WebDev" },
    { id: "cyber-lab", label: "CybS Lab" },
    { id: "robotics", label: "Robotics" },
    { id: "eee", label: "EEE" },
    { id: "mechanics", label: "Mechanics" },
    { id: "other-eng", label: "Other Eng" },
  ];

  function buildCatalogModal() {
    if (catalogBackdrop && catalogBackdrop.isConnected) return catalogBackdrop;

    const subtitle = h("div", { className: "dt-modal-sub", textContent: "Loading verified channels..." });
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

    const applyRecBtn = h("button", {
      type: "button",
      className: "dt-btn dt-btn-primary",
      textContent: "Apply suggested (24)",
      on: { click: () => applyRecommendedForProfile() },
    });

    const trackChips = h("div", { className: "dt-track-chips" });

    const profileBar = h(
      "div",
      { className: "dt-profile-bar" },
      h(
        "div",
        { className: "dt-profile-row" },
        h("span", { className: "dt-profile-label", textContent: "Major:" }),
        majorSelect,
        applyRecBtn
      ),
      h(
        "div",
        { className: "dt-profile-row" },
        h("span", { className: "dt-profile-label", textContent: "Combined Tracks:" }),
        trackChips
      )
    );

    const packBar = h(
      "div",
      { className: "dt-pack-bar" },
      h("span", { className: "dt-pack-label", textContent: "1-Click Packs:" }),
      ...STUDY_PACKS.map((pk) =>
        h("button", {
          type: "button",
          className: "dt-pack-btn",
          textContent: `+ ${pk.label}`,
          on: { click: () => addStudyPack(pk.id, pk.label) },
        })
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
    const warnBar = h("div", {
      className: "dt-cat-warn dt-hidden",
      textContent: "Tip: Keeping 40 or fewer active feeds keeps RSS refreshes fast on low-RAM PCs",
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
        h("div", null, h("div", { className: "dt-modal-title", textContent: "DevTube Study Catalog" }), subtitle),
        closeBtn
      ),
      profileBar,
      packBar,
      h("div", { className: "dt-cat-toolbar" }, pills, search),
      warnBar,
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

    catalogEls = { subtitle, majorSelect, trackChips, applyRecBtn, pills, search, warnBar, grid };
    document.body.appendChild(catalogBackdrop);
    return catalogBackdrop;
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

  async function applyRecommendedForProfile() {
    const recs = getProfileRecommendedChannels(state.catalog, state.settings.major, state.settings.tracks, 24);
    if (!recs.length) return;
    state.channels = recs.map((c) => ({ id: c.id, name: c.name, topic: c.topic }));
    await storageSet({ devtubeChannels: state.channels });
    renderFeedHeaderState();
    renderCatalogGrid();
    catalogEls.subtitle.textContent = `Applied ${state.channels.length} suggested channels for your profile`;
    if (isHomePage() && state.settings.homeMode === "research") loadFeed(true);
  }

  async function openCatalogModal(defaultTab) {
    const modal = buildCatalogModal();
    modal.dataset.theme = getActiveColorTheme();
    state.catalogOpen = true;
    if (defaultTab) state.catalogTopic = defaultTab;
    modal.classList.remove("dt-hidden");

    if (state.catalog.length === 0) {
      const res = await sendBg({ type: "GET_CATALOG" });
      if (res?.ok && Array.isArray(res.catalog)) {
        state.catalog = res.catalog;
      }
    }
    renderProfileBar();
    renderCatalogPills();
    renderCatalogGrid();
  }

  function closeCatalogModal() {
    state.catalogOpen = false;
    if (catalogBackdrop) catalogBackdrop.classList.add("dt-hidden");
  }

  async function addStudyPack(packId, label) {
    const items = state.catalog.filter((c) => c.pack === packId);
    if (!items.length) return;
    const existingIds = new Set(state.channels.map((c) => c.id));
    let added = 0;
    for (const c of items) {
      if (existingIds.has(c.id)) continue;
      state.channels.push({ id: c.id, name: c.name, topic: c.topic });
      existingIds.add(c.id);
      added++;
    }
    if (added > 0) {
      await storageSet({ devtubeChannels: state.channels });
      renderFeedHeaderState();
      if (isHomePage() && state.settings.homeMode === "research") loadFeed(true);
    }
    catalogEls.subtitle.textContent = `${label}: added ${added} new channel(s) · ${state.channels.length} active`;
    renderCatalogGrid();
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
    catalogEls.subtitle.textContent = `${state.catalog.length} verified channels · ${state.channels.length} active in your feed`;
    catalogEls.warnBar.classList.toggle("dt-hidden", state.channels.length <= 40);

    const q = state.catalogSearch.trim().toLowerCase();
    const sourceList =
      state.catalogTopic === "Suggested for You"
        ? getProfileRecommendedChannels(state.catalog, state.settings.major, state.settings.tracks, 48)
        : state.catalog.filter((c) => state.catalogTopic === "All" || c.topic === state.catalogTopic);

    const list = sourceList.filter((c) => {
      if (!q) return true;
      return (
        (c.name || "").toLowerCase().includes(q) ||
        (c.handle || "").toLowerCase().includes(q) ||
        (c.topic || "").toLowerCase().includes(q)
      );
    });

    if (!list.length) {
      catalogEls.grid.appendChild(
        h("div", { className: "dt-empty", textContent: state.catalog.length ? "No channels match your filter" : "Catalog could not be loaded" })
      );
      return;
    }

    const frag = document.createDocumentFragment();
    for (const ch of list) {
      const isAdded = activeIds.has(ch.id);
      const safeHref = /^UC[A-Za-z0-9_-]{22}$/.test(ch.id)
        ? `https://www.youtube.com/channel/${ch.id}`
        : "https://www.youtube.com/";
      const btn = h("button", {
        type: "button",
        className: `dt-cat-btn${isAdded ? " dt-added" : ""}`,
        textContent: isAdded ? "Added \u2713" : "+ Add",
        on: { click: () => toggleCatalogChannel(ch) },
      });
      frag.appendChild(
        h(
          "div",
          { className: `dt-cat-card${isAdded ? " dt-added" : ""}` },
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
          ),
          btn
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
    feedEls.btnFiltered.classList.toggle("dt-active", state.settings.homeMode === "filtered");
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

  function syncFeedMount() {
    const shouldShow = state.settings.enabled && isHomePage() && state.settings.homeMode === "research";
    if (!shouldShow) {
      if (feedRoot && feedRoot.isConnected) feedRoot.remove();
      return;
    }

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
    const durationSec = parseDurationSeconds(durEl?.textContent || "");
    return { id, title, channel, isShort, isMix, durationSec };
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
    if (!state.settings.enabled || !state.settings.filterSuggestions) return;
    // Never filter explicit user search results (Shorts are still hidden via CSS)
    if (isSearchPage()) return;
    // In Research Feed mode on Home, YouTube's grid is already hidden
    if (isHomePage() && state.settings.homeMode === "research") return;

    const selectors = isWatchPage()
      ? "ytd-compact-video-renderer, yt-lockup-view-model"
      : "ytd-rich-item-renderer, ytd-video-renderer";

    const cards = document.querySelectorAll(selectors);
    const whitelisted = getWhitelistedNames();

    for (const card of cards) {
      if (card.closest("#dt-feed-root")) continue;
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
        durationSec: info.durationSec,
        whitelistedNames: whitelisted,
        activeTracks: state.settings.tracks,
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
    state.settings = { ...state.settings, ...patch };
    await storageSet({ devtubeSettings: state.settings });
    applyAll();
  }

  function applyAll() {
    guardShortsUrl();
    applyHtmlClasses();
    syncFeedMount();
    renderTimers();
    disableWatchAutoplay();
    if (!state.settings.enabled || !state.settings.filterSuggestions) {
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
    const stored = await storageGet(["devtubeSettings", "devtubeChannels", "devtubeQueue", "devtubeTimer"]);
    if (stored.devtubeSettings && typeof stored.devtubeSettings === "object") {
      state.settings = { ...DEFAULT_SETTINGS, ...stored.devtubeSettings };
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
    if (stored.devtubeTimer && typeof stored.devtubeTimer === "object") {
      state.timer = { ...state.timer, ...stored.devtubeTimer };
    }

    applyAll();
    startObserver();
    setInterval(renderTimers, 1000);
    window.addEventListener("resize", syncTopClearance);
    LOG("Loaded v1.3.1 (Original/Focused themes, 3 UI modes, balanced interleaving, Trusted-Types-safe)");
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
    });
  }

  if (typeof chrome !== "undefined" && chrome?.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === "GET_STATS") {
        sendResponse({ ok: true, blocked: state.sessionBlocked, channels: state.channels.length });
      } else if (msg?.type === "OPEN_SUGGESTED_CATALOG") {
        if (isHomePage()) {
          openCatalogModal("Suggested for You");
          sendResponse({ ok: true });
        } else {
          sendResponse({ ok: false, reason: "not_home" });
        }
      }
    });
  }

  let lastUrl = location.href;
  window.addEventListener("yt-navigate-finish", () => {
    lastUrl = location.href;
    applyAll();
  });
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      applyAll();
    } else if (state.settings.enabled && isHomePage() && state.settings.homeMode === "research" && (!feedRoot || !feedRoot.isConnected)) {
      syncFeedMount();
    }
  }, 800);

  init();
})();
