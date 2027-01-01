(() => {
  const STUDY_TEMPLATES = [
    {
      id: "dsa-cp",
      label: "DSA & CP",
      title: "DSA & Competitive Programming",
      defaultMin: 35,
      topics: [
        "Time & Space Complexity Analysis",
        "Arrays, Two Pointers & Sliding Window",
        "Binary Search & Prefix Sums",
        "Stacks, Queues & Monotonic Structures",
        "Recursion & Backtracking",
        "Linked Lists & Hash Maps",
        "Binary Trees & BST Traversals",
        "Heaps & Priority Queues",
        "Graphs: BFS, DFS & Topological Sort",
        "Shortest Paths: Dijkstra & Bellman-Ford",
        "Disjoint Set Union & Minimum Spanning Tree",
        "Dynamic Programming Patterns",
      ],
    },
    {
      id: "ai-ml",
      label: "AI / ML",
      title: "AI & Machine Learning Core",
      defaultMin: 40,
      topics: [
        "Linear Algebra & Matrix Calculus Review",
        "Probability, Bayes Rule & Distributions",
        "Linear & Logistic Regression",
        "Bias-Variance Tradeoff & Regularisation",
        "Decision Trees & Gradient Boosting",
        "Neural Networks & Backpropagation",
        "PyTorch Training Loop From Scratch",
        "CNNs & Computer Vision Basics",
        "Attention & Transformer Architecture",
        "Fine-Tuning, RAG & Evaluation Metrics",
      ],
    },
    {
      id: "cs-core",
      label: "CS Core",
      title: "CS Core: OS, DB & Networks",
      defaultMin: 45,
      topics: [
        "Processes, Threads & Scheduling",
        "Concurrency, Mutexes & Deadlocks",
        "Virtual Memory & Page Tables",
        "File Systems & Disk I/O",
        "Relational Model & SQL Indexing",
        "B-Trees & Database Storage Engines",
        "Transactions & ACID Isolation Levels",
        "TCP/IP, UDP & Congestion Control",
        "DNS, HTTP/2 & TLS Handshake",
        "Distributed Consensus & Raft Basics",
      ],
    },
    {
      id: "cybs-lab",
      label: "CybS Lab",
      title: "Cybersecurity Lab Roadmap",
      defaultMin: 35,
      topics: [
        "Linux Permissions, Processes & Networking",
        "Reconnaissance, Nmap & Enumeration",
        "HTTP Internals & Web Proxy Basics",
        "OWASP Top 10: XSS, SQLi & SSRF",
        "Authentication, JWT & OAuth Pitfalls",
        "Binary Basics & ELF Memory Layout",
        "Reverse Engineering with Ghidra",
        "CTF Practice & Writeup Workflow",
      ],
    },
  ];

  const SPEED_CHOICES = [1.0, 1.25, 1.5, 1.75, 2.0];

  function genId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function safeLectureUrl(rawUrl, fallbackTopic) {
    if (typeof rawUrl === "string" && rawUrl.startsWith("https://www.youtube.com/")) {
      return rawUrl;
    }
    const q = encodeURIComponent(`${fallbackTopic || "computer science"} lecture explained`);
    return `https://www.youtube.com/results?search_query=${q}`;
  }

  function formatHours(min) {
    const m = Math.max(0, Math.round(min || 0));
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem === 0 ? `${h}h` : `${h}h ${rem}m`;
  }

  function daysUntil(dateStr) {
    if (!dateStr || typeof dateStr !== "string") return null;
    const target = Date.parse(`${dateStr}T23:59:59`);
    if (!Number.isFinite(target)) return null;
    const diff = target - Date.now();
    return Math.max(0, Math.ceil(diff / 86400000));
  }

  function computePlanStats(plans, speed = 1.5) {
    const safeSpeed = Number(speed) >= 1 ? Number(speed) : 1;
    const list = Array.isArray(plans) ? plans : [];
    let totalTopics = 0;
    let doneTopics = 0;
    let remainingMin = 0;
    const courseStats = [];
    let upNext = null;

    const sortedForNext = [...list].sort((a, b) => {
      const da = daysUntil(a?.deadline);
      const db = daysUntil(b?.deadline);
      if (da !== null && db !== null) return da - db;
      if (da !== null) return -1;
      if (db !== null) return 1;
      return 0;
    });

    for (const course of sortedForNext) {
      const topics = Array.isArray(course?.topics) ? course.topics : [];
      const firstOpen = topics.find((t) => !t.done);
      if (firstOpen && !upNext) {
        upNext = { course, topic: firstOpen, daysLeft: daysUntil(course.deadline) };
      }
    }

    for (const course of list) {
      const topics = Array.isArray(course?.topics) ? course.topics : [];
      const cTotal = topics.length;
      const cDone = topics.filter((t) => t.done).length;
      const cRemMin = topics
        .filter((t) => !t.done)
        .reduce((sum, t) => sum + (Number(t.minutes) || 30), 0);
      totalTopics += cTotal;
      doneTopics += cDone;
      remainingMin += cRemMin;
      const dLeft = daysUntil(course.deadline);
      const divisor = dLeft !== null ? Math.max(1, dLeft) : null;
      const effMin = Math.round(cRemMin / safeSpeed);
      courseStats.push({
        id: course.id,
        total: cTotal,
        done: cDone,
        pct: cTotal > 0 ? Math.round((cDone / cTotal) * 100) : 0,
        remainingMin: cRemMin,
        effectiveMin: effMin,
        daysLeft: dLeft,
        dailyTopics: divisor !== null ? Math.max(1, Math.ceil((cTotal - cDone) / divisor)) : null,
        dailyMin: divisor !== null ? Math.ceil(effMin / divisor) : null,
      });
    }

    const effectiveMin = Math.round(remainingMin / safeSpeed);
    const savedMin = Math.max(0, remainingMin - effectiveMin);
    return {
      totalTopics,
      doneTopics,
      pct: totalTopics > 0 ? Math.round((doneTopics / totalTopics) * 100) : 0,
      remainingMin,
      effectiveMin,
      savedMin,
      speed: safeSpeed,
      courseStats,
      upNext,
    };
  }

  function exportCourseMarkdown(course) {
    const title = course?.title || "Study Course";
    const topics = Array.isArray(course?.topics) ? course.topics : [];
    const lines = [`# ${title}`, ""];
    if (course?.deadline) lines.push(`- **Target deadline:** ${course.deadline}`);
    const doneCount = topics.filter((t) => t.done).length;
    lines.push(`- **Progress:** ${doneCount}/${topics.length}`, "");
    lines.push("## Syllabus & Notes", "");
    for (const t of topics) {
      const check = t.done ? "x" : " ";
      const link = t.url && t.url.startsWith("https://www.youtube.com/")
        ? `[${t.title}](${t.url})`
        : t.title;
      lines.push(`- [${check}] ${link} _(${t.minutes || 30}m)_`);
      if (Array.isArray(t.notes) && t.notes.length > 0) {
        for (const n of t.notes) {
          const tsUrl = t.url && t.url.startsWith("https://www.youtube.com/") && Number.isFinite(n.timeSec)
            ? `${t.url}${t.url.includes("?") ? "&" : "?"}t=${Math.floor(n.timeSec)}s`
            : "";
          const tsLabel = n.timeLabel || `${Math.floor((n.timeSec || 0) / 60)}:${String(Math.floor((n.timeSec || 0) % 60)).padStart(2, "0")}`;
          const tsPart = tsUrl ? `[${tsLabel}](${tsUrl})` : `\`${tsLabel}\``;
          lines.push(`  - ${tsPart} — ${n.text || ""}`);
        }
      }
    }
    lines.push("");
    return lines.join("\n");
  }

  function downloadMarkdown(filename, content) {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function buildStudyPlanPage(ctx) {
    const {
      state,
      h,
      clearEl,
      svgIcon,
      pomoWidget,
      onModeChange,
      onThemeChange,
      onSavePlans,
      onSpeedChange,
      onStartSprint,
      onImportQueue,
      onImportPlaylist,
      onOpenCatalog,
      watchStats,
      wellbeingRange = "today",
      blockedToday = 0,
      onWellbeingRangeChange,
      onResetWatchToday,
      onReclassifyVideo,
    } = ctx;

    const plans = Array.isArray(state.studyPlans) ? state.studyPlans : [];
    const activeSpeed = Number(state.settings.studyPlaybackRate) >= 1.25
      ? Number(state.settings.studyPlaybackRate)
      : 1.5;
    const stats = computePlanStats(plans, activeSpeed);
    const statsById = new Map(stats.courseStats.map((s) => [s.id, s]));

    // Header
    const btnOriginal = h("button", {
      type: "button",
      className: `dt-seg-btn${state.settings.homeMode === "filtered" ? " dt-active" : ""}`,
      textContent: "Original YT",
      on: { click: () => onModeChange("filtered") },
    });
    const btnStudy = h("button", {
      type: "button",
      className: `dt-seg-btn${state.settings.homeMode === "study" ? " dt-active" : ""}`,
      textContent: "Study Plan",
      on: { click: () => onModeChange("study") },
    });
    const btnRss = h("button", {
      type: "button",
      className: `dt-seg-btn${state.settings.homeMode === "research" ? " dt-active" : ""}`,
      textContent: "RSS Feed",
      on: { click: () => onModeChange("research") },
    });

    const colorTheme = state.settings.colorTheme === "focused" ? "focused" : "original";
    const themeBtns = [
      h("button", {
        type: "button",
        className: `dt-seg-btn${colorTheme === "original" ? " dt-active" : ""}`,
        textContent: "Original",
        on: { click: () => onThemeChange("original") },
      }),
      h("button", {
        type: "button",
        className: `dt-seg-btn${colorTheme === "focused" ? " dt-active" : ""}`,
        textContent: "Focused",
        on: { click: () => onThemeChange("focused") },
      }),
    ];

    const catalogBtn = h("button", {
      type: "button",
      className: "dt-btn",
      textContent: "100 Study Channels",
      on: { click: () => onOpenCatalog() },
    });

    const header = h(
      "div",
      { className: "dt-header" },
      h(
        "div",
        { className: "dt-brand" },
        h("div", { className: "dt-brand-badge", textContent: ">_" }),
        h(
          "div",
          { className: "dt-brand-text" },
          h("div", { className: "dt-title", textContent: "Study Plan" }),
          h("div", {
            className: "dt-subtitle",
            textContent: `${plans.length} courses · ${stats.doneTopics}/${stats.totalTopics} topics done`,
          })
        )
      ),
      h(
        "div",
        { className: "dt-header-actions" },
        h("div", { className: "dt-seg", role: "group", "aria-label": "Home mode" }, btnOriginal, btnStudy, btnRss),
        h("div", { className: "dt-seg", role: "group", "aria-label": "Theme" }, ...themeBtns),
        pomoWidget,
        catalogBtn
      )
    );

    // Summary stat cards + Up Next
    const speedSel = h(
      "select",
      {
        className: "dt-select dt-study-speed-sel",
        value: String(activeSpeed),
        "aria-label": "Study playback speed",
        on: {
          change: () => {
            const val = Number(speedSel.value) || 1.5;
            onSpeedChange(autoSpeedCheck.checked ? val : 0, val);
          },
        },
      },
      ...SPEED_CHOICES.map((sp) =>
        h("option", { value: String(sp), selected: activeSpeed === sp, textContent: `${sp.toFixed(sp % 1 === 0 ? 1 : 2).replace(/0$/, "")}x` })
      )
    );
    speedSel.value = String(activeSpeed);

    const autoSpeedCheck = h("input", {
      type: "checkbox",
      className: "dt-cat-check",
      checked: Number(state.settings.studyPlaybackRate) >= 1.25,
      on: {
        change: () => {
          const val = Number(speedSel.value) || 1.5;
          onSpeedChange(autoSpeedCheck.checked ? val : 0, val);
        },
      },
    });

    const upNextContent = stats.upNext
      ? h(
          "div",
          { className: "dt-upnext-body" },
          h("div", { className: "dt-upnext-title", textContent: stats.upNext.topic.title }),
          h("div", {
            className: "dt-upnext-meta",
            textContent: `${stats.upNext.course.title}${stats.upNext.daysLeft !== null ? ` · ${stats.upNext.daysLeft}d left` : ""} · ${stats.upNext.topic.minutes || 30}m`,
          }),
          h(
            "div",
            { className: "dt-upnext-actions" },
            h("a", {
              className: "dt-btn dt-btn-primary",
              href: safeLectureUrl(stats.upNext.topic.url, stats.upNext.topic.title),
              target: "_blank",
              rel: "noopener noreferrer",
              textContent: stats.upNext.topic.url ? "Watch lecture" : "Find lecture",
            }),
            h("button", {
              type: "button",
              className: "dt-btn",
              textContent: "Start 25m sprint",
              on: { click: () => onStartSprint() },
            })
          )
        )
      : h("div", {
          className: "dt-upnext-meta",
          textContent: "Add a course or load a template below to get your next lecture",
        });

    const summary = h(
      "div",
      { className: "dt-study-stats" },
      h(
        "div",
        { className: "dt-study-stat" },
        h("div", { className: "dt-study-stat-label", textContent: "Syllabus progress" }),
        h("div", { className: "dt-study-stat-val", textContent: `${stats.pct}%` }),
        h("div", { className: "dt-study-stat-sub", textContent: `${stats.doneTopics} of ${stats.totalTopics} topics completed` })
      ),
      h(
        "div",
        { className: "dt-study-stat" },
        h("div", { className: "dt-study-stat-label", textContent: "Remaining workload" }),
        h("div", { className: "dt-study-stat-val", textContent: formatHours(stats.remainingMin) }),
        h("div", { className: "dt-study-stat-sub", textContent: "Estimated at 1.0x speed" })
      ),
      h(
        "div",
        { className: "dt-study-stat" },
        h("div", { className: "dt-study-stat-label", textContent: `Finish time @ ${activeSpeed}x` }),
        h("div", { className: "dt-study-stat-val", textContent: formatHours(stats.effectiveMin) }),
        h("div", { className: "dt-study-stat-sub", textContent: `Saves ${formatHours(stats.savedMin)}` }),
        h(
          "div",
          { className: "dt-study-speed-row" },
          speedSel,
          h("label", { className: "dt-study-auto-label" }, autoSpeedCheck, "Auto-apply on videos")
        )
      ),
      h(
        "div",
        { className: "dt-study-stat dt-upnext" },
        h("div", { className: "dt-study-stat-label", textContent: "Up next" }),
        upNextContent
      )
    );

    // Course composer + 1-click templates
    const titleInput = h("input", {
      type: "text",
      className: "dt-input dt-study-input",
      placeholder: "Course title (e.g. Data Structures)",
    });
    const dateInput = h("input", {
      type: "date",
      className: "dt-input dt-study-date",
      title: "Target exam or completion deadline",
    });
    const minSel = h(
      "select",
      { className: "dt-select", "aria-label": "Default minutes per topic" },
      ...[20, 30, 35, 45, 60].map((m) =>
        h("option", { value: String(m), selected: m === 35, textContent: `${m}m / topic` })
      )
    );
    minSel.value = "35";
    const topicsArea = h("textarea", {
      className: "dt-input dt-study-textarea",
      placeholder: "Paste syllabus topics, one per line",
      rows: "3",
    });
    const createBtn = h(
      "button",
      {
        type: "button",
        className: "dt-btn dt-btn-primary",
        on: {
          click: () => {
            const title = titleInput.value.trim();
            const lines = topicsArea.value
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean);
            if (!title || lines.length === 0) return;
            const mins = Number(minSel.value) || 35;
            const next = [
              {
                id: genId("course"),
                title,
                deadline: dateInput.value || "",
                topics: lines.map((line) => ({
                  id: genId("t"),
                  title: line,
                  minutes: mins,
                  url: "",
                  done: false,
                })),
              },
              ...plans,
            ];
            onSavePlans(next);
          },
        },
      },
      svgIcon("plus"),
      "Create course"
    );

    const templateBtns = STUDY_TEMPLATES.map((tpl) =>
      h("button", {
        type: "button",
        className: "dt-btn",
        textContent: `+ ${tpl.label}`,
        on: {
          click: () => {
            const existing = plans.some((p) => p.templateId === tpl.id);
            if (existing) return;
            const next = [
              ...plans,
              {
                id: genId("course"),
                templateId: tpl.id,
                title: tpl.title,
                deadline: "",
                topics: tpl.topics.map((line) => ({
                  id: genId("t"),
                  title: line,
                  minutes: tpl.defaultMin,
                  url: "",
                  done: false,
                })),
              },
            ];
            onSavePlans(next);
          },
        },
      })
    );

    const queueCount = Array.isArray(state.queue) ? state.queue.length : 0;
    const importQueueBtn = h("button", {
      type: "button",
      className: "dt-btn",
      textContent: `Import Study Queue (${queueCount})`,
      disabled: queueCount === 0,
      on: { click: () => onImportQueue() },
    });

    const playlistInput = h("input", {
      type: "text",
      className: "dt-input dt-study-input",
      placeholder: "Paste YouTube playlist URL (e.g. MIT, CS50, Karpathy...)",
    });
    const playlistStatus = h("span", { className: "dt-study-pl-msg", textContent: "" });
    const playlistBtn = h("button", {
      type: "button",
      className: "dt-btn",
      textContent: "Import playlist",
      on: {
        click: async () => {
          const raw = playlistInput.value.trim();
          if (!raw) {
            playlistStatus.textContent = "Paste a YouTube playlist URL";
            return;
          }
          if (typeof onImportPlaylist !== "function") return;
          playlistBtn.disabled = true;
          playlistStatus.textContent = "Fetching playlist lectures...";
          const res = await onImportPlaylist(raw, dateInput.value || "");
          playlistBtn.disabled = false;
          if (!res?.ok) {
            playlistStatus.textContent = res?.error || "Could not import playlist";
          } else {
            playlistInput.value = "";
            playlistStatus.textContent = `Imported ${res.count} lectures`;
          }
        },
      },
    });

    const composer = h(
      "div",
      { className: "dt-study-composer" },
      h(
        "div",
        { className: "dt-study-playlist-row" },
        playlistInput,
        playlistBtn,
        playlistStatus
      ),
      h(
        "div",
        { className: "dt-study-composer-row" },
        titleInput,
        dateInput,
        minSel,
        createBtn
      ),
      topicsArea,
      h(
        "div",
        { className: "dt-study-templates" },
        h("span", { className: "dt-profile-label", textContent: "Templates:" }),
        ...templateBtns,
        importQueueBtn
      )
    );

    // Course list
    const courseGrid = h("div", { className: "dt-study-courses" });
    if (plans.length === 0) {
      courseGrid.appendChild(
        h("div", {
          className: "dt-empty",
          textContent: "No courses yet — paste your syllabus above or click a starter template (DSA & CP, AI / ML, CS Core, CybS Lab)",
        })
      );
    } else {
      for (const course of plans) {
        const cs = statsById.get(course.id) || { done: 0, total: 0, pct: 0, daysLeft: null, dailyMin: null };
        const paceParts = [];
        if (cs.daysLeft !== null) paceParts.push(`${cs.daysLeft}d left`);
        if (cs.dailyMin !== null && cs.done < cs.total) paceParts.push(`${formatHours(cs.dailyMin)}/day @ ${activeSpeed}x`);
        if (cs.total > 0 && cs.done === cs.total) paceParts.push("Complete");
        const metaText = paceParts.length ? paceParts.join(" · ") : `${cs.done}/${cs.total} done`;

        const addTopicInput = h("input", {
          type: "text",
          className: "dt-input dt-study-add-input",
          placeholder: "Add topic",
        });
        const addUrlInput = h("input", {
          type: "text",
          className: "dt-input dt-study-url-input",
          placeholder: "Optional YouTube URL",
        });
        const addTopicBtn = h("button", {
          type: "button",
          className: "dt-btn",
          textContent: "Add",
          on: {
            click: () => {
              const tTitle = addTopicInput.value.trim();
              if (!tTitle) return;
              const rawUrl = addUrlInput.value.trim();
              const safeUrl = rawUrl.startsWith("https://www.youtube.com/") ? rawUrl : "";
              const updated = plans.map((p) =>
                p.id !== course.id
                  ? p
                  : {
                      ...p,
                      topics: [
                        ...(p.topics || []),
                        { id: genId("t"), title: tTitle, minutes: 30, url: safeUrl, done: false },
                      ],
                    }
              );
              onSavePlans(updated);
            },
          },
        });

        const exportMdBtn = h("button", {
          type: "button",
          className: "dt-btn",
          textContent: "Export .md",
          title: "Download syllabus and timestamped notes as Markdown",
          on: {
            click: () => {
              const slug = (course.title || "study-plan").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "study-plan";
              downloadMarkdown(`${slug}-notes.md`, exportCourseMarkdown(course));
            },
          },
        });

        const deleteCourseBtn = h("button", {
          type: "button",
          className: "dt-btn dt-btn-danger",
          textContent: "Delete",
          on: {
            click: () => {
              onSavePlans(plans.filter((p) => p.id !== course.id));
            },
          },
        });

        const fillEl = h("div", { className: "dt-bulk-fill" });
        fillEl.style.setProperty("width", `${cs.pct}%`);

        const topicRows = (course.topics || []).map((t) => {
          const cb = h("input", {
            type: "checkbox",
            className: "dt-cat-check",
            checked: Boolean(t.done),
            "aria-label": `Mark ${t.title} complete`,
            on: {
              change: () => {
                const updated = plans.map((p) =>
                  p.id !== course.id
                    ? p
                    : {
                        ...p,
                        topics: p.topics.map((x) => (x.id === t.id ? { ...x, done: cb.checked } : x)),
                      }
                );
                onSavePlans(updated);
              },
            },
          });

          const rmBtn = h("button", {
            type: "button",
            className: "dt-study-rm",
            textContent: "\u00d7",
            title: "Remove topic",
            on: {
              click: () => {
                const updated = plans.map((p) =>
                  p.id !== course.id ? p : { ...p, topics: p.topics.filter((x) => x.id !== t.id) }
                );
                onSavePlans(updated);
              },
            },
          });

          const notes = Array.isArray(t.notes) ? t.notes : [];
          const noteBadge = notes.length > 0
            ? h("span", { className: "dt-study-note-badge", textContent: `${notes.length} note${notes.length === 1 ? "" : "s"}` })
            : null;

          const noteList = notes.length > 0
            ? h(
                "div",
                { className: "dt-study-notes" },
                ...notes.map((n) => {
                  const tsUrl = t.url && t.url.startsWith("https://www.youtube.com/") && Number.isFinite(n.timeSec)
                    ? `${t.url}${t.url.includes("?") ? "&" : "?"}t=${Math.floor(n.timeSec)}s`
                    : safeLectureUrl(t.url, t.title);
                  return h(
                    "div",
                    { className: "dt-study-note-item" },
                    h("a", {
                      className: "dt-study-note-ts",
                      href: tsUrl,
                      target: "_blank",
                      rel: "noopener noreferrer",
                      textContent: n.timeLabel || "0:00",
                    }),
                    h("span", { className: "dt-study-note-text", textContent: n.text || "" })
                  );
                })
              )
            : null;

          return h(
            "div",
            { className: `dt-study-topic${t.done ? " dt-done" : ""}` },
            h(
              "div",
              { className: "dt-study-topic-row" },
              h("div", { className: "dt-study-topic-left" }, cb, h("span", { className: "dt-study-topic-title", textContent: t.title }), noteBadge),
              h(
                "div",
                { className: "dt-study-topic-right" },
                h("span", { className: "dt-card-time", textContent: `${t.minutes || 30}m` }),
                h("a", {
                  className: "dt-cat-btn dt-cat-btn-rss",
                  href: safeLectureUrl(t.url, t.title),
                  target: "_blank",
                  rel: "noopener noreferrer",
                  textContent: t.url ? "Watch" : "Find",
                }),
                rmBtn
              )
            ),
            noteList
          );
        });

        courseGrid.appendChild(
          h(
            "article",
            { className: "dt-study-course" },
            h(
              "div",
              { className: "dt-study-course-head" },
              h(
                "div",
                null,
                h("div", { className: "dt-study-course-title", textContent: course.title }),
                h("div", { className: "dt-study-course-meta", textContent: `${cs.done}/${cs.total} · ${cs.pct}% · ${metaText}` })
              ),
              h("div", { className: "dt-study-course-btns" }, exportMdBtn, deleteCourseBtn)
            ),
            h("div", { className: "dt-bulk-track" }, fillEl),
            h("div", { className: "dt-study-topic-list" }, ...topicRows),
            h("div", { className: "dt-study-add-row" }, addTopicInput, addUrlInput, addTopicBtn)
          )
        );
      }
    }

    const wellbeingWidget =
      typeof window !== "undefined" && window.DevTubeWellbeing
        ? window.DevTubeWellbeing.buildWellbeingWidget({
            stats: watchStats,
            blockedToday,
            range: wellbeingRange,
            compact: false,
            onRangeChange: onWellbeingRangeChange,
            onResetToday: onResetWatchToday,
            onReclassify: onReclassifyVideo,
          })
        : null;

    const shell = h("div", { className: "dt-shell" }, header, summary, wellbeingWidget, composer, courseGrid);
    const root = h("section", { id: "dt-study-root", dataset: { theme: colorTheme } }, shell);
    return root;
  }

  window.DevTubeStudyPlan = {
    STUDY_TEMPLATES,
    computePlanStats,
    exportCourseMarkdown,
    buildStudyPlanPage,
  };
})();
