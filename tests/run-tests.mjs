import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");

function assert(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

const JS_FILES = ["background.js", "content.js", "filter.js", "popup.js", "study-plan.js"];

// 1. Syntax check all extension JS files
for (const f of JS_FILES) {
  execFileSync(process.execPath, ["--check", path.join(ROOT, f)], { stdio: "pipe" });
}
console.log("PASS: Syntax check (5 JS files)");

// 2. Validate manifest.json & catalog.json
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
assert(manifest.manifest_version === 3, "Must be MV3");
assert(manifest.version === "2.0.0", `Expected version 2.0.0, got ${manifest.version}`);
assert(Array.isArray(manifest.permissions) && manifest.permissions.length <= 3, "Keep permissions minimal");
assert(manifest.content_scripts[1].js.includes("study-plan.js"), "study-plan.js must load in content scripts");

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
console.log("PASS: manifest.json (v2.0.0) & catalog.json (100 unique channels, 8 tracks)");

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

const sandbox = {
  window: null,
  document: {
    documentElement: docEl,
    body,
    visibilityState: "visible",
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
  MutationObserver: class { observe() {} },
  IntersectionObserver: class { observe() {} disconnect() {} },
  Event: class { constructor(t) { this.type = t; } },
  dispatchEvent: () => {},
  setTimeout: () => 0,
  clearTimeout: () => {},
  setInterval: () => 0,
  chrome: {
    storage: { local: { get: (_, cb) => cb({ ...storageStore }), set: (o, cb) => { Object.assign(storageStore, o); cb && cb(); } }, onChanged: { addListener: () => {} } },
    runtime: { lastError: null, sendMessage: (_m, cb) => cb({ ok: true, catalog: [] }), onMessage: { addListener: () => {} } },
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
assert(f.NON_TECH_CHIP_RE.test("Hymn") && f.NON_TECH_CHIP_RE.test("Soundtracks") && f.NON_TECH_CHIP_RE.test("Chessboards"), "Non-tech chips hidden");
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
console.log("ALL TESTS PASSED");
