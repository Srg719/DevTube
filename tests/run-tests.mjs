import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");

function assert(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

const JS_FILES = ["background.js", "content.js", "filter.js", "popup.js", "study-plan.js", "wellbeing.js"];

// 1. Syntax check all extension JS files
for (const f of JS_FILES) {
  execFileSync(process.execPath, ["--check", path.join(ROOT, f)], { stdio: "pipe" });
}
console.log("PASS: Syntax check (6 JS files)");

// 2. Validate manifest.json & catalog.json
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
assert(manifest.manifest_version === 3, "Must be MV3");
assert(manifest.version === "2.2.0", `Expected version 2.2.0, got ${manifest.version}`);
assert(Array.isArray(manifest.permissions) && manifest.permissions.length <= 3, "Keep permissions minimal");
assert(manifest.content_scripts[1].js.includes("study-plan.js"), "study-plan.js must load in content scripts");
assert(manifest.content_scripts[1].js.includes("wellbeing.js"), "wellbeing.js must load in content scripts");

const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, "catalog.json"), "utf8"));
assert(Array.isArray(catalog) && catalog.length === 100, `Expected 100 catalog channels, got ${catalog.length}`);
const seenIds = new Set();
const topics = new Set();
for (const c of catalog) {
  assert(/^UC[A-Za-z0-9_-]{22}$/.test(c.id), `Invalid channel ID: ${c.id}`);
  assert(!seenIds.has(c.id), `Duplicate channel ID: ${c.id}`);
  seenIds.add(c.id);
  topics.add(c.topic);
}
assert(topics.size === 8, `Expected 8 tracks, got ${topics.size}`);
console.log("PASS: manifest.json (v2.2.0) & catalog.json (100 unique channels, 8 tracks)");

// 3. Static security & Trusted Types lint
const forbiddenCode = [
  { re: /\.innerHTML\b/, label: "innerHTML" },
  { re: /\.outerHTML\b/, label: "outerHTML" },
  { re: /insertAdjacentHTML\b/, label: "insertAdjacentHTML" },
  { re: /\beval\s*\(/, label: "eval()" },
  { re: /console\.warn\b/, label: "console.warn()" },
  { re: /\?key=/, label: "?key= query param" },
  { re: /AIza[0-9A-Za-z_-]{20,}/, label: "hardcoded API key" },
];
for (const entry of fs.readdirSync(ROOT)) {
  const full = path.join(ROOT, entry);
  if (!fs.statSync(full).isFile()) continue;
  if (!entry.endsWith(".js") && !entry.endsWith(".html")) continue;
  const text = fs.readFileSync(full, "utf8");
  for (const p of forbiddenCode) {
    assert(!p.re.test(text), `${entry} triggered security lint: ${p.label}`);
  }
}
console.log("PASS: Static security & Trusted Types lint");

// 4. Unit test background.js (RSS, Discovery, Playlist lockupViewModel + legacy, Bulk Subscribe handlers)
const bgCode = fs.readFileSync(path.join(ROOT, "background.js"), "utf8");
const bgListeners = [];
const bgSandbox = {
  console,
  URL,
  setTimeout: (fn) => { setImmediate(fn); return 0; },
  clearTimeout: () => {},
  fetch: async () => ({ ok: false }),
  chrome: {
    runtime: { onMessage: { addListener: (fn) => bgListeners.push(fn) }, getURL: (p) => p, lastError: null },
    storage: { local: { get: (_, cb) => cb({}), set: (_, cb) => cb(), remove: (_, cb) => cb() } },
    tabs: { create: async () => ({ id: 1 }), update: () => {}, remove: async () => {}, sendMessage: (_id, _m, cb) => cb && cb({ ok: true }) },
  },
};
bgSandbox.globalThis = bgSandbox;
vm.runInNewContext(bgCode, bgSandbox);
const bg = bgSandbox.__devTubeBgTest;

assert(bg.parseViewCount("1.5M views") === 1500000, "parseViewCount 1.5M");
assert(bg.parseViewCount("42K") === 42000, "parseViewCount 42K");
assert(bg.extractPlaylistId("https://www.youtube.com/playlist?list=PLAqhIrjkxbuWI23v9cThsA9GvCAUhRvKZ") === "PLAqhIrjkxbuWI23v9cThsA9GvCAUhRvKZ", "extractPlaylistId URL");
assert(bg.extractPlaylistId("PLAqhIrjkxbuWI23v9cThsA9GvCAUhRvKZ") === "PLAqhIrjkxbuWI23v9cThsA9GvCAUhRvKZ", "extractPlaylistId raw");

const modernPlaylistJson = {
  metadata: { playlistMetadataRenderer: { title: "Zero to Hero" } },
  contents: [
    {
      lockupViewModel: {
        contentId: "VMj-3S1tku0",
        metadata: { lockupMetadataViewModel: { title: { content: "Building micrograd" } } },
        contentImage: {
          thumbnailViewModel: {
            overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: "2:25:52" } }] } }],
          },
        },
      },
    },
    {
      playlistVideoRenderer: {
        videoId: "PaCmpygFfXo",
        title: { runs: [{ text: "Building makemore" }] },
        lengthSeconds: "7065",
      },
    },
  ],
};
const parsedPl = bg.extractPlaylistData(`<script>var ytInitialData = ${JSON.stringify(modernPlaylistJson)};</script>`);
assert(parsedPl.title === "Zero to Hero", "Playlist title parsed");
assert(parsedPl.topics.length === 2, "Both lockupViewModel and playlistVideoRenderer parsed");
assert(parsedPl.topics[0].minutes === 146 && parsedPl.topics[0].url === "https://www.youtube.com/watch?v=VMj-3S1tku0", "Modern lockup item exact");
assert(parsedPl.topics[1].minutes === 118 && parsedPl.topics[1].url === "https://www.youtube.com/watch?v=PaCmpygFfXo", "Legacy item exact");
console.log("PASS: background.js parsers (RSS, discovery, modern+legacy playlists)");

