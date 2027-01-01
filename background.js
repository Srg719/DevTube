(() => {
  const RSS_TTL_MS = 20 * 60 * 1000;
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

  if (typeof chrome !== "undefined" && chrome?.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg?.type) return false;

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
        if (msg.rss !== false) keys.push("devtubeRssCache");
        if (msg.ai !== false) keys.push("devtubeAiCache");
        storageRemove(keys).then(() => sendResponse({ ok: true }));
        return true;
      }

      return false;
    });
  }

  // Export parser hook for Node unit tests
  if (typeof globalThis !== "undefined") {
    globalThis.__devTubeBgTest = { parseAtomFeed, decodeXml, normalizeChannelInput };
  }
})();
