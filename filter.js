(() => {
  const UI_THEMES = [
    { id: "youtube", label: "Normal YouTube", shortLabel: "YouTube" },
    { id: "desk", label: "Research Desk", shortLabel: "Desk" },
    { id: "syllabus", label: "Syllabus List", shortLabel: "Syllabus" },
  ];

  const COLOR_THEMES = [
    { id: "original", label: "Original" },
    { id: "focused", label: "Focused" },
  ];

  const LANGUAGE_OPTIONS = [
    { id: "all", label: "All languages", shortLabel: "Lang: All" },
    { id: "en", label: "English only", shortLabel: "Lang: EN" },
    { id: "en+bn", label: "English + Bengali", shortLabel: "Lang: EN+BN" },
    { id: "en+hi", label: "English + Hindi", shortLabel: "Lang: EN+HI" },
    { id: "bn", label: "Bengali only", shortLabel: "Lang: BN" },
    { id: "hi", label: "Hindi only", shortLabel: "Lang: HI" },
  ];

  const TOPICS = [
    "CS & DSA",
    "AI / ML",
    "WebDev",
    "CybS",
    "Robotics",
    "EEE",
    "Mechanics",
    "Other Engineering",
  ];

  const MAJORS = [
    {
      id: "cs",
      label: "Computer Science (CS / CSE)",
      shortLabel: "CS / CSE",
      defaultTracks: ["CS & DSA", "AI / ML", "WebDev"],
    },
    {
      id: "ai",
      label: "AI & Data Science",
      shortLabel: "AI & DS",
      defaultTracks: ["AI / ML", "CS & DSA", "Other Engineering"],
    },
    {
      id: "cybs",
      label: "Cybersecurity",
      shortLabel: "CybS",
      defaultTracks: ["CybS", "CS & DSA"],
    },
    {
      id: "robotics",
      label: "Robotics & Mechatronics",
      shortLabel: "Robotics",
      defaultTracks: ["Robotics", "EEE", "Mechanics", "AI / ML"],
    },
    {
      id: "eee",
      label: "Electrical & Electronic (EEE)",
      shortLabel: "EEE",
      defaultTracks: ["EEE", "Robotics"],
    },
    {
      id: "mechanics",
      label: "Mechanical Engineering",
      shortLabel: "Mechanics",
      defaultTracks: ["Mechanics", "Robotics", "Other Engineering"],
    },
    {
      id: "other-eng",
      label: "Other Engineering",
      shortLabel: "Other Eng",
      defaultTracks: ["Other Engineering", "Mechanics", "EEE"],
    },
  ];

  const STARTER_CHANNELS = [
    { id: "UCXUPKJO5MZQN11PqgIvyuvQ", name: "Andrej Karpathy", topic: "AI / ML" },
    { id: "UCbfYPyITQ-7l4upoX8nvctg", name: "Two Minute Papers", topic: "AI / ML" },
    { id: "UCZHmQk67mSJgfCCTn7xBfew", name: "Yannic Kilcher", topic: "AI / ML" },
    { id: "UCtYLUTtgS3k1Fg4y5tAhLbw", name: "StatQuest", topic: "AI / ML" },
    { id: "UCcabW7890RKJzL968QWEykA", name: "CS50", topic: "CS & DSA" },
    { id: "UCsBjURrPoezykLs9EqgamOA", name: "Fireship", topic: "WebDev" },
    { id: "UC9-y-6csu5WGm29I7JiwpnA", name: "Computerphile", topic: "CS & DSA" },
    { id: "UCEBb1b_L6zDS3xTUrIALZOw", name: "MIT OpenCourseWare", topic: "CS & DSA" },
    { id: "UClcE-kVhqyiHCcjYwcpfj9w", name: "LiveOverflow", topic: "CybS" },
    { id: "UCVeW9qkBjo3zosnqUbG7CFw", name: "John Hammond", topic: "CybS" },
    { id: "UCYO_jab_esuFRV4b17AJtAw", name: "3Blue1Brown", topic: "Other Engineering" },
    { id: "UCHnyfMqiRRG1u-2MsSQLbXA", name: "Veritasium", topic: "Other Engineering" },
  ];

  const DEFAULT_SETTINGS = {
    schemaVersion: 3,
    enabled: true,
    major: "cs",
    tracks: ["CS & DSA", "AI / ML", "CybS"],
    homeMode: "filtered", // "filtered" (Original YouTube) | "study" (Study Plan) | "research" (RSS Feed)
    uiTheme: "youtube",   // "youtube" | "desk" | "syllabus"
    colorTheme: "original", // "original" | "focused"
    feedOrder: "balanced", // "balanced" | "newest"
    languageFilter: "all", // "all" | "en" | "en+bn" | "en+hi" | "bn" | "hi"
    studyPlaybackRate: 0,  // 0 = YouTube default, or 1.25 | 1.5 | 1.75 | 2
    autoRefreshPicks: false,
    hideShorts: true,
    hideMixes: true,
    filterSuggestions: true,
    strictMode: true,     // Tech-only across ALL of YouTube (blocks non-tech leaks)
    hideWatchSidebar: false,
    hideComments: false,
    hideEndScreens: true,
    calmThumbnails: false,
    hideLiveChat: true,
    hideNotifBadge: true,
    disableAutoplay: true,
    blockShortsUrl: true,
    minDurationMin: 0,
    customBlockWords: "",
    customAllowWords: "",
    aiEnabled: false,
  };

  // Strong non-tech blacklist checked FIRST so clickbait containing "AI" is still blocked
  const NON_TECH_PATTERNS = [
    /\bchess\b/i, /\bmagnus\b/i, /\bhikaru\b/i, /\bgothamchess\b/i, /\bcheckmate\b/i,
    /\bmantra\b/i, /\bchants?\b/i, /\bkirtan\b/i, /\bdarshan\b/i, /\bbhajan\b/i,
    /\bmeditation\b/i, /\bsermon\b/i, /\bworship\b/i, /\bshiva\b/i, /\bbuddha\b/i,
    /\bjesus\b/i, /\biskcon\b/i, /\bdevotional\b/i, /\bmahamantra\b/i,
    /\bmusic video\b/i, /\bofficial audio\b/i, /\bremix\b/i, /\blyrics?\b/i,
    /\blo[- ]?fi\b/i, /\b(?:music|songs?|lo[- ]?fi|chill|beats|party|workout|sad|romantic|hindi|bollywood|bengali|sleep\s+music|jazz|piano|guitar)\s+playlist\b/i, /\bvocal music\b/i, /\bcover song\b/i,
    /\bacoustic\b/i, /\bkaraoke\b/i, /\bbollywood\b/i, /\btollywood\b/i,
    /\bnatok\b/i, /\bserial\b/i, /\bepisode\s+\d+\b/i, /\bprank\b/i, /\bvlogs?\b/i,
    /\btravel vlog\b/i, /\bdaily vlog\b/i, /\blifestyle\b/i, /\bhaul\b/i,
    /\bgossip\b/i, /\bwedding\b/i, /memes?/i, /\bcompilation\b/i,
    /\bsports?\b/i, /\bcricket\b/i, /\bfootball\b/i, /\bipl\b/i, /\bnba\b/i,
    /\bpremier league\b/i, /\bufc\b/i, /\bwwe\b/i, /\bgameplay\b/i,
    /\bwalkthrough\b/i, /\besports\b/i, /\bminecraft\b/i, /\bvalorant\b/i,
    /\bgta\b/i, /\bpubg\b/i, /\bfortnite\b/i, /\bfree fire\b/i, /\bfifa\b/i,
    /\bgaming\b/i, /\bstream highlights\b/i, /\bmovie trailer\b/i, /\breaction\b/i,
    /\bcelebrity\b/i, /\bdrama\b/i, /\bdramedy\b/i, /\bcomedy\b/i, /\broast\b/i,
    /\bexposed\b/i, /\bbeef\b/i, /\bcontroversy\b/i, /\bmotivational speech\b/i,
    /\bquotes\b/i, /\bcooking\b/i, /\brecipe\b/i, /\bmukbang\b/i, /\bfood review\b/i,
    /\bhoroscope\b/i, /\btarot\b/i, /\bastrology\b/i,
    /\bclass\s*(8|9|10|11|12)\b/i, /\bcbse\b/i, /\bncert\b/i, /\bhsc\b/i, /\bssc\b/i,
    /\bjee\b/i, /\bneet\b/i,
    /\badmission\b/i, /\bissb\b/i, /\bboard exam\b/i, /\bnews\b/i, /\btv stars?\b/i,
    /\bchildhood\b/i, /\btricked\b/i, /\bfake chatgpt\b/i, /\bfunny\b/i,
    /\bpolitics?\b/i, /\belection\b/i, /\bheadline\b/i, /\braga\b/i, /\bguitar\b/i,
    /\bdark souls\b/i, /\bstalker\b/i, /\brtx\s*50\d0\b/i,
    // Devotional / prayer / chant / worship music across religions
    /\bbelur\s+math\b/i, /\bramakrishna\s+math\b/i, /\baratrika\b/i, /\baarti\b/i,
    /\barati\b/i, /\bstotram?\b/i, /\bstuti\b/i, /\bchalisa\b/i,
    /\bkhandana\s+bhava\b/i, /\bshloka\b/i, /\bpuja\b/i, /\bpooja\b/i,
    /\bgurbani\b/i, /\bshabad\b/i, /\bwaheguru\b/i, /\brabindra\s+sangeet\b/i,
    /\bnazrul\s+geeti\b/i,
    /\bqawwali\b/i, /\bnaat\b/i, /\bnasheed\b/i, /\bhamd\b/i, /\btilawat\b/i,
    /\bazaan\b/i, /\badhan\b/i, /\bdhikr\b/i, /\bzikr\b/i,
    /\bquran\s+recitation\b/i, /\bsurah\b/i, /\bdua\b/i, /\bsufi\b/i,
    /\bghazals?\b/i, /\bgazals?\b/i,
    /\bhymns?\b/i, /\bgospel\b/i, /\bprayers?\b/i, /\bpsalms?\b/i,
    /\bgregorian\s+chant\b/i, /\bchoir\b/i, /\bpraise\s+and\s+worship\b/i,
    /\bworship\s+songs?\b/i, /\bchurch\s+(?:music|choir|service|hymn|song)\b/i,
    /\bbible\s+(?:study|verse|audio|reading)\b/i, /\bdevotional\s+songs?\b/i,
    /\bspiritual\s+music\b/i, /\bsacred\s+music\b/i, /\bvespers\b/i,
    /\bmusic\s+for\s+sleep\b/i, /\bsleep\s+music\b/i, /\brelaxing\s+(?:music|piano|jazz|rain|sounds?)\b/i,
    /\bhallelujah\b/i, /\balleluia\b/i, /\bniggun\b/i,
    /\bsutra\s+chant\b/i, /\btibetan\s+chant\b/i, /\bmonk\s+chant\b/i,
    /\bom\s+mani\b/i,
  ];

  // Distracting YouTube Home topic chips hidden in filtered mode
  const NON_TECH_CHIP_RE = /\b(music|melod(?:y|ies)|soundtracks?|mixes|gaming|chess(?:boards?)?|checkmates?|sitcoms?|chants?|hymns?|bhajan|raga|comedy|dramedy|news|bollywood|guitar|acoustic|cricket|football|drama|astrology|vlogs?|animated films?|ceremonies|cartoons?|anime|songs?|movies?|trailers?|cooking|recipes?|sports?|fitness|fashion|beauty|horoscope|tarot|pranks?|memes?|live|new year|ilan chester|devotional|worship|gospel|prayers?|nasheed|qawwali|kirtan|stotram?|aarti|gurbani|spiritual|choir|sufi|ghazals?)\b/i;

  // 64 unique, genuinely helpful CS/AI/Engineering sub-topics for endless discovery
  const TRACK_DISCOVERY_QUERIES = {
    "CS & DSA": [
      "building a compiler interpreter from scratch",
      "operating system kernel memory allocator internals",
      "database b-tree storage engine internals",
      "distributed systems raft consensus explained",
      "competitive programming dynamic programming graphs",
      "cpu architecture cache pipelining branch prediction",
      "tcp ip dns git internals how it works",
      "opengl vulkan graphics programming tutorial c++",
      "linux ebpf systems performance engineering",
      "algorithm visualization sorting shortest path",
      "game engine physics simulation c++ rust",
      "quantum computing algorithms cryptography basics",
      "real world software architecture engineering case study",
      "mit stanford computer science lecture",
    ],
    "AI / ML": [
      "transformer attention mechanism deep dive",
      "reinforcement learning simulation robotics training",
      "diffusion models mathematics explained visually",
      "building llm from scratch pytorch cuda",
      "mechanistic interpretability ai safety research",
      "brain computer interface eeg machine learning",
      "3d computer vision gaussian splatting nerf",
      "local llm quantization lora fine tuning",
      "graph neural networks explained research",
      "arxiv ai machine learning paper review",
    ],
    WebDev: [
      "scalable system design architecture deep dive",
      "browser v8 javascript engine internals",
      "docker containers kubernetes internals from scratch",
      "postgresql query optimizer indexing internals",
      "webassembly rust browser performance",
      "api design grpc graphql distributed backend",
      "django fastapi production backend architecture",
      "devops cloud infrastructure engineering",
    ],
    CybS: [
      "ghidra reverse engineering binary analysis",
      "ctf pwn binary exploitation walkthrough",
      "web security xss sqli ssrf bug bounty",
      "malware analysis digital forensics lab",
      "cryptography rsa zero knowledge proofs explained",
      "linux kernel privilege escalation research",
      "wireshark tls network packet security",
      "hardware firmware hacking iot security",
    ],
    Robotics: [
      "robotics slam path planning ros2",
      "autonomous robot kinematics control theory",
      "pid controller quadruped actuator build",
      "embedded systems stm32 esp32 robotics",
      "computer vision sensor fusion lidar",
      "mechatronics custom robot engineering build",
    ],
    EEE: [
      "pcb design high speed electronics layout",
      "fpga verilog digital logic computer build",
      "oscilloscope analog circuit debugging",
      "power electronics buck converter design",
      "rf antenna signal processing engineering",
      "transistor op-amp semiconductor physics",
    ],
    Mechanics: [
      "thermodynamics heat transfer engineering",
      "fluid mechanics aerodynamics simulation",
      "finite element analysis cad solidworks",
      "precision cnc machining lathe engineering",
      "internal combustion turbine engine design",
      "materials science metallurgy stress testing",
    ],
    "Other Engineering": [
      "linear algebra calculus intuition lecture",
      "semiconductor chip fabrication lithography",
      "aerospace rocket propulsion engineering",
      "civil structural bridge engineering analysis",
      "battery technology energy grid engineering",
      "physics probability statistics university lecture",
    ],
  };

  // Focused STEM / CS / engineering patterns allowed across ALL of YouTube
  const CORE_RESEARCH_PATTERNS = [
    /\blecture\b/i, /\buniversity\b/i, /\bresearch paper\b/i, /\barxiv\b/i,
    /\bmit\b/i, /\bstanford\b/i, /\blinear algebra\b/i, /\bcalculus\b/i,
    /\bprobability\b/i, /\bstatistics\b/i, /\bmathematics\b/i, /\bmaths?\b/i,
    /\bphysics\b/i, /\bphd\b/i, /\bengineering\b/i, /\bscientific\b/i,
    /\bcomputer\b/i, /\bprogramming\b/i, /\balgorithm\w*\b/i,
    /\bsoftware\b/i, /\bhardware\b/i, /\bsilicon\b/i, /\bchip\b/i,
    /\bserver\b/i, /\bterminal\b/i, /\bdeveloper\b/i, /\bcoding\b/i,
    /\balgebra\b/i, /\bgeometry\b/i, /\bnumber theory\b/i, /\btopology\b/i,
    /\bquantum\b/i, /\bcomputing\b/i, /\bscience\b/i, /\bastronomy\b/i,
    /\bcosmology\b/i, /\bcs\s+(?:concepts?|fundamentals?|basics?|iceberg)\b/i,
    /\bexplained\s+slowly\b/i,
  ];

  const TRACK_PATTERNS = {
    "CS & DSA": [
      /\balgorithms?\b/i, /\bdata structures?\b/i, /\bcomputer science\b/i,
      /\boperating systems?\b/i, /\bcompilers?\b/i, /\bkernel\b/i, /\blinux\b/i,
      /\bsystem design\b/i, /\bdistributed systems?\b/i, /\bdatabases?\b/i,
      /\bpostgres\w*\b/i, /\bsql\b/i, /\brust\b/i, /\bc\+\+\b/i, /\bgolang\b/i,
      /\bsoftware engineer\w*\b/i, /\bleetcode\b/i, /\bicpc\b/i,
      /\bcompetitive programming\b/i, /\bcs50\b/i, /\bprogramming\b/i,
      /\bcoding\b/i, /\bcomputer architecture\b/i, /\bdynamic programming\b/i,
      /\bgraph theory\b/i, /\bdiscrete math\w*\b/i, /\bcpu\b/i, /\bgpu\b/i,
      /\bgit\b/i, /\bopen[- ]source\b/i, /\bnetworking\b/i, /\btcp\b/i, /\bdns\b/i,
    ],
    "AI / ML": [
      /\bneural networks?\b/i, /\btransformers?\b/i, /\bllms?\b/i,
      /\bmachine learning\b/i, /\bdeep learning\b/i, /\breinforcement learning\b/i,
      /\bpytorch\b/i, /\btensorflow\b/i, /\bcuda\b/i, /\bbackprop\w*\b/i,
      /\bdiffusion\b/i, /\bpaper explained\b/i, /\bpython\b/i, /\bfine[- ]tun\w*\b/i,
      /\brag\b/i, /\bembeddings?\b/i, /\bgradient\b/i, /\bopenai\b/i,
      /\bgemini\b/i, /\bclaude\b/i, /\bkaggle\b/i, /\bdata science\b/i,
      /\bcomputer vision\b/i, /\bnlp\b/i, /\bbenchmarks?\b/i,
      /\bartificial intelligence\b/i, /\bmodel training\b/i,
    ],
    WebDev: [
      /\bweb dev\w*\b/i, /\bjavascript\b/i, /\btypescript\b/i, /\breact\b/i,
      /\bnext\.?js\b/i, /\bnode\.?js\b/i, /\bdjango\b/i, /\bfastapi\b/i,
      /\bhtml\b/i, /\bcss\b/i, /\btailwind\b/i, /\bfull[- ]stack\b/i,
      /\bfrontend\b/i, /\bbackend\b/i, /\bdocker\b/i, /\bkubernetes\b/i,
      /\bdevops\b/i, /\bci\/cd\b/i, /\bcloud\b/i, /\baws\b/i, /\bapi\b/i,
      /\bgraphql\b/i, /\brest api\b/i, /\bterraform\b/i, /\bnginx\b/i,
    ],
    CybS: [
      /\bcyber\s?security\b/i, /\bctfs?\b/i, /\breverse engineer\w*\b/i,
      /\bexploits?\b/i, /\bvulnerabilit\w*\b/i, /\bcryptography\b/i,
      /\bpenetration test\w*\b/i, /\bpentest\w*\b/i, /\bmalware\b/i,
      /\bbug bounty\b/i, /\bethical hacking\b/i, /\bghidra\b/i, /\bxss\b/i,
      /\bsqli\b/i, /\bssrf\b/i, /\bidor\b/i, /\bkalilinux\b/i, /\bkali linux\b/i,
      /\bburp suite\b/i, /\bwire?shark\b/i, /\bnmap\b/i, /\bforensics\b/i,
      /\bzero[- ]day\b/i, /\binfosec\b/i, /\bactive directory\b/i, /\bssh\b/i,
      /\bhttp\b/i, /\bhackthebox\b/i, /\btryhackme\b/i,
    ],
    Robotics: [
      /\brobotics?\b/i, /\bmechatronics?\b/i, /\bautonomous\b/i, /\bros2?\b/i,
      /\bservo\b/i, /\bactuator\b/i, /\bquadruped\b/i, /\bdrone\b/i,
      /\bkinematics\b/i, /\bslam\b/i, /\blidar\b/i, /\bcontrol systems?\b/i,
      /\bpid controller\b/i, /\barduino\b/i, /\besp32\b/i, /\braspberry pi\b/i,
      /\bbci\b/i, /\bbrain[- ]computer\b/i, /\bneuroscience\b/i, /\beeg\b/i,
      /\b3d print\w*\b/i, /\bembedded\b/i,
    ],
    EEE: [
      /\bcircuit\w*\b/i, /\bop[- ]?amp\b/i, /\bpcb\b/i, /\boscilloscope\b/i,
      /\btransistor\b/i, /\bmosfet\b/i, /\bvoltage\b/i, /\bcurrent\b/i,
      /\bcapacitor\b/i, /\binductor\b/i, /\bresistor\b/i, /\bsolder\w*\b/i,
      /\bfpga\b/i, /\bverilog\b/i, /\bmicrocontroller\b/i, /\bstm32\b/i,
      /\belectronics?\b/i, /\belectrical\b/i, /\bpower supply\b/i,
      /\bsignal processing\b/i, /\bsemiconductor\b/i, /\bschematic\b/i,
      /\brf\b/i, /\bantenna\b/i, /\bbreadboard\b/i, /\bbuck converter\b/i,
    ],
    Mechanics: [
      /\bmechanical\b/i, /\bthermodynamics\b/i, /\bfluid mechanics\b/i,
      /\bsolidworks\b/i, /\bcad\b/i, /\bfinite element\b/i, /\bfea\b/i,
      /\bgear\w*\b/i, /\bturbine\b/i, /\bengine\b/i, /\bpiston\b/i,
      /\bmachining\b/i, /\blathe\b/i, /\bcnc\b/i, /\bmetallurgy\b/i,
      /\baerodynamics\b/i, /\bstructural\b/i, /\bmaterials science\b/i,
      /\bhydraulics?\b/i, /\bpneumatics?\b/i, /\btorque\b/i, /\bstress analysis\b/i,
      /\bbearing\b/i, /\bmanufacturing\b/i,
    ],
    "Other Engineering": [
      /\bcivil engineering\b/i, /\bchemical engineering\b/i, /\bquantum computing\b/i,
      /\baerospace\b/i, /\brocket\b/i, /\bbridge\b/i, /\bconcrete\b/i,
      /\bbiomedical\b/i, /\bbiochemistry\b/i, /\bchemistry\b/i, /\bnuclear\b/i,
      /\bmaterials?\b/i, /\binfrastructure\b/i, /\benergy grid\b/i,
      /\bsolar\b/i, /\bbattery\b/i, /\bsemiconductor fab\b/i,
      /\bexperiment\b/i, /\bresearch\b/i,
    ],
  };

  function parseDurationSeconds(text) {
    if (!text || typeof text !== "string") return null;
    const clean = text.replace(/^[♪♫\s]+/, "").trim();
    if (!/^\d{1,2}(:\d{2}){1,2}$/.test(clean)) return null;
    const parts = clean.split(":").map((n) => parseInt(n, 10));
    if (parts.some((n) => !Number.isFinite(n))) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }

  function parseKeywordList(raw) {
    if (!raw || typeof raw !== "string") return [];
    return raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length >= 2);
  }

  function getMajorById(majorId) {
    return MAJORS.find((m) => m.id === majorId) || MAJORS[0];
  }

  const HINDI_HINT_RE = /\b(in\s+hindi|hindi\s+tutorial|hinglish|urdu|kaise|kya\s+hai|banaye|samjhe|seekhe)\b/i;
  const BENGALI_HINT_RE = /\b(in\s+bangla|bangla\s+tutorial|bengali|kivabe|kibhabe|shikhun)\b/i;

  function detectVideoLanguage(title = "", channel = "") {
    const text = `${title} ${channel}`;
    if (/[\u0980-\u09FF]/.test(text)) return "bn";
    if (/[\u0900-\u097F]/.test(text)) return "hi";
    if (/[\u0600-\u06FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF\u0400-\u04FF]/.test(text)) return "other";
    if (BENGALI_HINT_RE.test(text)) return "bn";
    if (HINDI_HINT_RE.test(text)) return "hi";
    return "en";
  }

  function matchesLanguageFilter(title = "", channel = "", languageFilter = "all") {
    if (!languageFilter || languageFilter === "all") return true;
    const lang = detectVideoLanguage(title, channel);
    if (languageFilter === "en") return lang === "en";
    if (languageFilter === "en+bn") return lang === "en" || lang === "bn";
    if (languageFilter === "en+hi") return lang === "en" || lang === "hi";
    if (languageFilter === "bn") return lang === "bn";
    if (languageFilter === "hi") return lang === "hi";
    return true;
  }

  function scoreVideoLocal({
    title = "",
    channel = "",
    isShort = false,
    isMix = false,
    isMusic = false,
    durationSec = null,
    whitelistedNames = new Set(),
    blockedChannels = new Set(),
    activeTracks = null,
    languageFilter = "all",
    minDurationMin = 0,
    customBlockWords = "",
    customAllowWords = "",
  } = {}) {
    if (isShort) return { decision: "block", reason: "YouTube Short" };
    if (isMix) return { decision: "block", reason: "YouTube Mix / Radio" };
    if (isMusic) return { decision: "block", reason: "YouTube Music track" };

    const normChannel = channel.trim().toLowerCase();
    if (normChannel && blockedChannels && blockedChannels.has(normChannel)) {
      return { decision: "block", reason: "Hidden channel" };
    }

    // Language gate runs before whitelist so language preference always wins
    if (languageFilter && languageFilter !== "all" && !matchesLanguageFilter(title, channel, languageFilter)) {
      return { decision: "block", reason: `Language filter (${languageFilter})` };
    }

    const combined = `${title} ${channel}`.trim();
    const combinedLower = combined.toLowerCase();

    // User-defined custom blocked keywords always win
    for (const kw of parseKeywordList(customBlockWords)) {
      if (combinedLower.includes(kw)) {
        return { decision: "block", reason: `Blocked word: ${kw}` };
      }
    }

    // Strong blacklist runs first so clickbait mentioning "AI" is caught immediately
    for (const pat of NON_TECH_PATTERNS) {
      if (pat.test(combined)) {
        return { decision: "block", reason: "Non-tech keyword match" };
      }
    }

    // Minimum duration gate (blocks low-value micro-clips)
    const minMin = Number(minDurationMin) || 0;
    if (minMin > 0 && Number.isFinite(durationSec) && durationSec < minMin * 60) {
      return { decision: "block", reason: `Shorter than ${minMin}m` };
    }

    // User-defined custom allowed keywords
    for (const kw of parseKeywordList(customAllowWords)) {
      if (combinedLower.includes(kw)) {
        return { decision: "allow", reason: `Allowed word: ${kw}` };
      }
    }

    if (normChannel && whitelistedNames.has(normChannel)) {
      return { decision: "allow", reason: "Curated study channel" };
    }

    const tracksToCheck =
      Array.isArray(activeTracks) && activeTracks.length > 0 ? activeTracks : TOPICS;

    for (const track of tracksToCheck) {
      const pats = TRACK_PATTERNS[track];
      if (!pats) continue;
      for (const pat of pats) {
        if (pat.test(combined)) {
          return { decision: "allow", reason: `Match: ${track}` };
        }
      }
    }

    for (const pat of CORE_RESEARCH_PATTERNS) {
      if (pat.test(combined)) {
        return { decision: "allow", reason: "STEM / Research core match" };
      }
    }

    return { decision: "ambiguous", reason: "Outside selected tracks" };
  }

  function getProfileRecommendedChannels(catalog, majorId, activeTracks, limit = 24) {
    if (!Array.isArray(catalog) || catalog.length === 0) return [];
    const major = getMajorById(majorId);
    const chosenTracks =
      Array.isArray(activeTracks) && activeTracks.length > 0
        ? activeTracks
        : major.defaultTracks;
    const trackSet = new Set(chosenTracks);
    const primarySet = new Set(major.defaultTracks);

    // Group matching channels by track so combined selections stay balanced
    const buckets = new Map();
    for (const t of chosenTracks) buckets.set(t, []);

    for (const ch of catalog) {
      if (!trackSet.has(ch.topic)) continue;
      const score =
        (ch.pack ? 10 : 0) +
        (primarySet.has(ch.topic) ? 4 : 0) +
        (major.defaultTracks[0] === ch.topic ? 2 : 0);
      buckets.get(ch.topic).push({ ch, score });
    }

    for (const list of buckets.values()) {
      list.sort((a, b) => b.score - a.score || a.ch.name.localeCompare(b.ch.name));
    }

    // Round-robin pick across all chosen tracks up to limit
    const result = [];
    const seen = new Set();
    let round = 0;
    while (result.length < limit) {
      let pickedAny = false;
      for (const t of chosenTracks) {
        const list = buckets.get(t);
        if (!list || round >= list.length) continue;
        const item = list[round].ch;
        if (!seen.has(item.id)) {
          seen.add(item.id);
          result.push(item);
          pickedAny = true;
          if (result.length >= limit) break;
        }
      }
      if (!pickedAny) break;
      round++;
    }

    return result;
  }

  function interleaveVideos(videos, maxConsecutive = 2) {
    if (!Array.isArray(videos) || videos.length <= maxConsecutive) {
      return Array.isArray(videos) ? [...videos] : [];
    }
    const pool = [...videos];
    const result = [];
    let lastKey = "";
    let streak = 0;

    while (pool.length > 0) {
      let pickIdx = 0;
      for (let i = 0; i < pool.length; i++) {
        const key = pool[i]?.channelId || pool[i]?.channelName || "";
        if (key !== lastKey || streak < maxConsecutive) {
          pickIdx = i;
          break;
        }
      }
      const [item] = pool.splice(pickIdx, 1);
      const itemKey = item?.channelId || item?.channelName || "";
      if (itemKey === lastKey) {
        streak++;
      } else {
        lastKey = itemKey;
        streak = 1;
      }
      result.push(item);
    }

    return result;
  }

  window.DevTubeFilter = {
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
    detectVideoLanguage,
    matchesLanguageFilter,
    scoreVideoLocal,
    getProfileRecommendedChannels,
    interleaveVideos,
  };
})();