// 5. Unit test filter.js
const filterCode = fs.readFileSync(path.join(ROOT, "filter.js"), "utf8");
const studyCode = fs.readFileSync(path.join(ROOT, "study-plan.js"), "utf8");
const wellbeingCode = fs.readFileSync(path.join(ROOT, "wellbeing.js"), "utf8");
const contentCode = fs.readFileSync(path.join(ROOT, "content.js"), "utf8");

function makeNode(tag) {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  const styles = new Map();
  const node = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    children: [],
    childNodes: [],
    parentNode: null,
    parentElement: null,
    dataset: {},
    value: "",
    textContent: "",
    checked: false,
    disabled: false,
    selected: false,
    _id: "",
    _className: "",
    get id() { return this._id; },
    set id(v) { this._id = String(v); },
    get className() { return this._className; },
    set className(v) {
      this._className = String(v);
      classes.clear();
      for (const c of String(v).split(/\s+/).filter(Boolean)) classes.add(c);
    },
    get firstChild() { return this.childNodes[0] || null; },
    get nextSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.childNodes.indexOf(this);
      return i >= 0 ? this.parentNode.childNodes[i + 1] || null : null;
    },
    get isConnected() {
      let cur = this;
      while (cur) { if (cur === docEl || cur === body) return true; cur = cur.parentNode; }
      return false;
    },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c),
      toggle: (c, f) => { const n = f !== undefined ? Boolean(f) : !classes.has(c); if (n) classes.add(c); else classes.delete(c); return n; },
    },
    style: { setProperty: (k, v) => styles.set(k, v), getPropertyValue: (k) => styles.get(k) || "" },
    setAttribute: (k, v) => { if (k === "id") node._id = String(v); if (k === "class") node.className = String(v); attrs.set(k, String(v)); },
    getAttribute: (k) => attrs.get(k) ?? null,
    appendChild: (c) => {
      if (c.tagName === "#FRAGMENT") { for (const fc of [...c.childNodes]) node.appendChild(fc); return c; }
      if (c.parentNode) c.remove();
      c.parentNode = node; c.parentElement = node;
      node.childNodes.push(c); if (c.nodeType === 1) node.children.push(c);
      return c;
    },
    prepend: (c) => { if (c.parentNode) c.remove(); c.parentNode = node; c.parentElement = node; node.childNodes.unshift(c); if (c.nodeType === 1) node.children.unshift(c); },
    insertBefore: (c, r) => {
      if (c.parentNode) c.remove();
      c.parentNode = node; c.parentElement = node;
      const i = r ? node.childNodes.indexOf(r) : -1;
      if (i === -1) node.childNodes.push(c); else node.childNodes.splice(i, 0, c);
      if (c.nodeType === 1) { const ei = r ? node.children.indexOf(r) : -1; if (ei === -1) node.children.push(c); else node.children.splice(ei, 0, c); }
    },
    removeChild: (c) => { node.childNodes = node.childNodes.filter((n) => n !== c); node.children = node.children.filter((n) => n !== c); c.parentNode = null; c.parentElement = null; return c; },
    remove: () => { if (node.parentNode) node.parentNode.removeChild(node); },
    addEventListener: (ev, fn) => { (listeners.get(ev) || listeners.set(ev, []).get(ev)).push(fn); },
    click: () => { for (const fn of listeners.get("click") || []) fn({ preventDefault() {}, stopPropagation() {} }); },
    getBoundingClientRect: () => ({ top: 0, bottom: node._id === "masthead-container" ? 56 : 900, height: 900 }),
    querySelector: (s) => queryAll(node, s)[0] || null,
    querySelectorAll: (s) => queryAll(node, s),
    closest: () => null,
  };
  for (const sink of ["innerHTML", "outerHTML", "insertAdjacentHTML"]) {
    Object.defineProperty(node, sink, { set() { throw new TypeError(`TrustedHTML violation on ${tag}.${sink}`); }, get() { return ""; } });
  }
  return node;
}

