(() => {
  const RSS_TTL_MS = 20 * 60 * 1000;
  const DISCOVERY_TTL_MS = 15 * 60 * 1000;
  const AI_CACHE_MAX = 1500;
  const RSS_CONCURRENCY = 6;
  const GEMINI_ENDPOINT =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

  const XML_ENTITIES = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
  };

  function decodeXml(str) {
    if (!str) return "";
    return str.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, code) => {
      if (code.startsWith("#x")) {
        const cp = parseInt(code.slice(2), 16);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
      }
      if (code.startsWith("#")) {
        const cp = parseInt(code.slice(1), 10);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
      }
      return XML_ENTITIES[code] ?? match;
    });
  }

  function extractTag(block, tagName) {
    const escaped = tagName.replace(":", "\\:");
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i");
    const m = block.match(re);
    return m ? decodeXml(m[1].trim()) : "";
  }

  function parseAtomFeed(xmlText, channelMeta) {
    if (!xmlText || typeof xmlText !== "string") return [];
    const entries = xmlText.match(/<entry\b[^>]*>[\s\S]*?<\/entry>/gi) || [];
    const feedTitle = extractTag(xmlText.split(/<entry\b/i)[0] || "", "title");
    const videos = [];

    for (const entry of entries) {
      const videoId = extractTag(entry, "yt:videoId");
      if (!videoId || !/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) continue;

      const title = extractTag(entry, "title") || "Untitled video";
      const published = extractTag(entry, "published") || "";
      const authorBlock = entry.match(/<author\b[^>]*>([\s\S]*?)<\/author>/i)?.[1] || "";
      const authorName = extractTag(authorBlock, "name") || feedTitle || channelMeta.name || "Unknown";

      const linkMatch = entry.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i)
        || entry.match(/<link\b[^>]*href=["']([^"']+)["']/i);
      const rawUrl = linkMatch ? decodeXml(linkMatch[1]) : `https://www.youtube.com/watch?v=${videoId}`;
      const isShort = /\/shorts\//i.test(rawUrl) || /\b#shorts?\b/i.test(title);
      const safeUrl = rawUrl.startsWith("https://www.youtube.com/")
        ? rawUrl
        : `https://www.youtube.com/watch?v=${videoId}`;

      videos.push({
        id: videoId,
        title,
        channelName: channelMeta.name || authorName,
        channelId: channelMeta.id,
        topic: channelMeta.topic || "CS & Systems",
        url: safeUrl,
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        published,
        isShort,
      });
    }

    return videos;
  }

  function storageGet(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }

  function storageSet(obj) {
    return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
  }

  function storageRemove(keys) {
    return new Promise((resolve) => chrome.storage.local.remove(keys, resolve));
  }

  async function fetchChannelRss(channel) {
    if (!channel?.id || !/^UC[A-Za-z0-9_-]{22}$/.test(channel.id)) {
      throw new Error(`Invalid channel ID: ${channel?.id || "missing"}`);
    }
    const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channel.id)}`;
    const res = await fetch(rssUrl, { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`RSS HTTP ${res.status} for ${channel.name || channel.id}`);
    }
    const xml = await res.text();
    return parseAtomFeed(xml, channel);
  }

  async function handleFetchRss({ channels = [], hideShorts = true, forceRefresh = false } = {}) {
    const cacheData = await storageGet(["devtubeRssCache"]);
    const cache = cacheData.devtubeRssCache;
    const channelSig = channels.map((c) => `${c.id}:${c.topic}`).sort().join("|");

    if (
      !forceRefresh &&
      cache &&
      cache.sig === channelSig &&
      Array.isArray(cache.videos) &&
      Date.now() - (cache.updatedAt || 0) < RSS_TTL_MS
    ) {
      const filtered = hideShorts ? cache.videos.filter((v) => !v.isShort) : cache.videos;
      return { ok: true, videos: filtered, updatedAt: cache.updatedAt, cached: true, errors: [] };
    }

    const videos = [];
    const errors = [];
    const queue = [...channels];

    async function worker() {
      while (queue.length > 0) {
        const ch = queue.shift();
        try {
          const items = await fetchChannelRss(ch);
          videos.push(...items);
        } catch (err) {
          errors.push(err.message || String(err));
        }
      }
    }

    const workers = Array.from({ length: Math.min(RSS_CONCURRENCY, Math.max(queue.length, 1)) }, () => worker());
    await Promise.all(workers);

    // Deduplicate by video id and sort newest first
    const seen = new Set();
    const unique = [];
    for (const v of videos) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      unique.push(v);
    }
    unique.sort((a, b) => (Date.parse(b.published) || 0) - (Date.parse(a.published) || 0));

    const updatedAt = Date.now();
    await storageSet({
      devtubeRssCache: { sig: channelSig, videos: unique, updatedAt },
    });

    const filtered = hideShorts ? unique.filter((v) => !v.isShort) : unique;
    return { ok: true, videos: filtered, updatedAt, cached: false, errors };
  }

  function normalizeChannelInput(rawInput) {
    const raw = (rawInput || "").trim();
    if (!raw) return null;
    if (/^UC[A-Za-z0-9_-]{22}$/.test(raw)) {
      return { id: raw, url: `https://www.youtube.com/channel/${raw}` };
    }
    if (/^@[A-Za-z0-9._-]+$/.test(raw)) {
      return { id: null, url: `https://www.youtube.com/${raw}` };
    }
    if (/^https?:\/\/(www\.)?youtube\.com\//i.test(raw)) {
      const idMatch = raw.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})/i);
      if (idMatch) {
        return { id: idMatch[1], url: `https://www.youtube.com/channel/${idMatch[1]}` };
      }
      return { id: null, url: raw.split("?")[0] };
    }
    return { id: null, url: `https://www.youtube.com/@${raw.replace(/^@/, "")}` };
  }

  async function handleResolveChannel({ input, topic = "CS & Systems" } = {}) {
    const target = normalizeChannelInput(input);
    if (!target) return { ok: false, error: "Enter a @handle, YouTube channel URL, or UC... ID." };

    let channelId = target.id;
    let channelName = "";

    if (!channelId) {
      const res = await fetch(target.url, { cache: "no-store" });
      if (!res.ok) return { ok: false, error: `Could not reach channel (${res.status}).` };
      const html = await res.text();
      const idMatch =
        html.match(/"externalId":"(UC[A-Za-z0-9_-]{22})"/) ||
        html.match(/channel\/(UC[A-Za-z0-9_-]{22})/);
      if (!idMatch) return { ok: false, error: "Could not find a YouTube channel ID on that page." };
      channelId = idMatch[1];

      const nameMatch =
        html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i) ||
        html.match(/"channelMetadataRenderer":\{"title":"([^"]+)"/);
      channelName = nameMatch ? decodeXml(nameMatch[1]) : "";
    }

    // Verify RSS feed works
    const rssRes = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, {
      cache: "no-store",
    });
    if (!rssRes.ok) {
      return { ok: false, error: `RSS feed check failed (${rssRes.status}).` };
    }
    const xml = await rssRes.text();
    const feedTitle = extractTag(xml.split(/<entry\b/i)[0] || "", "title");
    const finalName = channelName || feedTitle || channelId;

    return {
      ok: true,
      channel: { id: channelId, name: finalName, topic },
    };
  }

  function extractJsonObject(raw) {
    const trimmed = (raw || "").trim();
    const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) return fence[1].trim();
    const s = trimmed.indexOf("{");
    const e = trimmed.lastIndexOf("}");
    if (s !== -1 && e > s) return trimmed.slice(s, e + 1);
    return trimmed;
  }

  function pruneCache(cacheObj) {
    const keys = Object.keys(cacheObj);
    if (keys.length <= AI_CACHE_MAX) return cacheObj;
    const sorted = keys.sort((a, b) => (cacheObj[a]?.ts || 0) - (cacheObj[b]?.ts || 0));
    const removeCount = keys.length - AI_CACHE_MAX;
    for (let i = 0; i < removeCount; i++) {
      delete cacheObj[sorted[i]];
    }
    return cacheObj;
  }

  async function handleAiClassify({ items = [], profile = null } = {}) {
    if (!Array.isArray(items) || items.length === 0) {
      return { ok: true, verdicts: {} };
    }

    const stored = await storageGet(["devtubeGeminiKey", "devtubeAiCache"]);
    const apiKey = (stored.devtubeGeminiKey || "").trim();
    if (!apiKey) {
      return { ok: false, reason: "no_key", verdicts: {} };
    }

    const cache = stored.devtubeAiCache && typeof stored.devtubeAiCache === "object"
      ? stored.devtubeAiCache
      : {};

    const majorLabel = (profile?.majorLabel || profile?.major || "Computer Science").slice(0, 60);
    const trackList = Array.isArray(profile?.tracks) && profile.tracks.length > 0
      ? [...profile.tracks].sort()
      : ["CS & DSA", "AI / ML", "CybS"];
    const profileKey = `${(profile?.major || "cs").slice(0, 20)}:${trackList.join(",")}`;

    const verdicts = {};
    const uncached = [];

    for (const item of items) {
      if (!item?.id) continue;
      const cacheKey = `${profileKey}::${item.id}`;
      const hit = cache[cacheKey];
      if (hit && typeof hit.allow === "boolean") {
        verdicts[item.id] = { allow: hit.allow, reason: hit.reason || "Cached AI verdict" };
      } else {
        uncached.push({ id: item.id, title: String(item.title || "").slice(0, 140), channel: String(item.channel || "").slice(0, 60) });
      }
    }

    if (uncached.length === 0) {
      return { ok: true, verdicts, fromCache: true };
    }

    const BATCH_SIZE = 25;
    for (let i = 0; i < uncached.length; i += BATCH_SIZE) {
      const batch = uncached.slice(i, i + BATCH_SIZE);
      const prompt = [
        `You are a strict YouTube feed gatekeeper for a student/researcher.`,
        `Major: ${majorLabel}. Allowed combined tracks: ${trackList.join(", ")}.`,
        `Mark allow=true ONLY if the video genuinely teaches, builds, or researches topics in these tracks (${trackList.join(", ")}) or foundational mathematics, physics, or academic research supporting them.`,
        "Mark allow=false for entertainment, chess, music, religion/spirituality, clickbait using 'AI' in a non-technical story, gaming, vlogs, memes, politics, or lifestyle.",
        'Return ONLY a JSON object mapping each video id to { "allow": boolean, "reason": "short 3-5 word reason" }.',
        "Videos:",
        JSON.stringify(batch),
      ].join("\n\n");

      const res = await fetch(GEMINI_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.0,
            responseMimeType: "application/json",
          },
        }),
      });

      if (!res.ok) {
        return { ok: false, reason: `api_error_${res.status}`, verdicts };
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      let parsed;
      try {
        parsed = JSON.parse(extractJsonObject(text));
      } catch {
        return { ok: false, reason: "parse_error", verdicts };
      }

      const now = Date.now();
      for (const item of batch) {
        const entry = parsed?.[item.id];
        if (!entry || typeof entry.allow !== "boolean") continue;
        const reason = typeof entry.reason === "string" ? entry.reason.slice(0, 60) : (entry.allow ? "AI: Study match" : "AI: Non-study");
        cache[`${profileKey}::${item.id}`] = { allow: entry.allow, reason, ts: now };
        verdicts[item.id] = { allow: entry.allow, reason };
      }
    }

    await storageSet({ devtubeAiCache: pruneCache(cache) });
    return { ok: true, verdicts, fromCache: false };
  }

  function parseViewCount(text) {
    if (!text || typeof text !== "string") return 0;
    const clean = text.replace(/,/g, "").trim();
    const m = clean.match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
    if (!m) return 0;
    const num = parseFloat(m[1]);
    if (!Number.isFinite(num)) return 0;
    const unit = (m[2] || "").toUpperCase();
    if (unit === "B") return Math.round(num * 1e9);
    if (unit === "M") return Math.round(num * 1e6);
    if (unit === "K") return Math.round(num * 1e3);
    return Math.round(num);
  }

  function parseDurationSec(text) {
    if (!text || typeof text !== "string") return null;
    const clean = text.trim();
    if (!/^\d{1,2}(:\d{2}){1,2}$/.test(clean)) return null;
    const parts = clean.split(":").map((n) => parseInt(n, 10));
    if (parts.some((n) => !Number.isFinite(n))) return null;
    return parts.length === 2
      ? parts[0] * 60 + parts[1]
      : parts[0] * 3600 + parts[1] * 60 + parts[2];
  }

  function safeAvatarUrl(raw) {
    if (typeof raw !== "string") return "";
    if (raw.startsWith("https://yt3.ggpht.com/") || raw.startsWith("https://yt3.googleusercontent.com/")) {
      return raw;
    }
    return "";
  }

  function extractDiscoveryVideos(html, topic = "") {
    if (!html || typeof html !== "string") return [];
    const m =
      html.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/) ||
      html.match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    if (!m) return [];

    let data;
    try {
      data = JSON.parse(m[1]);
    } catch {
      return [];
    }

    const videos = [];
    const seen = new Set();

    function walk(obj) {
      if (!obj || typeof obj !== "object") return;
      if (obj.videoRenderer && obj.videoRenderer.videoId) {
        const v = obj.videoRenderer;
        const id = v.videoId;
        if (!/^[A-Za-z0-9_-]{11}$/.test(id) || seen.has(id)) return;
        const title = (v.title?.runs?.map((r) => r.text).join("") || v.title?.simpleText || "").trim();
        if (!title) return;
        const duration = v.lengthText?.simpleText || "";
        const durationSec = parseDurationSec(duration);
        if (durationSec !== null && durationSec < 120) return; // Skip Shorts / micro-clips
        const rawViews = v.shortViewCountText?.simpleText || v.viewCountText?.simpleText || "";
        const viewsNum = parseViewCount(rawViews);
        if (viewsNum < 1000) return; // Skip ultra-low-signal spam
        const channelName = (v.ownerText?.runs?.[0]?.text || v.shortBylineText?.runs?.[0]?.text || "Unknown").trim();
        const rawAv = v.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails?.[0]?.url || "";
        const published = (v.publishedTimeText?.simpleText || "").trim();
        const viewsText = rawViews ? (/\bview/i.test(rawViews) ? rawViews : `${rawViews} views`) : "";
        seen.add(id);
        videos.push({
          id,
          title,
          channelName,
          avatar: safeAvatarUrl(rawAv),
          viewsText,
          viewsNum,
          published,
          duration,
          topic,
          url: `https://www.youtube.com/watch?v=${id}`,
          thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        });
        return;
      }
      if (Array.isArray(obj)) {
        for (const item of obj) walk(item);
      } else {
        for (const val of Object.values(obj)) walk(val);
      }
    }

    walk(data);
    return videos;
  }

  const ALLOWED_DISCOVERY_SP = new Set(["EgQIBBAB", "EgQIBRAB", "EgIQAQ%253D%253D"]);

  async function handleFetchDiscovery({
    queries = [],
    sp = "EgQIBBAB",
    excludeIds = [],
    forceRefresh = false,
  } = {}) {
    const cleanQueries = (Array.isArray(queries) ? queries : [])
      .filter((x) => x && typeof x.q === "string" && x.q.trim().length > 2)
      .slice(0, 4);
    if (cleanQueries.length === 0) {
      return { ok: true, videos: [], sp: "EgQIBBAB", cached: false };
    }

    const safeSp = ALLOWED_DISCOVERY_SP.has(sp) ? sp : "EgQIBBAB";
    const excludeSet = new Set(Array.isArray(excludeIds) ? excludeIds.filter((id) => typeof id === "string") : []);
    const sig = `${safeSp}||${cleanQueries.map((x) => `${x.topic || ""}:${x.q.trim().toLowerCase()}`).sort().join("|")}`;

    if (!forceRefresh && excludeSet.size === 0) {
      const stored = await storageGet(["devtubeDiscoveryCache"]);
      const cache = stored.devtubeDiscoveryCache;
      if (
        cache &&
        cache.sig === sig &&
        Array.isArray(cache.videos) &&
        Date.now() - (cache.updatedAt || 0) < DISCOVERY_TTL_MS
      ) {
        return { ok: true, videos: cache.videos, sp: safeSp, updatedAt: cache.updatedAt, cached: true };
      }
    }

    const buckets = new Map();
    const queue = [...cleanQueries];
    async function worker() {
      while (queue.length > 0) {
        const { q, topic } = queue.shift();
        const key = q.trim().toLowerCase();
        try {
          const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=${safeSp}`;
          const res = await fetch(url, {
            cache: "no-store",
            headers: { "Accept-Language": "en-US,en;q=0.9" },
          });
          if (!res.ok) continue;
          const html = await res.text();
          buckets.set(key, extractDiscoveryVideos(html, topic || ""));
        } catch {
          buckets.set(key, []);
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(3, cleanQueries.length) }, () => worker()));

    // Round-robin interleave across query buckets so every row mixes unique CS topics & creators
    const bucketLists = cleanQueries.map((x) => buckets.get(x.q.trim().toLowerCase()) || []);
    const seen = new Set(excludeSet);
    const perChannel = new Map();
    const balanced = [];
    let round = 0;

    while (balanced.length < 28) {
      let pickedAny = false;
      for (const list of bucketLists) {
        while (round < list.length) {
          const v = list[round];
          const chKey = (v.channelName || "").toLowerCase();
          if (seen.has(v.id) || (perChannel.get(chKey) || 0) >= 2) {
            list.splice(round, 1);
            continue;
          }
          seen.add(v.id);
          perChannel.set(chKey, (perChannel.get(chKey) || 0) + 1);
          balanced.push(v);
          pickedAny = true;
          break;
        }
        if (balanced.length >= 28) break;
      }
      if (!pickedAny) break;
      round++;
    }

    const updatedAt = Date.now();
    if (excludeSet.size === 0) {
      await storageSet({ devtubeDiscoveryCache: { sig, videos: balanced, updatedAt } });
    }
    return { ok: true, videos: balanced, sp: safeSp, updatedAt, cached: false };
  }

  // --- Pipelined 2-Tab /search Bulk Subscribe Orchestrator ---
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let bulkSubState = {
    running: false,
    cancelled: false,
    workerTabIds: [],
    originTabId: null,
    total: 0,
    done: 0,
    subscribed: 0,
    already: 0,
    failed: 0,
    currentName: "",
    lastError: "",
  };

  function publicBulkSubState() {
    return {
      running: bulkSubState.running,
      cancelled: bulkSubState.cancelled,
      total: bulkSubState.total,
      done: bulkSubState.done,
      subscribed: bulkSubState.subscribed,
      already: bulkSubState.already,
      failed: bulkSubState.failed,
      currentName: bulkSubState.currentName,
      lastError: bulkSubState.lastError,
    };
  }

  function broadcastBulkSubProgress() {
    if (!bulkSubState.originTabId || !chrome?.tabs?.sendMessage) return;
    chrome.tabs.sendMessage(
      bulkSubState.originTabId,
      { type: "BULK_SUB_PROGRESS", state: publicBulkSubState() },
      () => { void chrome.runtime.lastError; }
    );
  }

  async function closeWorkerTabs() {
    const ids = [...(bulkSubState.workerTabIds || [])];
    bulkSubState.workerTabIds = [];
    for (const tid of ids) {
      try {
        await chrome.tabs.remove(tid);
      } catch {
        // Tab may already be closed
      }
    }
  }

  async function sendTabMessageWithRetry(tabId, msg, retries = 25, delayMs = 220) {
    for (let i = 0; i < retries; i++) {
      if (bulkSubState.cancelled) return { ok: false, reason: "Cancelled" };
      const res = await new Promise((resolve) => {
        chrome.tabs.sendMessage(tabId, msg, (r) => {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(r || null);
        });
      });
      if (res) return res;
      await sleep(delayMs);
    }
    return { ok: false, reason: "Channel page did not respond" };
  }

  async function runBulkSubscribe(rawChannels, originTabId) {
    if (bulkSubState.running) return;
    const seen = new Set();
    const list = [];
    for (const c of Array.isArray(rawChannels) ? rawChannels : []) {
      if (!c?.id || !/^UC[A-Za-z0-9_-]{22}$/.test(c.id) || seen.has(c.id)) continue;
      seen.add(c.id);
      list.push({ id: c.id, name: String(c.name || c.id).slice(0, 80) });
      if (list.length >= 100) break;
    }
    if (list.length === 0) return;

    bulkSubState = {
      running: true,
      cancelled: false,
      workerTabIds: [],
      originTabId: originTabId || null,
      total: list.length,
      done: 0,
      subscribed: 0,
      already: 0,
      failed: 0,
      currentName: list[0].name,
      lastError: "",
    };
    broadcastBulkSubProgress();

    const channelUrl = (id) => `https://www.youtube.com/channel/${id}/search`;
    const workerCount = Math.min(2, list.length);
    let consecutiveFailures = 0;
    let adaptiveExtraMs = 0;
    let newSubCount = 0;

    try {
      // Open up to 2 lightweight background worker tabs and pre-warm first 2 channels
      for (let w = 0; w < workerCount; w++) {
        const tab = await chrome.tabs.create({ url: channelUrl(list[w].id), active: false });
        if (tab?.id) bulkSubState.workerTabIds.push(tab.id);
      }
      if (bulkSubState.workerTabIds.length === 0) {
        throw new Error("Could not open background worker tab");
      }

      const stored = await storageGet(["devtubeSubscribedIds"]);
      const subSet = new Set(Array.isArray(stored.devtubeSubscribedIds) ? stored.devtubeSubscribedIds : []);

      // Brief head-start so tab 0's document begins loading before first poll
      await sleep(350);

      for (let i = 0; i < list.length; i++) {
        if (bulkSubState.cancelled) break;
        const ch = list[i];
        const tabId = bulkSubState.workerTabIds[i % bulkSubState.workerTabIds.length];
        bulkSubState.currentName = ch.name;
        broadcastBulkSubProgress();

        const res = await sendTabMessageWithRetry(tabId, {
          type: "DO_SUBSCRIBE_CHANNEL",
          channelId: ch.id,
        });

        // Pipeline: immediately prefetch next channel in this tab while pacing cooldown runs
        const prefetchIdx = i + bulkSubState.workerTabIds.length;
        if (!bulkSubState.cancelled && prefetchIdx < list.length) {
          try {
            chrome.tabs.update(tabId, { url: channelUrl(list[prefetchIdx].id) }, () => {
              void chrome.runtime.lastError;
            });
          } catch {
            // Worker tab closed mid-run
          }
        }

        let didSubscribeNew = false;
        if (res?.ok) {
          consecutiveFailures = 0;
          if (res.status === "already_subscribed") {
            bulkSubState.already++;
          } else {
            bulkSubState.subscribed++;
            newSubCount++;
            didSubscribeNew = true;
          }
          subSet.add(ch.id);
          await storageSet({ devtubeSubscribedIds: [...subSet] });
        } else {
          bulkSubState.failed++;
          consecutiveFailures++;
          adaptiveExtraMs = Math.min(6000, adaptiveExtraMs + 1500);
          bulkSubState.lastError = res?.reason || "Subscribe failed";
          if (consecutiveFailures >= 3) {
            bulkSubState.lastError = "Stopped after 3 consecutive failures (YouTube daily limit or sign-in required)";
            bulkSubState.done++;
            broadcastBulkSubProgress();
            break;
          }
        }

        bulkSubState.done++;
        broadcastBulkSubProgress();

        // Adaptive safe pacing ONLY after real new subscribe clicks (already_subscribed is instant!)
        if (!bulkSubState.cancelled && i < list.length - 1 && didSubscribeNew) {
          const delayMs = newSubCount % 20 === 0 ? 4500 : 1200 + adaptiveExtraMs;
          await sleep(delayMs);
        }
      }
    } catch (err) {
      bulkSubState.lastError = err?.message || String(err);
    } finally {
      bulkSubState.running = false;
      bulkSubState.currentName = "";
      await closeWorkerTabs();
      broadcastBulkSubProgress();
    }
  }

  function extractPlaylistId(rawInput) {
    const raw = (rawInput || "").trim();
    if (!raw) return null;
    const urlMatch = raw.match(/[?&]list=([A-Za-z0-9_-]{10,64})/);
    if (urlMatch) return urlMatch[1];
    if (/^(PL|UU|OLAK|RDCLAK)[A-Za-z0-9_-]{8,60}$/.test(raw)) return raw;
    return null;
  }

  function extractPlaylistData(html) {
    if (!html || typeof html !== "string") return { title: "", topics: [] };
    const m =
      html.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/) ||
      html.match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    if (!m) return { title: "", topics: [] };

    let data;
    try {
      data = JSON.parse(m[1]);
    } catch {
      return { title: "", topics: [] };
    }

    const title = String(data?.metadata?.playlistMetadataRenderer?.title || "Imported Playlist").trim();
    const topics = [];
    const seen = new Set();

    function pushItem(id, itemTitle, sec) {
      if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id) || seen.has(id)) return;
      const cleanTitle = String(itemTitle || "").replace(/\s+/g, " ").trim();
      if (!cleanTitle) return;
      seen.add(id);
      const minutes = sec && sec > 0 ? Math.max(1, Math.round(sec / 60)) : 30;
      topics.push({
        id: `pl_${id}`,
        title: cleanTitle,
        minutes,
        url: `https://www.youtube.com/watch?v=${id}`,
        done: false,
        notes: [],
      });
    }

    function walk(obj) {
      if (!obj || typeof obj !== "object" || topics.length >= 150) return;
      if (obj.lockupViewModel && obj.lockupViewModel.contentId) {
        const v = obj.lockupViewModel;
        const t = v.metadata?.lockupMetadataViewModel?.title?.content || "";
        const badges = v.contentImage?.thumbnailViewModel?.overlays?.[0]?.thumbnailBottomOverlayViewModel?.badges || [];
        const durText = badges[0]?.thumbnailBadgeViewModel?.text || "";
        pushItem(v.contentId, t, parseDurationSec(durText));
        return;
      }
      if (obj.playlistVideoRenderer && obj.playlistVideoRenderer.videoId) {
        const v = obj.playlistVideoRenderer;
        const t = v.title?.runs?.map((r) => r.text).join("") || v.title?.simpleText || "";
        const sec = Number(v.lengthSeconds) || parseDurationSec(v.lengthText?.simpleText || "");
        pushItem(v.videoId, t, sec);
        return;
      }
      if (Array.isArray(obj)) {
        for (const item of obj) walk(item);
      } else {
        for (const val of Object.values(obj)) walk(val);
      }
    }

    walk(data);
    return { title, topics };
  }

  async function handleFetchPlaylist({ input } = {}) {
    const listId = extractPlaylistId(input);
    if (!listId) {
      return { ok: false, error: "Paste a valid YouTube playlist URL (with list=...)" };
    }
    const url = `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`;
    const res = await fetch(url, {
      cache: "no-store",
      headers: { "Accept-Language": "en-US,en;q=0.9" },
    });
    if (!res.ok) {
      return { ok: false, error: `Could not reach playlist (HTTP ${res.status})` };
    }
    const html = await res.text();
    const { title, topics } = extractPlaylistData(html);
    if (!topics.length) {
      return { ok: false, error: "No public videos found in that playlist" };
    }
    return { ok: true, playlistId: listId, title, topics };
  }

  if (typeof chrome !== "undefined" && chrome?.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg?.type) return false;

      if (msg.type === "FETCH_PLAYLIST_ITEMS") {
        handleFetchPlaylist(msg)
          .then(sendResponse)
          .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
        return true;
      }

      if (msg.type === "START_BULK_SUBSCRIBE") {
        if (bulkSubState.running) {
          sendResponse({ ok: false, error: "Bulk subscribe is already running" });
          return false;
        }
        runBulkSubscribe(msg.channels, _sender?.tab?.id);
        sendResponse({ ok: true, started: true });
        return false;
      }

      if (msg.type === "STOP_BULK_SUBSCRIBE") {
        bulkSubState.cancelled = true;
        closeWorkerTabs();
        broadcastBulkSubProgress();
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === "GET_BULK_SUB_STATE") {
        sendResponse({ ok: true, state: publicBulkSubState() });
        return false;
      }

      if (msg.type === "FETCH_YT_DISCOVERY") {
        handleFetchDiscovery(msg)
          .then(sendResponse)
          .catch((err) => sendResponse({ ok: false, error: err.message || String(err), videos: [] }));
        return true;
      }

      if (msg.type === "FETCH_RSS_FEED") {
        handleFetchRss(msg)
          .then(sendResponse)
          .catch((err) => sendResponse({ ok: false, error: err.message || String(err), videos: [] }));
        return true;
      }

      if (msg.type === "RESOLVE_CHANNEL") {
        handleResolveChannel(msg)
          .then(sendResponse)
          .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
        return true;
      }

      if (msg.type === "AI_CLASSIFY_VIDEOS") {
        handleAiClassify(msg)
          .then(sendResponse)
          .catch((err) => sendResponse({ ok: false, reason: err.message || String(err), verdicts: {} }));
        return true;
      }

      if (msg.type === "GET_CATALOG") {
        fetch(chrome.runtime.getURL("catalog.json"), { cache: "no-store" })
          .then((res) => {
            if (!res.ok) throw new Error(`Catalog HTTP ${res.status}`);
            return res.json();
          })
          .then((catalog) => sendResponse({ ok: true, catalog: Array.isArray(catalog) ? catalog : [] }))
          .catch((err) => sendResponse({ ok: false, error: err.message || String(err), catalog: [] }));
        return true;
      }

      if (msg.type === "OPEN_SUBSCRIBE_TABS") {
        const rawIds = Array.isArray(msg.channelIds) ? msg.channelIds : [];
        const validIds = [...new Set(rawIds.filter((id) => typeof id === "string" && /^UC[A-Za-z0-9_-]{22}$/.test(id)))].slice(0, 5);
        for (const id of validIds) {
          chrome.tabs.create({
            url: `https://www.youtube.com/channel/${id}?sub_confirmation=1`,
            active: false,
          });
        }
        sendResponse({ ok: true, opened: validIds.length, ids: validIds });
        return false;
      }

      if (msg.type === "CLEAR_CACHES") {
        const keys = [];
        if (msg.rss !== false) keys.push("devtubeRssCache", "devtubeDiscoveryCache");
        if (msg.ai !== false) keys.push("devtubeAiCache");
        storageRemove(keys).then(() => sendResponse({ ok: true }));
        return true;
      }

      return false;
    });
  }

  // Export parser hook for Node unit tests
  if (typeof globalThis !== "undefined") {
    globalThis.__devTubeBgTest = {
      parseAtomFeed,
      decodeXml,
      normalizeChannelInput,
      parseViewCount,
      extractDiscoveryVideos,
      handleFetchDiscovery,
      extractPlaylistId,
      extractPlaylistData,
    };
  }
})();
