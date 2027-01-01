(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";

  const CATEGORIES = [
    { id: "edu", label: "Educational", shortLabel: "Edu", color: "#4cc38a" },
    { id: "music", label: "Music", shortLabel: "Music", color: "#e5a93c" },
    { id: "non_edu", label: "Non-Educational", shortLabel: "Non-Edu", color: "#e5484d" },
  ];

  const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
  const VALID_CAT_IDS = new Set(CATEGORIES.map((c) => c.id));

  const MUSIC_RE =
    /\b(music|song|songs|official audio|official video|official mv|lyrics?|lyric video|remix|lo[- ]?fi|soundtrack|ost|acoustic|karaoke|concert|symphony|raga|bhajan|kirtan|mantra|stotram?|chants?|melody|melodies|cover song|piano cover|guitar cover|full album|vevo|mashup|jukebox|chill beats|study beats|synthwave|ambient music|lullaby|unplugged|live session|belur\s+math|ramakrishna\s+math|aratrika|aarti|arati|chalisa|gurbani|shabad|qawwali|naat|nasheed|hamd|tilawat|dhikr|zikr|ghazals?|gazals?|hymns?|gospel|worship|choir|sufi|gregorian\s+chant|rabindra\s+sangeet|nazrul\s+geeti|prayers?|psalms?)\b| - topic$/i;

  const AUDIO_TECH_EXEMPT_RE =
    /\b(fourier|dsp|signal processing|audio programming|web audio|synthesizer circuit|speech recognition|music generation|transformer|neural|python|c\+\+|rust|algorithm)\b/i;

  const GENERAL_EDU_RE =
    /\b(lecture|tutorial|course|syllabus|university|mit |stanford|harvard|berkeley|cmu |khan academy|explained|explained slowly|proof|theorem|calculus|linear algebra|algebra|geometry|number theory|topology|quantum|computing|science|astronomy|cosmology|differential equations|statistics|probability|physics|mechanics|electromagnetism|thermodynamics|chemistry|biology|economics|microeconomics|macroeconomics|ielts|toefl|gre |english grammar|vocabulary|pronunciation|academic|research paper|neuroscience|brain[- ]computer|bci|eeg|programming|coding|algorithm|data structures|operating system|compiler|database|networking|cybersecurity|cryptography|machine learning|deep learning)\b/i;

  const NON_EDU_NOISE_RE =
    /\b(prank|meme|roast|reaction|funny|comedy|vlog|drama|gossip|shorts|highlights|gameplay|chess|minecraft|valorant|pubg|bgmi)\b/i;

  function getDateKey(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatWatchDuration(totalSec) {
    const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
    if (sec === 0) return "0m";
    if (sec < 60) return "<1m";
    const totalMin = Math.floor(sec / 60);
    if (totalMin < 60) return `${totalMin}m`;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }

  function formatRingCenterDuration(totalSec) {
    return formatWatchDuration(totalSec);
  }

  function createEmptyStats() {
    return {
      version: 1,
      days: {},
      overrides: {},
      lastWatched: null,
    };
  }

  function normalizeStats(raw) {
    if (!raw || typeof raw !== "object") return createEmptyStats();
    const days = raw.days && typeof raw.days === "object" ? { ...raw.days } : {};
    const overrides = raw.overrides && typeof raw.overrides === "object" ? { ...raw.overrides } : {};
    const lastWatched =
      raw.lastWatched && typeof raw.lastWatched === "object" && raw.lastWatched.id
        ? { ...raw.lastWatched }
        : null;
    return { version: 1, days, overrides, lastWatched };
  }

  function pruneWatchStats(stats, keepDays = 30, now = new Date()) {
    const next = normalizeStats(stats);
    const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    cutoff.setDate(cutoff.getDate() - Math.max(1, keepDays - 1));
    const cutoffKey = getDateKey(cutoff);

    const nextDays = {};
    for (const [k, v] of Object.entries(next.days)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && k >= cutoffKey && v && typeof v === "object") {
        nextDays[k] = v;
      }
    }
    next.days = nextDays;

    const overrideKeys = Object.keys(next.overrides);
    if (overrideKeys.length > 200) {
      const trimmed = {};
      for (const k of overrideKeys.slice(overrideKeys.length - 200)) {
        trimmed[k] = next.overrides[k];
      }
      next.overrides = trimmed;
    }
    return next;
  }

  function extractVideoIdFromUrl(url) {
    if (typeof url !== "string" || !url) return "";
    const qm = url.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
    if (qm) return qm[1];
    const pm = url.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/);
    return pm ? pm[1] : "";
  }

  function isVideoInStudyPlans(videoId, studyPlans) {
    if (!videoId || !Array.isArray(studyPlans)) return false;
    for (const course of studyPlans) {
      const topics = Array.isArray(course?.topics) ? course.topics : [];
      for (const t of topics) {
        if (t?.url && extractVideoIdFromUrl(t.url) === videoId) return true;
      }
    }
    return false;
  }

  function classifyWatchCategory({
    title = "",
    channel = "",
    videoId = "",
    whitelistedNames = new Set(),
    studyPlans = [],
    overrides = {},
  } = {}) {
    if (videoId && overrides && VALID_CAT_IDS.has(overrides[videoId])) {
      return overrides[videoId];
    }

    if (videoId && isVideoInStudyPlans(videoId, studyPlans)) {
      return "edu";
    }

    const t = String(title || "").trim();
    const c = String(channel || "").trim();
    const cLower = c.toLowerCase();

    if ((MUSIC_RE.test(t) || MUSIC_RE.test(c)) && !AUDIO_TECH_EXEMPT_RE.test(t)) {
      return "music";
    }

    if (cLower && whitelistedNames instanceof Set && whitelistedNames.has(cLower)) {
      return "edu";
    }

    const filterApi = typeof window !== "undefined" ? window.DevTubeFilter : null;
    if (filterApi && typeof filterApi.scoreVideoLocal === "function") {
      const res = filterApi.scoreVideoLocal({
        title: t,
        channel: c,
        tracks: Array.isArray(filterApi.TOPICS) ? filterApi.TOPICS : [],
        strictMode: true,
        whitelistedNames: whitelistedNames instanceof Set ? whitelistedNames : new Set(),
      });
      if (res && res.decision === "allow") {
        return "edu";
      }
    }

    if (GENERAL_EDU_RE.test(t) && !NON_EDU_NOISE_RE.test(t)) {
      return "edu";
    }

    return "non_edu";
  }

  function ensureDayBucket(rawDay) {
    const d = rawDay && typeof rawDay === "object" ? rawDay : {};
    const videos = d.videos && typeof d.videos === "object" ? { ...d.videos } : {};
    return {
      eduSec: Math.max(0, Number(d.eduSec) || 0),
      musicSec: Math.max(0, Number(d.musicSec) || 0),
      nonEduSec: Math.max(0, Number(d.nonEduSec) || 0),
      videos,
    };
  }

  function catField(cat) {
    if (cat === "edu") return "eduSec";
    if (cat === "music") return "musicSec";
    return "nonEduSec";
  }

  function recordWatchTick(
    stats,
    { videoId = "", title = "", channel = "", category = "non_edu", deltaSec = 5, date = new Date() } = {}
  ) {
    const safeCat = VALID_CAT_IDS.has(category) ? category : "non_edu";
    const inc = Math.max(1, Number(deltaSec) || 5);
    const next = normalizeStats(stats);
    const dayKey = getDateKey(date);
    const day = ensureDayBucket(next.days[dayKey]);

    day[catField(safeCat)] += inc;

    if (videoId) {
      const prev = day.videos[videoId] && typeof day.videos[videoId] === "object" ? day.videos[videoId] : null;
      if (prev && prev.cat && prev.cat !== safeCat) {
        const oldField = catField(prev.cat);
        const moveSec = Math.max(0, Number(prev.sec) || 0);
        day[oldField] = Math.max(0, day[oldField] - moveSec);
        day[catField(safeCat)] += moveSec;
        day.videos[videoId] = { cat: safeCat, sec: moveSec + inc };
      } else {
        day.videos[videoId] = { cat: safeCat, sec: (Number(prev?.sec) || 0) + inc };
      }
    }

    next.days[dayKey] = day;
    if (videoId || title) {
      next.lastWatched = {
        id: videoId || "",
        title: String(title || "").slice(0, 140),
        channel: String(channel || "").slice(0, 80),
        category: safeCat,
        updatedAt: date instanceof Date ? date.getTime() : Date.now(),
      };
    }

    return pruneWatchStats(next, 30, date instanceof Date ? date : new Date());
  }

  function reclassifyVideo(stats, videoId, newCategory) {
    if (!videoId || !VALID_CAT_IDS.has(newCategory)) return normalizeStats(stats);
    const next = normalizeStats(stats);
    next.overrides[videoId] = newCategory;

    for (const [dayKey, rawDay] of Object.entries(next.days)) {
      const day = ensureDayBucket(rawDay);
      const entry = day.videos[videoId];
      if (!entry || typeof entry !== "object") continue;
      const oldCat = VALID_CAT_IDS.has(entry.cat) ? entry.cat : "non_edu";
      const sec = Math.max(0, Number(entry.sec) || 0);
      if (oldCat !== newCategory) {
        day[catField(oldCat)] = Math.max(0, day[catField(oldCat)] - sec);
        day[catField(newCategory)] += sec;
        day.videos[videoId] = { cat: newCategory, sec };
        next.days[dayKey] = day;
      }
    }

    if (next.lastWatched && next.lastWatched.id === videoId) {
      next.lastWatched = { ...next.lastWatched, category: newCategory };
    }
    return pruneWatchStats(next, 30);
  }

  function resetDayStats(stats, date = new Date()) {
    const next = normalizeStats(stats);
    delete next.days[getDateKey(date)];
    return next;
  }

  function aggregateWatchStats(stats, range = "today", now = new Date()) {
    const safe = normalizeStats(stats);
    const isWeek = range === "7d";
    const keys = [];
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const count = isWeek ? 7 : 1;
    for (let i = 0; i < count; i++) {
      const d = new Date(base);
      d.setDate(base.getDate() - i);
      keys.push(getDateKey(d));
    }

    let eduSec = 0;
    let musicSec = 0;
    let nonEduSec = 0;
    const uniqueVideos = new Set();

    for (const k of keys) {
      const raw = safe.days[k];
      if (!raw || typeof raw !== "object") continue;
      eduSec += Math.max(0, Number(raw.eduSec) || 0);
      musicSec += Math.max(0, Number(raw.musicSec) || 0);
      nonEduSec += Math.max(0, Number(raw.nonEduSec) || 0);
      if (raw.videos && typeof raw.videos === "object") {
        for (const vid of Object.keys(raw.videos)) uniqueVideos.add(vid);
      }
    }

    const totalSec = eduSec + musicSec + nonEduSec;
    const secById = { edu: eduSec, music: musicSec, non_edu: nonEduSec };
    const focusPct = totalSec > 0 ? Math.round((eduSec / totalSec) * 100) : 0;

    // Largest-remainder rounding so non-zero percentages sum to 100 when totalSec > 0
    const rawPcts = CATEGORIES.map((c) => (totalSec > 0 ? (secById[c.id] / totalSec) * 100 : 0));
    const floorPcts = rawPcts.map((p) => Math.floor(p));
    let remainder = totalSec > 0 ? 100 - floorPcts.reduce((a, b) => a + b, 0) : 0;
    if (remainder > 0) {
      const order = rawPcts
        .map((p, idx) => ({ idx, frac: p - floorPcts[idx], sec: secById[CATEGORIES[idx].id] }))
        .filter((x) => x.sec > 0)
        .sort((a, b) => b.frac - a.frac);
      for (let i = 0; i < order.length && remainder > 0; i++, remainder--) {
        floorPcts[order[i].idx] += 1;
      }
    }

    const slices = CATEGORIES.map((c, idx) => ({
      id: c.id,
      label: c.label,
      shortLabel: c.shortLabel,
      color: c.color,
      sec: secById[c.id],
      pct: totalSec > 0 ? floorPcts[idx] : 0,
    }));

    return {
      range: isWeek ? "7d" : "today",
      eduSec,
      musicSec,
      nonEduSec,
      totalSec,
      videoCount: uniqueVideos.size,
      focusPct,
      slices,
    };
  }

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) el.setAttribute(k, String(v));
      }
    }
    return el;
  }

  function domEl(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === "className") el.className = v;
        else if (k === "textContent") el.textContent = v;
        else if (k === "dataset" && typeof v === "object") {
          for (const [dk, dv] of Object.entries(v)) el.dataset[dk] = String(dv);
        } else if (k === "style" && typeof v === "object") {
          for (const [sk, sv] of Object.entries(v)) el.style[sk] = String(sv);
        } else if (k === "on" && typeof v === "object") {
          for (const [ev, fn] of Object.entries(v)) {
            if (typeof fn === "function") el.addEventListener(ev, fn);
          }
        } else {
          el.setAttribute(k, String(v));
        }
      }
    }
    for (const child of children) {
      if (child === undefined || child === null || child === false) continue;
      el.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    }
    return el;
  }

  function computeSegmentGeometry(slices, totalSec, circumference, gapPx) {
    const active = slices.filter((s) => s.sec > 0);
    if (active.length === 0 || totalSec <= 0) return [];
    const effectiveGap = active.length > 1 ? gapPx : 0;
    const totalGap = effectiveGap * active.length;
    const available = Math.max(0, circumference - totalGap);
    const minArc = Math.min(6, (available / active.length) * 0.25);

    const lengths = active.map((s) => (s.sec / totalSec) * available);
    let deficit = 0;
    const flexible = [];
    for (let i = 0; i < lengths.length; i++) {
      if (lengths[i] < minArc) {
        deficit += minArc - lengths[i];
        lengths[i] = minArc;
      } else {
        flexible.push(i);
      }
    }
    if (deficit > 0 && flexible.length > 0) {
      const flexTotal = flexible.reduce((sum, i) => sum + (lengths[i] - minArc), 0);
      if (flexTotal > 0) {
        for (const i of flexible) {
          const room = lengths[i] - minArc;
          lengths[i] -= deficit * (room / flexTotal);
        }
      }
    }

    let cursor = effectiveGap / 2;
    return active.map((slice, i) => {
      const arc = Math.max(0, lengths[i]);
      const seg = {
        ...slice,
        arc,
        offset: -cursor,
      };
      cursor += arc + effectiveGap;
      return seg;
    });
  }

  function buildMiniRingSvg(summary, size = 16) {
    const r = 6;
    const stroke = 2.4;
    const c = 2 * Math.PI * r;
    const svg = svgEl("svg", {
      viewBox: "0 0 16 16",
      width: size,
      height: size,
      class: "dt-wb-mini-svg",
      "aria-hidden": "true",
    });

    const g = svgEl("g", { transform: "rotate(-90 8 8)" });
    g.appendChild(
      svgEl("circle", {
        cx: 8,
        cy: 8,
        r,
        fill: "none",
        stroke: "currentColor",
        "stroke-opacity": "0.18",
        "stroke-width": stroke,
      })
    );

    const slices = Array.isArray(summary?.slices) ? summary.slices : [];
    const total = Number(summary?.totalSec) || 0;
    const segs = computeSegmentGeometry(slices, total, c, 1.4);
    for (const seg of segs) {
      g.appendChild(
        svgEl("circle", {
          cx: 8,
          cy: 8,
          r,
          fill: "none",
          stroke: seg.color,
          "stroke-width": stroke,
          "stroke-linecap": "butt",
          "stroke-dasharray": `${seg.arc.toFixed(2)} ${(c - seg.arc).toFixed(2)}`,
          "stroke-dashoffset": seg.offset.toFixed(2),
        })
      );
    }

    svg.appendChild(g);
    return svg;
  }

  function buildWellbeingWidget({
    stats,
    blockedToday = 0,
    range = "today",
    compact = false,
    onRangeChange,
    onResetToday,
    onReclassify,
    onClose,
  } = {}) {
    const safeStats = normalizeStats(stats);
    const activeRange = range === "7d" ? "7d" : "today";
    const summary = aggregateWatchStats(safeStats, activeRange);
    const todaySummary = activeRange === "today" ? summary : aggregateWatchStats(safeStats, "today");

    const rangeLabel = activeRange === "7d" ? "Last 7 days" : "Today";
    const ringSize = compact ? 156 : 192;
    const r = 78;
    const strokeW = compact ? 16 : 15;
    const c = 2 * Math.PI * r;
    const gapPx = summary.slices.filter((s) => s.sec > 0).length > 1 ? 5 : 0;
    const segs = computeSegmentGeometry(summary.slices, summary.totalSec, c, gapPx);

    // Header
    const btnToday = domEl("button", {
      type: "button",
      className: `dt-seg-btn${activeRange === "today" ? " dt-active" : ""}`,
      "aria-pressed": activeRange === "today" ? "true" : "false",
      textContent: "Today",
      on: {
        click: () => {
          if (activeRange !== "today" && typeof onRangeChange === "function") onRangeChange("today");
        },
      },
    });
    const btnWeek = domEl("button", {
      type: "button",
      className: `dt-seg-btn${activeRange === "7d" ? " dt-active" : ""}`,
      "aria-pressed": activeRange === "7d" ? "true" : "false",
      textContent: "7 Days",
      on: {
        click: () => {
          if (activeRange !== "7d" && typeof onRangeChange === "function") onRangeChange("7d");
        },
      },
    });

    let resetBtn = null;
    if (todaySummary.totalSec > 0 && typeof onResetToday === "function") {
      let confirming = false;
      let confirmTimer = null;
      resetBtn = domEl("button", {
        type: "button",
        className: "dt-wb-reset-btn",
        title: "Reset today",
        "aria-label": "Reset today",
        textContent: compact ? "Reset" : "Reset today",
        on: {
          click: () => {
            if (!confirming) {
              confirming = true;
              resetBtn.textContent = "Confirm?";
              resetBtn.classList.add("dt-wb-reset-confirm");
              confirmTimer = setTimeout(() => {
                confirming = false;
                if (resetBtn) {
                  resetBtn.textContent = compact ? "Reset" : "Reset today";
                  resetBtn.classList.remove("dt-wb-reset-confirm");
                }
              }, 3000);
              return;
            }
            if (confirmTimer) clearTimeout(confirmTimer);
            confirming = false;
            onResetToday();
          },
        },
      });
    }

    const closeBtn =
      typeof onClose === "function"
        ? domEl("button", {
            type: "button",
            className: "dt-modal-close",
            "aria-label": "Close Watch Wellbeing",
            textContent: "\u00d7",
            on: { click: () => onClose() },
          })
        : null;

    const headControls = domEl(
      "div",
      { className: "dt-wb-head-actions" },
      resetBtn,
      domEl("div", { className: "dt-seg", role: "group", "aria-label": "Watch time range" }, btnToday, btnWeek),
      closeBtn
    );

    const header = domEl(
      "div",
      { className: "dt-wb-head" },
      domEl("div", { className: "dt-wb-title", textContent: "Watch Wellbeing" }),
      headControls
    );

    // Center readout elements (updated on hover/focus)
    const centerLabel = domEl("div", { className: "dt-wb-center-label", textContent: rangeLabel });
    const centerVal = domEl("div", {
      className: "dt-wb-center-val",
      textContent: formatRingCenterDuration(summary.totalSec),
    });
    const centerSub = domEl("div", {
      className: "dt-wb-center-sub",
      textContent: summary.totalSec > 0 ? `${summary.focusPct}% educational` : "No playback yet",
    });

    const segEls = new Map();
    const rowEls = new Map();

    function setActiveCategory(catId) {
      const target = catId ? summary.slices.find((s) => s.id === catId) : null;
      if (target) {
        centerLabel.textContent = target.label;
        centerVal.textContent = formatRingCenterDuration(target.sec);
        centerSub.textContent =
          summary.totalSec > 0
            ? `${target.pct}% of ${activeRange === "7d" ? "7 days" : "today"}`
            : "0% recorded";
      } else {
        centerLabel.textContent = rangeLabel;
        centerVal.textContent = formatRingCenterDuration(summary.totalSec);
        centerSub.textContent = summary.totalSec > 0 ? `${summary.focusPct}% educational` : "No playback yet";
      }

      for (const [id, el] of segEls.entries()) {
        el.classList.toggle("dt-wb-seg-active", id === catId);
        el.classList.toggle("dt-wb-seg-dim", Boolean(catId) && id !== catId);
      }
      for (const [id, el] of rowEls.entries()) {
        el.classList.toggle("dt-wb-row-active", id === catId);
        el.classList.toggle("dt-wb-row-dim", Boolean(catId) && id !== catId);
      }
    }

    // SVG Segmented Donut Ring
    const svg = svgEl("svg", {
      viewBox: "0 0 200 200",
      width: ringSize,
      height: ringSize,
      class: "dt-wb-svg",
      role: "img",
      "aria-label": `${rangeLabel} watch time: ${formatRingCenterDuration(summary.totalSec)}. ${summary.slices
        .map((s) => `${s.label} ${formatWatchDuration(s.sec)} (${s.pct}%)`)
        .join(", ")}`,
    });

    const ringGroup = svgEl("g", { transform: "rotate(-90 100 100)" });
    ringGroup.appendChild(
      svgEl("circle", {
        cx: 100,
        cy: 100,
        r,
        fill: "none",
        class: "dt-wb-track",
        "stroke-width": strokeW,
      })
    );

    for (const seg of segs) {
      const circle = svgEl("circle", {
        cx: 100,
        cy: 100,
        r,
        fill: "none",
        stroke: seg.color,
        "stroke-width": strokeW,
        "stroke-linecap": "butt",
        "stroke-dasharray": `${seg.arc.toFixed(2)} ${(c - seg.arc).toFixed(2)}`,
        "stroke-dashoffset": seg.offset.toFixed(2),
        class: "dt-wb-seg",
        role: "button",
        tabindex: "0",
        "aria-label": `${seg.label}: ${formatWatchDuration(seg.sec)} (${seg.pct}%)`,
      });
      circle.addEventListener("mouseenter", () => setActiveCategory(seg.id));
      circle.addEventListener("mouseleave", () => setActiveCategory(null));
      circle.addEventListener("focus", () => setActiveCategory(seg.id));
      circle.addEventListener("blur", () => setActiveCategory(null));
      ringGroup.appendChild(circle);
      segEls.set(seg.id, circle);
    }

    svg.appendChild(ringGroup);

    const ringWrap = domEl(
      "div",
      { className: "dt-wb-ring-wrap" },
      svg,
      domEl("div", { className: "dt-wb-center" }, centerLabel, centerVal, centerSub)
    );

    // Aligned 3-row category legend
    const legendRows = summary.slices.map((slice) => {
      const barFill = domEl("span", {
        className: "dt-wb-bar-fill",
        style: {
          width: `${summary.totalSec > 0 ? slice.pct : 0}%`,
          backgroundColor: slice.color,
        },
      });
      const row = domEl(
        "div",
        {
          className: "dt-wb-row",
          role: "button",
          tabindex: "0",
          "aria-label": `${slice.label}: ${formatWatchDuration(slice.sec)}, ${slice.pct}%`,
          on: {
            mouseenter: () => setActiveCategory(slice.id),
            mouseleave: () => setActiveCategory(null),
            focus: () => setActiveCategory(slice.id),
            blur: () => setActiveCategory(null),
          },
        },
        domEl("span", { className: "dt-wb-dot", style: { backgroundColor: slice.color } }),
        domEl("span", { className: "dt-wb-label", textContent: slice.label }),
        domEl("span", { className: "dt-wb-bar-track", "aria-hidden": "true" }, barFill),
        domEl("span", { className: "dt-wb-dur", textContent: formatWatchDuration(slice.sec) }),
        domEl("span", { className: "dt-wb-pct", textContent: `${slice.pct}%` })
      );
      rowEls.set(slice.id, row);
      return row;
    });

    const legend = domEl("div", { className: "dt-wb-legend" }, ...legendRows);

    // Key metrics row (mirroring Digital Wellbeing bottom summary metrics)
    const metricItems = [
      domEl(
        "div",
        { className: "dt-wb-metric" },
        domEl("div", {
          className: "dt-wb-metric-val",
          textContent: summary.totalSec > 0 ? `${summary.focusPct}%` : "—",
        }),
        domEl("div", { className: "dt-wb-metric-label", textContent: "Focus score" })
      ),
      domEl(
        "div",
        { className: "dt-wb-metric" },
        domEl("div", { className: "dt-wb-metric-val", textContent: String(summary.videoCount) }),
        domEl("div", { className: "dt-wb-metric-label", textContent: "Videos" })
      ),
    ];

    if (!compact || blockedToday > 0) {
      metricItems.push(
        domEl(
          "div",
          { className: "dt-wb-metric" },
          domEl("div", { className: "dt-wb-metric-val", textContent: String(Math.max(0, Number(blockedToday) || 0)) }),
          domEl("div", { className: "dt-wb-metric-label", textContent: "Blocked" })
        )
      );
    }

    const metrics = domEl("div", { className: "dt-wb-metrics" }, ...metricItems);

    const emptyNotice =
      summary.totalSec === 0
        ? domEl("div", {
            className: "dt-wb-empty",
            textContent: "Play a video on YouTube to track today's watch cycle",
          })
        : null;

    // Quick reclassify bar for last watched video
    let lastBar = null;
    if (safeStats.lastWatched?.id && typeof onReclassify === "function") {
      const lw = safeStats.lastWatched;
      const lwCat = VALID_CAT_IDS.has(lw.category) ? lw.category : "non_edu";
      const catBtns = CATEGORIES.map((cItem) =>
        domEl("button", {
          type: "button",
          className: `dt-seg-btn dt-wb-reclass-btn${lwCat === cItem.id ? " dt-active" : ""}`,
          textContent: cItem.shortLabel,
          "aria-pressed": lwCat === cItem.id ? "true" : "false",
          on: {
            click: () => {
              if (lwCat !== cItem.id) onReclassify(lw.id, cItem.id);
            },
          },
        })
      );
      lastBar = domEl(
        "div",
        { className: "dt-wb-last" },
        domEl(
          "div",
          { className: "dt-wb-last-info" },
          domEl("span", { className: "dt-wb-last-tag", textContent: "Last watched" }),
          domEl("span", {
            className: "dt-wb-last-title",
            title: lw.title || lw.id,
            textContent: lw.title || lw.id,
          })
        ),
        domEl("div", { className: "dt-seg dt-wb-reclass-seg", role: "group", "aria-label": "Reclassify last watched video" }, ...catBtns)
      );
    }

    const details = domEl("div", { className: "dt-wb-details" }, legend, emptyNotice, metrics);
    const body = domEl("div", { className: "dt-wb-body" }, ringWrap, details);

    return domEl(
      "section",
      { className: `dt-wb-card${compact ? " dt-wb-compact" : ""}`, "aria-label": "Watch Wellbeing" },
      header,
      body,
      lastBar
    );
  }

  const api = {
    CATEGORIES,
    CATEGORY_MAP,
    getDateKey,
    formatWatchDuration,
    formatRingCenterDuration,
    createEmptyStats,
    pruneWatchStats,
    classifyWatchCategory,
    recordWatchTick,
    reclassifyVideo,
    resetDayStats,
    aggregateWatchStats,
    buildMiniRingSvg,
    buildWellbeingWidget,
  };

  if (typeof window !== "undefined") {
    window.DevTubeWellbeing = api;
  }
})();