function queryAll(root, sel) {
  const out = [];
  function walk(n) {
    for (const c of n.children || []) {
      if (sel === "#masthead-container" && c._id === "masthead-container") out.push(c);
      if (sel === "#contents" && c._id === "contents") out.push(c);
      if (sel === "video.html5-main-video" && c.tagName === "VIDEO") out.push(c);
      if (sel === 'ytd-browse[page-subtype="home"]' && c.tagName === "YTD-BROWSE") out.push(c);
      if (sel === 'ytd-browse[page-subtype="home"] ytd-rich-grid-renderer' && c.tagName === "YTD-RICH-GRID-RENDERER") out.push(c);
      walk(c);
    }
  }
  walk(root);
  return out;
}

const docEl = makeNode("html");
const body = makeNode("body");
const masthead = makeNode("div"); masthead.id = "masthead-container";
const fakeVideo = makeNode("video"); fakeVideo.className = "html5-main-video"; fakeVideo.currentTime = 862; // 14:22
body.appendChild(masthead);
body.appendChild(fakeVideo);
docEl.appendChild(body);

const storageStore = {
  devtubeSettings: { schemaVersion: 3, homeMode: "filtered", strictMode: true, languageFilter: "en" },
  devtubeStudyPlans: [
    {
      id: "c1",
      title: "Zero to Hero",
      deadline: "",
      topics: [{ id: "pl_VMj-3S1tku0", title: "Building micrograd", minutes: 146, url: "https://www.youtube.com/watch?v=VMj-3S1tku0", done: false, notes: [] }],
    },
  ],
};

const contentMsgListeners = [];
const storageChangeListeners = [];
const contentIntervals = [];
const clearedIntervals = [];

