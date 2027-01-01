(() => {
  const { TOPICS, MAJORS, STARTER_CHANNELS, DEFAULT_SETTINGS, getMajorById } = window.DevTubeFilter;

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    channels: [...STARTER_CHANNELS],
    watchStats: window.DevTubeWellbeing ? window.DevTubeWellbeing.createEmptyStats() : { version: 1, days: {}, overrides: {}, lastWatched: null },
    wellbeingRange: "today",
    tabBlocked: 0,
    breakMode: { active: false, endAt: 0, durationMin: 0 },
  };

  function isBreakActive(brk = state.breakMode) {
    return Boolean(brk && brk.active && Number(brk.endAt) > Date.now());
  }

  function formatCountdown(sec) {
    const s = Math.max(0, Math.ceil(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }

  function renderBreakBox() {
    const box = document.getElementById("break-box");
    const status = document.getElementById("break-status");
    const presets = document.getElementById("break-presets");
    const activeWrap = document.getElementById("break-active");
    if (!box || !status || !presets || !activeWrap) return;

    const active = isBreakActive();
    box.classList.toggle("active", active);
    presets.classList.toggle("hidden", active);
    activeWrap.classList.toggle("hidden", !active);

    if (active) {
      const rem = Math.max(0, Math.ceil((Number(state.breakMode.endAt) - Date.now()) / 1000));
      status.textContent = `${formatCountdown(rem)} left`;
    } else {
      status.textContent = "Off";
    }
  }

  function bindBreakControls() {
    document.querySelectorAll("[data-break-min]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const mins = Number(btn.dataset.breakMin) || 5;
        state.breakMode = {
          active: true,
          endAt: Date.now() + mins * 60 * 1000,
          durationMin: mins,
        };
        await storageSet({ devtubeBreak: state.breakMode });
        renderBreakBox();
      });
    });

    document.getElementById("break-end")?.addEventListener("click", async () => {
      state.breakMode = { active: false, endAt: 0, durationMin: 0 };
      await storageSet({ devtubeBreak: state.breakMode });
      renderBreakBox();
    });
  }

  function renderWellbeing() {
    const root = document.getElementById("wb-root");
    if (!root || !window.DevTubeWellbeing) return;
    clearEl(root);
    const widget = window.DevTubeWellbeing.buildWellbeingWidget({
      stats: state.watchStats,
      blockedToday: state.tabBlocked,
      range: state.wellbeingRange,
      compact: true,
      onRangeChange: (nextRange) => {
        state.wellbeingRange = nextRange;
        renderWellbeing();
      },
      onResetToday: async () => {
        state.watchStats = window.DevTubeWellbeing.resetDayStats(state.watchStats);
        await storageSet({ devtubeWatchStats: state.watchStats });
        renderWellbeing();
      },
      onReclassify: async (videoId, newCat) => {
        state.watchStats = window.DevTubeWellbeing.reclassifyVideo(state.watchStats, videoId, newCat);
        await storageSet({ devtubeWatchStats: state.watchStats });
        renderWellbeing();
      },
    });
    root.appendChild(widget);
  }

  function clearEl(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function storageGet(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }

  function storageSet(obj) {
    return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
  }

  function sendBg(msg) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          resolve(res || { ok: false, error: "Empty response" });
        }
      });
    });
  }

  function renderTabs() {
    document.querySelectorAll(".tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${target}`));
      });
    });
  }

  function renderProfile() {
    const majorSel = document.getElementById("opt-major");
    if (majorSel) {
      if (majorSel.children.length === 0) {
        for (const m of MAJORS) {
          const opt = document.createElement("option");
          opt.value = m.id;
          opt.textContent = m.label;
          majorSel.appendChild(opt);
        }
      }
      majorSel.value = getMajorById(state.settings.major).id;
    }

    const chipsEl = document.getElementById("opt-tracks");
    if (chipsEl) {
      clearEl(chipsEl);
      const chosen = new Set(Array.isArray(state.settings.tracks) ? state.settings.tracks : DEFAULT_SETTINGS.tracks);
      for (const track of TOPICS) {
        const active = chosen.has(track);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `chip${active ? " active" : ""}`;
        btn.textContent = active ? `\u2713 ${track}` : track;
        btn.addEventListener("click", async () => {
          const next = new Set(Array.isArray(state.settings.tracks) ? state.settings.tracks : DEFAULT_SETTINGS.tracks);
          if (next.has(track)) {
            if (next.size > 1) next.delete(track);
          } else {
            next.add(track);
          }
          state.settings.tracks = [...next];
          await storageSet({ devtubeSettings: state.settings });
          renderProfile();
        });
        chipsEl.appendChild(btn);
      }
    }
  }

  const TOGGLE_KEYS = [
    "enabled",
    "hideShorts",
    "blockShortsUrl",
    "hideMixes",
    "calmThumbnails",
    "disableAutoplay",
    "filterSuggestions",
    "strictMode",
    "autoRefreshPicks",
    "hideWatchSidebar",
    "hideEndScreens",
    "hideLiveChat",
    "hideNotifBadge",
    "hideComments",
    "aiEnabled",
  ];

  function renderSettings() {
    for (const key of TOGGLE_KEYS) {
      const el = document.getElementById(`opt-${key}`);
      if (el) el.checked = Boolean(state.settings[key]);
    }
    const modeEl = document.getElementById("opt-homeMode");
    if (modeEl) modeEl.value = state.settings.homeMode || "filtered";
    const langEl = document.getElementById("opt-languageFilter");
    if (langEl) langEl.value = state.settings.languageFilter || "all";
    const spdEl = document.getElementById("opt-studyPlaybackRate");
    if (spdEl) spdEl.value = String(state.settings.studyPlaybackRate || 0);
    const uiEl = document.getElementById("opt-uiTheme");
    if (uiEl) uiEl.value = state.settings.uiTheme || "youtube";
    const colorEl = document.getElementById("opt-colorTheme");
    const colorVal = state.settings.colorTheme === "focused" ? "focused" : "original";
    if (colorEl) colorEl.value = colorVal;
    document.documentElement.dataset.theme = colorVal;
    const orderEl = document.getElementById("opt-feedOrder");
    if (orderEl) orderEl.value = state.settings.feedOrder || "balanced";
    const durEl = document.getElementById("opt-minDurationMin");
    if (durEl) durEl.value = String(state.settings.minDurationMin || 0);
    const blockEl = document.getElementById("opt-customBlockWords");
    if (blockEl) blockEl.value = state.settings.customBlockWords || "";
    const allowEl = document.getElementById("opt-customAllowWords");
    if (allowEl) allowEl.value = state.settings.customAllowWords || "";
    renderProfile();
  }

  function bindSettings() {
    const majorSel = document.getElementById("opt-major");
    majorSel?.addEventListener("change", async () => {
      const m = getMajorById(majorSel.value);
      state.settings.major = m.id;
      const merged = new Set(Array.isArray(state.settings.tracks) ? state.settings.tracks : []);
      merged.add(m.defaultTracks[0]);
      state.settings.tracks = [...merged];
      await storageSet({ devtubeSettings: state.settings });
      renderProfile();
    });

    document.getElementById("apply-major-defaults")?.addEventListener("click", async () => {
      const m = getMajorById(state.settings.major);
      state.settings.tracks = [...m.defaultTracks];
      await storageSet({ devtubeSettings: state.settings });
      renderProfile();
    });

    document.getElementById("suggest-profile")?.addEventListener("click", async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id && tab.url?.startsWith("https://www.youtube.com/")) {
        chrome.tabs.sendMessage(tab.id, { type: "OPEN_SUGGESTED_CATALOG" }, (res) => {
          if (chrome.runtime.lastError || !res?.ok) {
            chrome.tabs.update(tab.id, { url: "https://www.youtube.com/" });
          }
          window.close();
        });
      } else {
        chrome.tabs.create({ url: "https://www.youtube.com/" });
        window.close();
      }
    });

    document.getElementById("open-study-plan")?.addEventListener("click", async () => {
      state.settings.homeMode = "study";
      await storageSet({ devtubeSettings: state.settings });
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id && tab.url?.startsWith("https://www.youtube.com/")) {
        chrome.tabs.sendMessage(tab.id, { type: "OPEN_STUDY_PLAN" }, (res) => {
          if (chrome.runtime.lastError || !res?.ok) {
            chrome.tabs.update(tab.id, { url: "https://www.youtube.com/" });
          }
          window.close();
        });
      } else {
        chrome.tabs.create({ url: "https://www.youtube.com/" });
        window.close();
      }
    });

    for (const key of TOGGLE_KEYS) {
      const el = document.getElementById(`opt-${key}`);
      if (!el) continue;
      el.addEventListener("change", async () => {
        state.settings[key] = el.checked;
        await storageSet({ devtubeSettings: state.settings });
      });
    }
    const modeEl = document.getElementById("opt-homeMode");
    if (modeEl) {
      modeEl.addEventListener("change", async () => {
        state.settings.homeMode = modeEl.value;
        await storageSet({ devtubeSettings: state.settings });
      });
    }
    const langEl = document.getElementById("opt-languageFilter");
    if (langEl) {
      langEl.addEventListener("change", async () => {
        state.settings.languageFilter = langEl.value;
        await storageSet({ devtubeSettings: state.settings });
      });
    }
    const spdEl = document.getElementById("opt-studyPlaybackRate");
    if (spdEl) {
      spdEl.addEventListener("change", async () => {
        state.settings.studyPlaybackRate = Number(spdEl.value) || 0;
        await storageSet({ devtubeSettings: state.settings });
      });
    }
    const uiEl = document.getElementById("opt-uiTheme");
    if (uiEl) {
      uiEl.addEventListener("change", async () => {
        state.settings.uiTheme = uiEl.value;
        await storageSet({ devtubeSettings: state.settings });
      });
    }
    const colorEl = document.getElementById("opt-colorTheme");
    if (colorEl) {
      colorEl.addEventListener("change", async () => {
        state.settings.colorTheme = colorEl.value === "focused" ? "focused" : "original";
        document.documentElement.dataset.theme = state.settings.colorTheme;
        await storageSet({ devtubeSettings: state.settings });
      });
    }
    const orderEl = document.getElementById("opt-feedOrder");
    if (orderEl) {
      orderEl.addEventListener("change", async () => {
        state.settings.feedOrder = orderEl.value;
        await storageSet({ devtubeSettings: state.settings });
      });
    }
    const durEl = document.getElementById("opt-minDurationMin");
    if (durEl) {
      durEl.addEventListener("change", async () => {
        state.settings.minDurationMin = Number(durEl.value) || 0;
        await storageSet({ devtubeSettings: state.settings });
      });
    }
    const blockEl = document.getElementById("opt-customBlockWords");
    if (blockEl) {
      blockEl.addEventListener("change", async () => {
        state.settings.customBlockWords = blockEl.value.trim();
        await storageSet({ devtubeSettings: state.settings });
      });
    }
    const allowEl = document.getElementById("opt-customAllowWords");
    if (allowEl) {
      allowEl.addEventListener("change", async () => {
        state.settings.customAllowWords = allowEl.value.trim();
        await storageSet({ devtubeSettings: state.settings });
      });
    }
  }

  function renderChannels() {
    const countEl = document.getElementById("ch-count");
    if (countEl) countEl.textContent = String(state.channels.length);
    const list = document.getElementById("ch-list");
    if (!list) return;
    clearEl(list);

    for (const ch of state.channels) {
      const item = document.createElement("div");
      item.className = "chan-item";

      const meta = document.createElement("div");
      meta.className = "chan-meta";
      const name = document.createElement("div");
      name.className = "chan-name";
      name.textContent = ch.name;
      const topic = document.createElement("div");
      topic.className = "chan-topic";
      topic.textContent = ch.topic;
      meta.appendChild(name);
      meta.appendChild(topic);

      const rm = document.createElement("button");
      rm.className = "remove-btn";
      rm.type = "button";
      rm.textContent = "\u00d7";
      rm.title = `Remove ${ch.name}`;
      rm.addEventListener("click", async () => {
        state.channels = state.channels.filter((c) => c.id !== ch.id);
        await storageSet({ devtubeChannels: state.channels });
        renderChannels();
      });

      item.appendChild(meta);
      item.appendChild(rm);
      list.appendChild(item);
    }
  }

  function bindChannels() {
    const topicSel = document.getElementById("ch-topic");
    if (topicSel) {
      clearEl(topicSel);
      for (const t of TOPICS) {
        const opt = document.createElement("option");
        opt.value = t;
        opt.textContent = t;
        topicSel.appendChild(opt);
      }
    }

    const addBtn = document.getElementById("ch-add");
    const input = document.getElementById("ch-input");
    const msg = document.getElementById("ch-msg");

    addBtn?.addEventListener("click", async () => {
      const raw = input.value.trim();
      const topic = topicSel.value || TOPICS[0];
      if (!raw) {
        msg.textContent = "Enter a @handle or channel URL";
        return;
      }
      addBtn.disabled = true;
      msg.textContent = "Checking channel & RSS feed";
      const res = await sendBg({ type: "RESOLVE_CHANNEL", input: raw, topic });
      addBtn.disabled = false;

      if (!res?.ok || !res.channel) {
        msg.textContent = res?.error || "Could not add channel";
        return;
      }
      if (state.channels.some((c) => c.id === res.channel.id)) {
        msg.textContent = `${res.channel.name} is already added`;
        return;
      }
      state.channels.push(res.channel);
      await storageSet({ devtubeChannels: state.channels });
      input.value = "";
      msg.textContent = `Added ${res.channel.name}`;
      renderChannels();
    });

    document.getElementById("ch-reset")?.addEventListener("click", async () => {
      state.channels = [...STARTER_CHANNELS];
      await storageSet({ devtubeChannels: state.channels });
      msg.textContent = "Restored 12 starter channels";
      renderChannels();
    });

    // Portable Profile Export / Import (strictly excludes devtubeGeminiKey!)
    document.getElementById("prof-export")?.addEventListener("click", async () => {
      const data = await storageGet(["devtubeSettings", "devtubeChannels", "devtubeQueue", "devtubeStudyPlans", "devtubeBlockedChannels"]);
      const payload = {
        schema: "devtube-profile-v2",
        exportedAt: new Date().toISOString(),
        settings: data.devtubeSettings || state.settings,
        channels: data.devtubeChannels || state.channels,
        queue: Array.isArray(data.devtubeQueue) ? data.devtubeQueue : [],
        studyPlans: Array.isArray(data.devtubeStudyPlans) ? data.devtubeStudyPlans : [],
        blockedChannels: Array.isArray(data.devtubeBlockedChannels) ? data.devtubeBlockedChannels : [],
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `devtube-profile-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      msg.textContent = "Exported profile (API key excluded)";
    });

    const impInput = document.getElementById("prof-import-file");
    document.getElementById("prof-import")?.addEventListener("click", () => impInput?.click());
    impInput?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || typeof parsed !== "object") throw new Error("Invalid JSON profile");
        const patch = {};
        if (parsed.settings && typeof parsed.settings === "object") {
          state.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
          patch.devtubeSettings = state.settings;
        }
        if (Array.isArray(parsed.channels) && parsed.channels.length) {
          state.channels = parsed.channels.filter((c) => c && /^UC[A-Za-z0-9_-]{22}$/.test(c.id));
          patch.devtubeChannels = state.channels;
        }
        if (Array.isArray(parsed.queue)) {
          patch.devtubeQueue = parsed.queue.filter((q) => q && typeof q.id === "string");
        }
        if (Array.isArray(parsed.studyPlans)) {
          patch.devtubeStudyPlans = parsed.studyPlans.filter((c) => c && typeof c.title === "string");
        }
        if (Array.isArray(parsed.blockedChannels)) {
          patch.devtubeBlockedChannels = parsed.blockedChannels.filter((s) => typeof s === "string");
        }
        // Never allow imported JSON to overwrite devtubeGeminiKey
        await storageSet(patch);
        renderSettings();
        renderChannels();
        msg.textContent = `Imported profile (${state.channels.length} channels)`;
      } catch (err) {
        msg.textContent = `Import failed: ${err.message || err}`;
      }
    });
  }

  function bindAi() {
    const keyInput = document.getElementById("ai-key");
    const msg = document.getElementById("ai-msg");

    document.getElementById("ai-save")?.addEventListener("click", async () => {
      const val = keyInput.value.trim();
      await storageSet({ devtubeGeminiKey: val });
      msg.textContent = val ? "Key saved locally in chrome.storage.local" : "Key cleared";
    });

    document.getElementById("ai-clear-cache")?.addEventListener("click", async () => {
      await sendBg({ type: "CLEAR_CACHES", rss: true, ai: true });
      msg.textContent = "RSS & AI caches cleared";
    });
  }

  async function refreshTabStats() {
    const statEl = document.getElementById("blocked-stat");
    if (!statEl) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.startsWith("https://www.youtube.com/")) return;
    chrome.tabs.sendMessage(tab.id, { type: "GET_STATS" }, (res) => {
      if (chrome.runtime.lastError || !res?.ok) return;
      state.tabBlocked = res.blocked || 0;
      statEl.textContent = `${state.tabBlocked} blocked`;
      renderWellbeing();
    });
  }

  async function init() {
    renderTabs();
    const stored = await storageGet(["devtubeSettings", "devtubeChannels", "devtubeGeminiKey", "devtubeBlockedChannels", "devtubeWatchStats", "devtubeBreak"]);
    if (stored.devtubeSettings) state.settings = { ...DEFAULT_SETTINGS, ...stored.devtubeSettings };
    if (Array.isArray(stored.devtubeChannels) && stored.devtubeChannels.length) {
      state.channels = stored.devtubeChannels;
    }
    if (stored.devtubeWatchStats && typeof stored.devtubeWatchStats === "object") {
      state.watchStats = stored.devtubeWatchStats;
    }
    if (stored.devtubeBreak && typeof stored.devtubeBreak === "object" && isBreakActive(stored.devtubeBreak)) {
      state.breakMode = stored.devtubeBreak;
    }
    const hiddenEl = document.getElementById("hidden-ch-count");
    const hiddenList = Array.isArray(stored.devtubeBlockedChannels) ? stored.devtubeBlockedChannels : [];
    if (hiddenEl) hiddenEl.textContent = `Hidden channels: ${hiddenList.length}`;
    document.getElementById("hidden-ch-clear")?.addEventListener("click", async () => {
      await storageSet({ devtubeBlockedChannels: [] });
      if (hiddenEl) hiddenEl.textContent = "Hidden channels: 0";
      const msgEl = document.getElementById("ch-msg");
      if (msgEl) msgEl.textContent = "Cleared hidden channels";
    });
    const keyInput = document.getElementById("ai-key");
    if (keyInput && stored.devtubeGeminiKey) keyInput.value = stored.devtubeGeminiKey;

    renderSettings();
    renderChannels();
    renderWellbeing();
    renderBreakBox();
    bindSettings();
    bindChannels();
    bindAi();
    bindBreakControls();
    refreshTabStats();

    setInterval(async () => {
      if (state.breakMode?.active && Number(state.breakMode.endAt) <= Date.now()) {
        state.breakMode = { active: false, endAt: 0, durationMin: 0 };
        await storageSet({ devtubeBreak: state.breakMode });
      }
      renderBreakBox();
    }, 1000);

    if (typeof chrome !== "undefined" && chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local") return;
        if (changes.devtubeWatchStats?.newValue) {
          state.watchStats = changes.devtubeWatchStats.newValue;
          renderWellbeing();
        }
        if (changes.devtubeBreak?.newValue) {
          state.breakMode = isBreakActive(changes.devtubeBreak.newValue)
            ? changes.devtubeBreak.newValue
            : { active: false, endAt: 0, durationMin: 0 };
          renderBreakBox();
        }
      });
    }
  }

  init();
})();