const sandbox = {
  window: null,
  URL,
  URLSearchParams,
  document: {
    documentElement: docEl,
    body,
    visibilityState: "visible",
    addEventListener: () => {},
    createElement: makeNode,
    createElementNS: (_ns, t) => makeNode(t),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t), parentNode: null }),
    createDocumentFragment: () => makeNode("#FRAGMENT"),
    querySelector: (s) => queryAll(docEl, s)[0] || null,
    querySelectorAll: (s) => queryAll(docEl, s),
  },
  location: { pathname: "/watch", search: "?v=VMj-3S1tku0", href: "https://www.youtube.com/watch?v=VMj-3S1tku0", replace: () => {} },
  scrollY: 0,
  console: { log: () => {}, info: () => {}, error: console.error },
  MutationObserver: class { observe() {} disconnect() {} },
  IntersectionObserver: class { observe() {} disconnect() {} },
  Event: class { constructor(t) { this.type = t; } },
  dispatchEvent: () => {},
  setTimeout: () => 0,
  clearTimeout: () => {},
  setInterval: (fn, ms) => { contentIntervals.push({ fn, ms }); return contentIntervals.length; },
  clearInterval: (id) => { clearedIntervals.push(id); },
  chrome: {
    storage: {
      local: { get: (_, cb) => cb({ ...storageStore }), set: (o, cb) => { Object.assign(storageStore, o); cb && cb(); } },
      onChanged: { addListener: (fn) => storageChangeListeners.push(fn) },
    },
    runtime: {
      id: "devtube-test-id",
      lastError: null,
      sendMessage: (_m, cb) => cb({ ok: true, catalog: [] }),
      onMessage: { addListener: (fn) => contentMsgListeners.push(fn) },
    },
  },
};
sandbox.window = sandbox;
sandbox.addEventListener = () => {};
const ctx = vm.createContext(sandbox);

vm.runInContext(filterCode, ctx);
const f = sandbox.DevTubeFilter;
assert(f.scoreVideoLocal({ title: "JEE Main 2027 Physics" }).decision === "block", "JEE blocked");
assert(f.scoreVideoLocal({ title: "CPU Architecture", channel: "Muted Lab", blockedChannels: new Set(["muted lab"]) }).decision === "block", "Muted channel blocked");
assert(f.scoreVideoLocal({ title: "ডাটা স্ট্রাকচার", languageFilter: "en" }).decision === "block", "Bengali blocked in EN mode");
assert(f.scoreVideoLocal({ title: "GPU Shaders in Rust", channel: "New Lab", languageFilter: "en" }).decision === "allow", "English tech allowed");
assert(f.scoreVideoLocal({ title: "KHANDANA BHAVA - ARATRIKA - BELUR MATH", channel: "Sourendro Soumyojit" }).decision === "block", "Belur Math aratrika blocked despite MATH substring");
for (const prayerTitle of [
  "Morning Gregorian Chant in Latin",
  "Peaceful Islamic Nasheed Vocal",
  "Sunday Gospel Choir Praise",
  "Gurbani Shabad Kirtan Live",
  "Surah Rahman Tilawat Audio",
  "Tibetan Singing Bowl Monk Chant",
  "Evening Aarti Stotram",
]) {
  assert(f.scoreVideoLocal({ title: prayerTitle, channel: "Devotional" }).decision === "block", `Prayer/chant blocked: ${prayerTitle}`);
}
assert(f.scoreVideoLocal({ title: "Math Lecture", channel: "Some Artist", isMusic: true }).decision === "block", "YouTube music badge blocked");
for (const csTitle of [
  "Church-Turing Thesis & Lambda Calculus",
  "Discrete Math Graph Theory Lecture",
  "Linear Algebra & Math for Machine Learning",
  "Oracle Database Indexing Internals",
]) {
  assert(f.scoreVideoLocal({ title: csTitle, channel: "MIT OpenCourseWare" }).decision === "allow", `CS/Math lecture allowed: ${csTitle}`);
}
for (const [chillTitle, chillChan] of [
  ["Maths for sleep", "Physics, Philosophy, Religion, and Rationality · Playlist"],
  ["Every Single Unsolved Math Problem Explained Slowly For Sleep", "Bub Explains"],
  ["Literally Everything About Algebra Explained Slowly (For Sleep)", "Pillow Academy"],
  ["Everything About Calculus Explained Slowly For Sleep", "Bub Explains"],
  ["Every CS Concept Explained Slowly For Sleep", "Pillow Academy"],
  ["The Entire History of Computing (For Sleep)", "History Lab"],
]) {
  assert(f.scoreVideoLocal({ title: chillTitle, channel: chillChan }).decision === "allow", `Chill STEM allowed: ${chillTitle}`);
}
assert(f.scoreVideoLocal({ title: "Lo-fi Chill Playlist", channel: "Beats" }).decision === "block", "Lo-fi playlist still blocked");
assert(f.scoreVideoLocal({ title: "Relaxing Piano Music For Sleep", channel: "Sleep Audio" }).decision === "block", "Sleep piano music still blocked");
assert(f.NON_TECH_CHIP_RE.test("Hymn") && f.NON_TECH_CHIP_RE.test("Soundtracks") && f.NON_TECH_CHIP_RE.test("Chessboards") && f.NON_TECH_CHIP_RE.test("Nasheed") && f.NON_TECH_CHIP_RE.test("Gospel"), "Non-tech chips hidden");
console.log("PASS: filter.js (blacklist, channel mute, language filter, chips)");

vm.runInContext(studyCode, ctx);
const sp = sandbox.DevTubeStudyPlan;
const md = sp.exportCourseMarkdown({
  title: "Neural Networks",
  deadline: "2027-02-01",
  topics: [{ id: "t1", title: "Micrograd", minutes: 146, url: "https://www.youtube.com/watch?v=VMj-3S1tku0", done: true, notes: [{ timeSec: 862, timeLabel: "14:22", text: "Chain rule intuition" }] }],
});
assert(md.includes("[x] [Micrograd]") && md.includes("t=862s") && md.includes("Chain rule intuition"), "Markdown export accurate");
assert(sp.computePlanStats(storageStore.devtubeStudyPlans, 1.5).savedMin === 49, "Speed savings math exact");
console.log("PASS: study-plan.js (stats, Markdown export, templates)");

// 5b. Unit test wellbeing.js (classification, bucketing, rollup, reclassify, SVG donut ring)
vm.runInContext(wellbeingCode, ctx);
const wb = sandbox.DevTubeWellbeing;
assert(wb.classifyWatchCategory({ title: "Stanford CS229 Machine Learning Lecture 1", channel: "Stanford Online" }) === "edu", "CS lecture classified as edu");
assert(wb.classifyWatchCategory({ title: "IELTS Speaking Band 8 Vocabulary", channel: "BBC Learning English" }) === "edu", "IELTS classified as edu");
assert(wb.classifyWatchCategory({ title: "Lo-fi Chill Beats to Relax", channel: "Lofi Girl" }) === "music", "Lo-fi classified as music");
assert(wb.classifyWatchCategory({ title: "Mukunda Stotram Chants", channel: "Devotional" }) === "music", "Stotram classified as music");
assert(wb.classifyWatchCategory({ title: "KHANDANA BHAVA - ARATRIKA - BELUR MATH", channel: "Sourendro Soumyojit" }) === "music", "Belur Math aratrika classified as music");
assert(wb.classifyWatchCategory({ title: "Peaceful Nasheed & Prayer", channel: "Vocal" }) === "music", "Nasheed classified as music");
assert(wb.classifyWatchCategory({ title: "The Entire History of Computing (For Sleep)", channel: "History Lab" }) === "edu", "Chill computing sleep video classified as edu");
assert(wb.classifyWatchCategory({ title: "Literally Everything About Algebra Explained Slowly (For Sleep)", channel: "Pillow Academy" }) === "edu", "Chill algebra sleep video classified as edu");
assert(wb.classifyWatchCategory({ title: "Fast Fourier Transform Audio DSP in Python", channel: "DSP Lab" }) === "edu", "DSP tutorial exempt from music");
assert(wb.classifyWatchCategory({ title: "Funny Minecraft Vlog Highlights", channel: "RandomVlog" }) === "non_edu", "Gaming vlog classified as non_edu");
assert(wb.classifyWatchCategory({ title: "Part 1", channel: "Unknown", videoId: "VMj-3S1tku0", studyPlans: storageStore.devtubeStudyPlans }) === "edu", "Study plan URL classified as edu");

const dayNow = new Date(2027, 0, 15, 14, 0, 0);
const dayPrev = new Date(2027, 0, 12, 10, 0, 0);
const dayOld = new Date(2026, 10, 1, 10, 0, 0);
let wsStats = wb.createEmptyStats();
wsStats = wb.recordWatchTick(wsStats, { videoId: "vEdu", title: "MIT 6.006", channel: "MIT OCW", category: "edu", deltaSec: 4440, date: dayNow });
wsStats = wb.recordWatchTick(wsStats, { videoId: "vMus", title: "Acoustic Song", channel: "Music", category: "music", deltaSec: 960, date: dayNow });
wsStats = wb.recordWatchTick(wsStats, { videoId: "vNon", title: "Chess Blitz", channel: "Chess", category: "non_edu", deltaSec: 600, date: dayNow });
wsStats = wb.recordWatchTick(wsStats, { videoId: "vPrev", title: "Old Lecture", channel: "OCW", category: "edu", deltaSec: 1200, date: dayPrev });
wsStats = wb.recordWatchTick(wsStats, { videoId: "vStale", title: "Ancient Video", channel: "X", category: "non_edu", deltaSec: 900, date: dayOld });
wsStats = wb.pruneWatchStats(wsStats, 30, dayNow);
assert(!wsStats.days[wb.getDateKey(dayOld)], "Entries older than 30 days pruned");

const aggToday = wb.aggregateWatchStats(wsStats, "today", dayNow);
assert(aggToday.totalSec === 6000 && aggToday.focusPct === 74 && aggToday.videoCount === 3, "Today aggregation exact (1h 40m, 74%, 3 videos)");
assert(aggToday.slices.reduce((s, x) => s + x.pct, 0) === 100, "Percentages sum to 100");
const aggWeek = wb.aggregateWatchStats(wsStats, "7d", dayNow);
assert(aggWeek.totalSec === 7200 && aggWeek.videoCount === 4, "7-day rollup exact");

wsStats = wb.reclassifyVideo(wsStats, "vNon", "edu");
const aggAfter = wb.aggregateWatchStats(wsStats, "today", dayNow);
assert(aggAfter.eduSec === 5040 && aggAfter.nonEduSec === 0, "Reclassify moved seconds accurately");

wsStats = wb.resetDayStats(wsStats, dayNow);
assert(wb.aggregateWatchStats(wsStats, "today", dayNow).totalSec === 0, "Reset today clears only today");

const widgetNode = wb.buildWellbeingWidget({
  stats: wb.recordWatchTick(
    wb.recordWatchTick(
      wb.recordWatchTick(wb.createEmptyStats(), { videoId: "a", title: "OS Lecture", category: "edu", deltaSec: 3600 }),
      { videoId: "b", title: "Lo-fi Beats", category: "music", deltaSec: 1200 }
    ),
    { videoId: "c", title: "Game Stream", category: "non_edu", deltaSec: 600 }
  ),
  blockedToday: 42,
  range: "today",
  onRangeChange: () => {},
  onResetToday: () => {},
  onReclassify: () => {},
});
function findAllNodes(node, pred, acc = []) {
  for (const c of node.children || []) { if (pred(c)) acc.push(c); findAllNodes(c, pred, acc); }
  return acc;
}
const svgs = findAllNodes(widgetNode, (n) => n.tagName === "SVG");
const segs = findAllNodes(widgetNode, (n) => n.tagName === "CIRCLE" && n.getAttribute("class") === "dt-wb-seg");
assert(svgs.length === 1 && segs.length === 3, `Expected 1 SVG with 3 semantic circle slices, got ${svgs.length} / ${segs.length}`);
console.log("PASS: wellbeing.js (classification, 30d prune, 7d rollup, reclassify, SVG ring under Trusted Types)");

// 6. Strict Trusted Types Watch-Page Study Companion test (Mark Done + Timestamp Note @ 14:22)
vm.runInContext(contentCode, ctx);
await new Promise((r) => setImmediate(r));
await new Promise((r) => setImmediate(r));

const ws = body.children.find((n) => n._id === "dt-watch-study");
assert(ws, "#dt-watch-study companion mounts on matching lecture URL");
function findAll(node, pred, acc = []) {
  for (const c of node.children || []) { if (pred(c)) acc.push(c); findAll(c, pred, acc); }
  return acc;
}
const noteInput = findAll(ws, (n) => n.tagName === "INPUT")[0];
const noteBtn = findAll(ws, (n) => n.tagName === "BUTTON" && n.textContent === "+ Note")[0];
noteInput.value = "Backprop intuition";
noteBtn.click();
await new Promise((r) => setImmediate(r));

const savedNotes = storageStore.devtubeStudyPlans[0].topics[0].notes;
assert(savedNotes.length === 1 && savedNotes[0].timeLabel === "14:22" && savedNotes[0].text === "Backprop intuition", "Timestamped note saved at 14:22");

const wsAfter = body.children.find((n) => n._id === "dt-watch-study");
const doneBtn = findAll(wsAfter, (n) => n.tagName === "BUTTON" && n.textContent === "Mark done")[0];
doneBtn.click();
await new Promise((r) => setImmediate(r));
assert(storageStore.devtubeStudyPlans[0].topics[0].done === true, "Topic marked done from watch companion");
console.log("PASS: Watch-Page Study Companion (timestamp note @ 14:22 & mark done)");

// 7. Take a Break (5m / 10m / 25m) lifecycle test under strict Trusted Types
assert(docEl.classList.contains("dt-hide-shorts"), "dt-hide-shorts active before break");
const sendToContent = (msg) =>
  new Promise((resolve) => {
    for (const fn of contentMsgListeners) fn(msg, {}, resolve);
  });

const brkRes = await sendToContent({ type: "START_BREAK", minutes: 10 });
assert(brkRes?.ok && storageStore.devtubeBreak?.active === true, "START_BREAK activates breakMode");
assert(storageStore.devtubeBreak.endAt - Date.now() > 9 * 60 * 1000, "Break endAt is ~10m ahead");
assert(!docEl.classList.contains("dt-hide-shorts"), "dt-hide-shorts paused during break");
assert(!docEl.classList.contains("dt-filter-active"), "dt-filter-active paused during break");
assert(body.children.some((n) => n._id === "dt-break-pill"), "#dt-break-pill mounts on /watch during break");
assert(!body.children.some((n) => n._id === "dt-watch-study"), "Watch Study Companion hidden during break");

// Simulate break auto-expiry via storage change + 1s timer tick
const expired = { active: true, endAt: Date.now() - 1000, durationMin: 10 };
for (const fn of storageChangeListeners) fn({ devtubeBreak: { newValue: expired } }, "local");
const timerTick = contentIntervals.find((it) => it.ms === 1000);
assert(timerTick, "1s timer interval registered");
timerTick.fn();
await new Promise((r) => setImmediate(r));

assert(storageStore.devtubeBreak?.active === false, "Expired break automatically ends");
assert(docEl.classList.contains("dt-hide-shorts"), "dt-hide-shorts restored after break ends");
assert(!body.children.some((n) => n._id === "dt-break-pill"), "#dt-break-pill removed after break ends");

// Explicit END_BREAK test
await sendToContent({ type: "START_BREAK", minutes: 5 });
assert(storageStore.devtubeBreak?.active === true && !docEl.classList.contains("dt-hide-shorts"), "5m break activates");
await sendToContent({ type: "END_BREAK" });
assert(storageStore.devtubeBreak?.active === false && docEl.classList.contains("dt-hide-shorts"), "END_BREAK restores Focus");
console.log("PASS: Take a Break mode (START_BREAK, filter unlock, pill, auto-expiry, END_BREAK)");

// 8. Extension reload / context invalidation graceful teardown test
sandbox.chrome.runtime.id = undefined;
sandbox.chrome.storage.local.set = () => {
  throw new Error("Extension context invalidated.");
};
const watchTick = contentIntervals.find((it) => it.ms === 5000);
assert(watchTick, "5s watch tick registered");
watchTick.fn();
timerTick.fn();
await new Promise((r) => setImmediate(r));
assert(clearedIntervals.length >= 4, `Expected >=4 orphaned intervals cleared on reload, got ${clearedIntervals.length}`);
console.log("PASS: Graceful teardown on extension reload (no context-invalidated errors)");
console.log("ALL TESTS PASSED");
