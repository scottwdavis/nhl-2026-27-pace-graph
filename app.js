(() => {
  const TEAM_DATA = window.NHL_DATA;
  const PLAYER_DATA = window.NHL_PLAYERS;

  if (!TEAM_DATA || !Array.isArray(TEAM_DATA.teams)) {
    document.getElementById("subtitle").textContent =
      "Missing data/nhl-2026-27.js. Run refresh-data.ps1 to generate it.";
    return;
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  const VB_W = 1240;
  const VB_H_TEAMS = 1040;
  const VB_H_PLAYERS = 760;
  const PAD = { top: 32, right: 156, bottom: 52, left: 64 };
  const PLOT_W = VB_W - PAD.left - PAD.right;

  function currentVBH() {
    return state.tab === "teams" ? VB_H_TEAMS : VB_H_PLAYERS;
  }
  function currentPlotH() {
    return currentVBH() - PAD.top - PAD.bottom;
  }

  // --- Fix any mojibake UTF-8 names from Windows PowerShell 5.1 Invoke-RestMethod ---
  function fixNameEncoding(str) {
    if (!str || !/[\u00C0-\u00DF][\u0080-\u00BF]/.test(str)) return str;
    try {
      const bytes = new Uint8Array([...str].map((c) => c.charCodeAt(0) & 0xff));
      return new TextDecoder("utf-8").decode(bytes);
    } catch (_) {
      return str;
    }
  }
  if (PLAYER_DATA && Array.isArray(PLAYER_DATA.players)) {
    for (const p of PLAYER_DATA.players) {
      p.firstName = fixNameEncoding(p.firstName);
      p.lastName = fixNameEncoding(p.lastName);
      p.name = fixNameEncoding(p.name);
    }
  }

  // --- Theme management (Modern Web Guidance color-scheme pattern) ---
  const metaScheme = document.querySelector('meta[name="color-scheme"]');
  const mqDark = window.matchMedia("(prefers-color-scheme: dark)");

  function getRenderedScheme() {
    const c = metaScheme.content;
    if (c === "dark" || c === "light") return c;
    return mqDark.matches ? "dark" : "light";
  }

  function applyThemeToggle() {
    const current = getRenderedScheme();
    const target = current === "dark" ? "light" : "dark";
    const system = mqDark.matches ? "dark" : "light";
    try {
      if (target === system) {
        localStorage.removeItem("color-scheme");
        metaScheme.content = "light dark";
      } else {
        localStorage.setItem("color-scheme", target);
        metaScheme.content = target;
      }
    } catch (_) {
      metaScheme.content = target === system ? "light dark" : target;
    }
    render();
  }

  document.getElementById("theme-toggle").addEventListener("click", applyThemeToggle);
  mqDark.addEventListener("change", () => render());
  window.addEventListener("storage", (e) => {
    if (e.key === "color-scheme") {
      metaScheme.content = e.newValue === "light" || e.newValue === "dark" ? e.newValue : "light dark";
      render();
    }
  });

  // --- State ---
  const state = {
    tab: "teams",          // "teams" | "players"
    // Teams tab state
    conference: "ALL",     // "ALL" | "Eastern" | "Western"
    division: null,        // null | "Atlantic" | "Metropolitan" | "Central" | "Pacific"
    dimOthers: false,
    showPaceLines: false,
    pinnedTeams: new Set(),
    hoveredTeam: null,
    // Players tab state
    playerCat: "pts",      // "pts" | "g" | "a" | "pm"
    showAllPlayers: false,
    pinnedPlayers: new Set(),
    hoveredPlayer: null,
    // Shared playback
    mode: "gp",            // "gp" | "date"
    progress: TEAM_DATA.maxGP,
    playing: false,
    speed: 1,
  };

  // --- DOM refs ---
  const svg = document.getElementById("chart-svg");
  const tooltip = document.getElementById("tooltip");
  const chartWrap = document.getElementById("chart-wrap");
  const scrubber = document.getElementById("scrubber");
  const scrubberCurrent = document.getElementById("scrubber-current");
  const scrubberMax = document.getElementById("scrubber-max");
  const playBtn = document.getElementById("play-btn");
  const playIcon = document.getElementById("play-icon");
  const playLabel = document.getElementById("play-label");
  const visibleCountEl = document.getElementById("visible-count");
  const standingsGrid = document.getElementById("standings-grid");
  const standingsTitle = document.getElementById("standings-title");
  const standingsSub = document.getElementById("standings-sub");
  const leaderLabel = document.getElementById("leader-label");
  const leaderValue = document.getElementById("leader-value");
  const pageTitle = document.getElementById("page-title");
  const subtitle = document.getElementById("subtitle");
  const teamFiltersRow = document.getElementById("team-filters-row");
  const playerFiltersRow = document.getElementById("player-filters-row");
  const pinnedBar = document.getElementById("pinned-bar");
  const pinnedChips = document.getElementById("pinned-chips");
  const milestoneStrip = document.getElementById("milestone-strip");
  const teamSearch = document.getElementById("team-search");
  const playerSearch = document.getElementById("player-search");

  // Populate search datalists
  const teamDatalist = document.getElementById("team-datalist");
  for (const t of [...TEAM_DATA.teams].sort((a, b) => a.name.localeCompare(b.name))) {
    const opt = document.createElement("option");
    opt.value = `${t.abbrev} — ${t.name}`;
    teamDatalist.appendChild(opt);
  }
  const playerDatalist = document.getElementById("player-datalist");
  if (PLAYER_DATA && Array.isArray(PLAYER_DATA.players)) {
    for (const p of [...PLAYER_DATA.players].sort((a, b) => a.name.localeCompare(b.name))) {
      const opt = document.createElement("option");
      opt.value = `${p.name} (${p.team})`;
      playerDatalist.appendChild(opt);
    }
  }

  // --- Helpers ---
  const fmtSigned = (v) => (v > 0 ? `+${v}` : v === 0 ? "E" : `${v}`);
  const fmtDate = (iso) => {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };
  const fmtDateFull = (iso) => {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  };

  function el(tag, attrs = {}, parent = null) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function activeData() {
    return state.tab === "teams" ? TEAM_DATA : PLAYER_DATA;
  }

  function maxProgressForMode() {
    const d = activeData();
    if (!d) return 0;
    return state.mode === "gp" ? d.maxGP : Math.max(0, d.dates.length - 1);
  }

  function entityColor(item) {
    return getRenderedScheme() === "dark" ? item.colorDark : item.colorLight;
  }

  function teamLogo(team) {
    return getRenderedScheme() === "dark" ? team.logoDark : team.logoLight;
  }

  function matchesTeamFilter(team) {
    if (state.division) return team.division === state.division;
    if (state.conference !== "ALL") return team.conference === state.conference;
    return true;
  }

  // Compute L10 record and current streak up to a team's completed game index
  function computeTeamForm(team, completedCount) {
    const slice = team.games.slice(0, completedCount);
    if (slice.length === 0) return { l10: "0-0-0", streak: "—", streakLen: 0, streakType: "" };

    const last10 = slice.slice(-10);
    let w = 0, l = 0, otl = 0;
    for (const g of last10) {
      if (g.gPts === 2) w++;
      else if (g.gPts === 1) otl++;
      else l++;
    }
    const l10 = `${w}-${l}-${otl}`;

    const lastType = (g) => (g.gPts === 2 ? "W" : g.gPts === 1 ? "OT" : "L");
    const st = lastType(slice[slice.length - 1]);
    let len = 0;
    for (let i = slice.length - 1; i >= 0; i--) {
      if (lastType(slice[i]) === st) len++;
      else break;
    }
    return { l10, streak: `${st}${len}`, streakLen: len, streakType: st };
  }

  function getTeamSeries(team) {
    const pts = [{ gp: 0, pace: 0, raw: null }];
    let completedCount = 0;
    if (state.mode === "gp") {
      const fullGP = Math.floor(state.progress);
      const frac = state.progress - fullGP;
      for (const g of team.games) {
        if (g.gp <= fullGP) {
          pts.push({ gp: g.gp, pace: g.pace, raw: g });
          completedCount = g.gp;
        } else if (g.gp === fullGP + 1 && frac > 0.001) {
          const prev = pts[pts.length - 1];
          pts.push({
            gp: prev.gp + (g.gp - prev.gp) * frac,
            pace: prev.pace + (g.pace - prev.pace) * frac,
            raw: g,
            interpolated: true,
          });
          break;
        } else {
          break;
        }
      }
    } else {
      const idx = Math.min(TEAM_DATA.dates.length - 1, Math.floor(state.progress));
      const frac = state.progress - idx;
      const curDate = TEAM_DATA.dates[idx];
      const nextDate = TEAM_DATA.dates[Math.min(TEAM_DATA.dates.length - 1, idx + 1)];
      for (const g of team.games) {
        if (g.date <= curDate) {
          pts.push({ gp: g.gp, pace: g.pace, raw: g });
          completedCount = g.gp;
        } else if (g.date === nextDate && frac > 0.001 && nextDate !== curDate) {
          const prev = pts[pts.length - 1];
          pts.push({
            gp: prev.gp + (g.gp - prev.gp) * frac,
            pace: prev.pace + (g.pace - prev.pace) * frac,
            raw: g,
            interpolated: true,
          });
          break;
        } else {
          break;
        }
      }
    }
    const last = pts[pts.length - 1];
    const latestGame = completedCount > 0 ? team.games[completedCount - 1] : null;
    const form = computeTeamForm(team, completedCount);
    return { pts, endX: last.gp, endY: last.pace, latestGame, form };
  }

  function getPlayerSeries(player, cat) {
    const pts = [{ gp: 0, val: 0, raw: null }];
    let completedCount = 0;
    if (state.mode === "gp") {
      const fullGP = Math.floor(state.progress);
      const frac = state.progress - fullGP;
      for (const g of player.games) {
        if (g.gp <= fullGP) {
          pts.push({ gp: g.gp, val: g[cat], raw: g });
          completedCount = g.gp;
        } else if (g.gp === fullGP + 1 && frac > 0.001) {
          const prev = pts[pts.length - 1];
          pts.push({
            gp: prev.gp + (g.gp - prev.gp) * frac,
            val: prev.val + (g[cat] - prev.val) * frac,
            raw: g,
            interpolated: true,
          });
          break;
        } else {
          break;
        }
      }
    } else {
      const idx = Math.min(PLAYER_DATA.dates.length - 1, Math.floor(state.progress));
      const frac = state.progress - idx;
      const curDate = PLAYER_DATA.dates[idx];
      const nextDate = PLAYER_DATA.dates[Math.min(PLAYER_DATA.dates.length - 1, idx + 1)];
      for (const g of player.games) {
        if (g.date <= curDate) {
          pts.push({ gp: g.gp, val: g[cat], raw: g });
          completedCount = g.gp;
        } else if (g.date === nextDate && frac > 0.001 && nextDate !== curDate) {
          const prev = pts[pts.length - 1];
          pts.push({
            gp: prev.gp + (g.gp - prev.gp) * frac,
            val: prev.val + (g[cat] - prev.val) * frac,
            raw: g,
            interpolated: true,
          });
          break;
        } else {
          break;
        }
      }
    }
    const last = pts[pts.length - 1];
    const latestGame = completedCount > 0 ? player.games[completedCount - 1] : null;
    return { pts, endX: last.gp, endY: last.val, latestGame };
  }

  function scaleX(gp, xMax) {
    return PAD.left + (gp / Math.max(1, xMax)) * PLOT_W;
  }

  function scaleY(val, yDom) {
    const ph = currentPlotH();
    const ratio = (val - yDom.min) / Math.max(1, yDom.max - yDom.min);
    return PAD.top + ph - ratio * ph;
  }

  // Keep each logo/avatar pinned to its line's true Y coordinate; place tied items side-by-side horizontally
  function resolveEndPositions(items, size, minY, maxY) {
    const gapX = size + 4;
    const tieThresholdY = 6;
    const rowBucketGap = Math.min(14, size * 0.65);

    items.sort((a, b) => a.rawY - b.rawY || b.rawX - a.rawX || a.id.localeCompare(b.id));

    const groups = [];
    for (const it of items) {
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && Math.abs(it.rawY - lastGroup[0].rawY) <= tieThresholdY) {
        lastGroup.push(it);
      } else {
        groups.push([it]);
      }
    }

    for (const grp of groups) {
      const avgY = grp.reduce((s, it) => s + it.rawY, 0) / grp.length;
      const clampedY = Math.max(minY, Math.min(maxY, avgY));
      grp.forEach((it, idx) => {
        it.logoY = clampedY;
        it.logoX = it.rawX + 10 + idx * gapX;
        it.tieCount = grp.length;
      });
    }

    for (let iter = 0; iter < 12; iter++) {
      let moved = false;
      for (let i = 1; i < groups.length; i++) {
        const prevY = groups[i - 1][0].logoY;
        const currY = groups[i][0].logoY;
        const diff = currY - prevY;
        if (diff < rowBucketGap) {
          const push = (rowBucketGap - diff) / 2;
          groups[i - 1].forEach((it) => { it.logoY = Math.max(minY, it.logoY - push); });
          groups[i].forEach((it) => { it.logoY = Math.min(maxY, it.logoY + push); });
          moved = true;
        }
      }
      if (!moved) break;
    }
  }

  function updateScrubberUI() {
    const d = activeData();
    const maxP = maxProgressForMode();
    scrubber.max = String(maxP);
    scrubber.value = String(Math.round(state.progress));

    if (state.mode === "gp") {
      const gp = Math.round(state.progress);
      scrubberCurrent.textContent = `GP ${gp}`;
      scrubberMax.textContent = `/ ${d.maxGP}`;
      standingsSub.textContent = `After ${gp} game${gp === 1 ? "" : "s"} played`;
    } else {
      const idx = Math.min(d.dates.length - 1, Math.round(state.progress));
      const dStr = d.dates[idx];
      scrubberCurrent.textContent = fmtDate(dStr);
      scrubberMax.textContent = `(${idx + 1}/${d.dates.length})`;
      standingsSub.textContent = `As of ${fmtDateFull(dStr)}`;
    }
  }

  function renderPinnedBar() {
    const isTeams = state.tab === "teams";
    const set = isTeams ? state.pinnedTeams : state.pinnedPlayers;
    if (set.size === 0) {
      pinnedBar.hidden = true;
      pinnedChips.innerHTML = "";
      return;
    }
    pinnedBar.hidden = false;
    pinnedChips.innerHTML = "";
    for (const id of set) {
      const item = isTeams
        ? TEAM_DATA.teams.find((t) => t.abbrev === id)
        : PLAYER_DATA.players.find((p) => String(p.id) === id);
      if (!item) continue;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "pin-chip";
      chip.title = "Remove from comparison";
      chip.innerHTML = `<span class="pin-chip-dot" style="background:${entityColor(item)}"></span>${isTeams ? item.abbrev : item.lastName} ×`;
      chip.addEventListener("click", () => {
        set.delete(id);
        renderPinnedBar();
        updateHighlight();
      });
      pinnedChips.appendChild(chip);
    }
  }

  function drawAxes(xMax, yDom, yTitleText, isSignedZero) {
    const ph = currentPlotH();
    const gridGroup = el("g", { class: "grid-layer" }, svg);

    for (let y = yDom.min; y <= yDom.max; y += yDom.step) {
      const py = scaleY(y, yDom);
      const isZero = y === 0;
      el("line", {
        x1: PAD.left,
        x2: PAD.left + PLOT_W,
        y1: py,
        y2: py,
        class: isZero ? "zero-line" : "grid-line",
      }, gridGroup);

      const lbl = el("text", {
        x: PAD.left - 10,
        y: py + 4,
        "text-anchor": "end",
        class: isZero ? "zero-badge" : "axis-label",
      }, gridGroup);
      if (isSignedZero) {
        lbl.textContent = isZero ? "0 (PPG)" : (y > 0 ? `+${y}` : `${y}`);
      } else {
        lbl.textContent = state.playerCat === "pm" ? (y > 0 ? `+${y}` : `${y}`) : `${y}`;
      }
    }

    if (isSignedZero) {
      const zeroY = scaleY(0, yDom);
      if (zeroY - 14 > PAD.top + 10) {
        const up = el("text", { x: PAD.left + 8, y: zeroY - 8, class: "pace-guide-text" }, gridGroup);
        up.textContent = "▲ Above PPG pace";
      }
      if (zeroY + 18 < PAD.top + ph - 6) {
        const dn = el("text", { x: PAD.left + 8, y: zeroY + 16, class: "pace-guide-text" }, gridGroup);
        dn.textContent = "▼ Below PPG pace";
      }
    }

    const xStep = 5;
    for (let gp = 0; gp <= xMax; gp += xStep) {
      const px = scaleX(gp, xMax);
      el("line", {
        x1: px,
        x2: px,
        y1: PAD.top,
        y2: PAD.top + ph,
        class: "grid-line",
        opacity: gp === 0 ? "0.9" : "0.5",
      }, gridGroup);

      const lbl = el("text", {
        x: px,
        y: PAD.top + ph + 20,
        "text-anchor": "middle",
        class: "axis-label",
      }, gridGroup);
      lbl.textContent = gp;
    }

    if (xMax % xStep !== 0) {
      const px = scaleX(xMax, xMax);
      const lbl = el("text", {
        x: px,
        y: PAD.top + ph + 20,
        "text-anchor": "middle",
        class: "axis-label",
      }, gridGroup);
      lbl.textContent = xMax;
    }

    const xTitle = el("text", {
      x: PAD.left + PLOT_W / 2,
      y: currentVBH() - 10,
      "text-anchor": "middle",
      class: "axis-title",
    }, svg);
    xTitle.textContent = "Games Played";

    const yTitle = el("text", {
      x: 18,
      y: PAD.top + ph / 2,
      "text-anchor": "middle",
      transform: `rotate(-90 18 ${PAD.top + ph / 2})`,
      class: "axis-title",
    }, svg);
    yTitle.textContent = yTitleText;

    return gridGroup;
  }

  // --- Main Render Dispatcher ---
  function render() {
    const isTeams = state.tab === "teams";
    teamFiltersRow.hidden = !isTeams;
    playerFiltersRow.hidden = isTeams;
    updateScrubberUI();
    renderPinnedBar();

    const vbh = currentVBH();
    svg.setAttribute("viewBox", `0 0 ${VB_W} ${vbh}`);
    svg.innerHTML = "";

    if (isTeams) {
      pageTitle.textContent = "Points Above Point-Per-Game Pace";
      subtitle.innerHTML = `Cumulative <code>PTS − GP</code> across all ${TEAM_DATA.teams.length} NHL teams · Through ${fmtDateFull(TEAM_DATA.asOfDate)}`;
      leaderLabel.textContent = "Leader";
      standingsTitle.textContent = "Standings Snapshot";
      renderTeams();
    } else {
      const catNames = { pts: "Points Race", g: "Goals Race", a: "Assists Race", pm: "+/− Race" };
      pageTitle.textContent = `Player ${catNames[state.playerCat]}`;
      subtitle.innerHTML = `Top 2026–27 NHL skaters game-by-game · Through ${fmtDateFull(PLAYER_DATA.asOfDate)}`;
      leaderLabel.textContent = "Leader";
      standingsTitle.textContent = "Leaderboard Snapshot";
      renderPlayers();
    }
  }

  // --- Teams Chart ---
  function renderTeams() {
    const entries = TEAM_DATA.teams.map((team) => ({
      id: team.abbrev,
      team,
      inFilter: matchesTeamFilter(team),
      series: getTeamSeries(team),
      color: entityColor(team),
      logo: teamLogo(team),
    }));

    const visibleEntries = entries.filter((e) => e.inFilter);
    visibleCountEl.textContent =
      `Showing ${visibleEntries.length} team${visibleEntries.length === 1 ? "" : "s"}` +
      (state.dimOthers && visibleEntries.length < TEAM_DATA.teams.length ? " (others dimmed)" : "");

    const ranked = [...visibleEntries].sort((a, b) => {
      const pa = a.series.latestGame ? a.series.latestGame.pace : 0;
      const pb = b.series.latestGame ? b.series.latestGame.pace : 0;
      if (pb !== pa) return pb - pa;
      const ptsA = a.series.latestGame ? a.series.latestGame.pts : 0;
      const ptsB = b.series.latestGame ? b.series.latestGame.pts : 0;
      return ptsB - ptsA;
    });

    if (ranked.length && ranked[0].series.latestGame) {
      const l = ranked[0];
      leaderValue.textContent = `${l.team.abbrev} ${fmtSigned(l.series.latestGame.pace)} (${l.series.form.streak})`;
    } else {
      leaderValue.textContent = "—";
    }

    // Milestone callout strip
    const hotTeam = [...visibleEntries]
      .filter((e) => e.series.form.streakType === "W" && e.series.form.streakLen >= 3)
      .sort((a, b) => b.series.form.streakLen - a.series.form.streakLen)[0];
    const coldTeam = [...visibleEntries]
      .filter((e) => e.series.form.streakType === "L" && e.series.form.streakLen >= 3)
      .sort((a, b) => b.series.form.streakLen - a.series.form.streakLen)[0];
    if (ranked.length && ranked[0].series.latestGame && (hotTeam || coldTeam)) {
      milestoneStrip.hidden = false;
      const parts = [];
      if (hotTeam) {
        parts.push(`<span class="ms-badge"><span class="ms-dot" style="background:${hotTeam.color}"></span>Hottest: ${hotTeam.team.abbrev} ${hotTeam.series.form.streak}</span>`);
      }
      if (coldTeam) {
        parts.push(`<span class="ms-badge"><span class="ms-dot" style="background:${coldTeam.color}"></span>Coldest: ${coldTeam.team.abbrev} ${coldTeam.series.form.streak}</span>`);
      }
      milestoneStrip.innerHTML = parts.join(" · ");
    } else {
      milestoneStrip.hidden = true;
    }

    // Y domain
    let minY = -2, maxY = 2;
    for (const e of entries) {
      if (!e.inFilter && !state.dimOthers) continue;
      for (const p of e.series.pts) {
        if (p.pace < minY) minY = p.pace;
        if (p.pace > maxY) maxY = p.pace;
      }
    }
    const lo = Math.floor(minY - 1);
    const hi = Math.ceil(maxY + 1);
    const step = hi - lo <= 24 ? 2 : 5;
    const yDom = {
      min: Math.min(-2, Math.floor(lo / step) * step),
      max: Math.max(2, Math.ceil(hi / step) * step),
      step,
    };

    const xMax = TEAM_DATA.maxGP;
    const gridGroup = drawAxes(xMax, yDom, "Points Above PPG Pace (PTS − GP)", true);

    // Optional diagonal pace guides (65 / 100 / 110 pt pace over 82 games)
    if (state.showPaceLines) {
      const guides = [
        { pts: 110, label: "110-pt pace" },
        { pts: 100, label: "100-pt pace" },
        { pts: 65, label: "65-pt pace" },
      ];
      for (const guide of guides) {
        const slope = guide.pts / 82 - 1;
        const endVal = slope * xMax;
        if (endVal < yDom.min - 2 || endVal > yDom.max + 2) continue;
        const x1 = scaleX(0, xMax), y1 = scaleY(0, yDom);
        const x2 = scaleX(xMax, xMax), y2 = scaleY(endVal, yDom);
        el("line", { x1, y1, x2, y2, class: "pace-ref-line" }, gridGroup);
        const t = el("text", { x: x2 - 6, y: y2 - 5, "text-anchor": "end", class: "pace-ref-label" }, gridGroup);
        t.textContent = guide.label;
      }
    }

    const drawList = entries.filter((e) => e.inFilter || state.dimOthers);
    const logoSize = visibleEntries.length <= 10 ? 28 : 21;
    const endItems = drawList
      .filter((e) => e.inFilter)
      .map((e) => ({
        id: e.id,
        rawX: scaleX(e.series.endX, xMax),
        rawY: scaleY(e.series.endY, yDom),
        logoX: 0,
        logoY: 0,
      }));
    resolveEndPositions(endItems, logoSize, PAD.top + 4, PAD.top + currentPlotH() - 4);
    const posMap = new Map(endItems.map((it) => [it.id, it]));

    const linesLayer = el("g", { class: "lines-layer" }, svg);
    const logosLayer = el("g", { class: "logos-layer" }, svg);
    const showDotsByDefault = visibleEntries.length <= 8;
    const showLabelByDefault = visibleEntries.length <= 10;

    for (const e of drawList) {
      const { id, team, series, color, logo, inFilter } = e;
      const baseStrokeW = showDotsByDefault ? 2.6 : 1.9;

      const g = el("g", {
        class: "team-group",
        "data-id": id,
        "data-in-filter": inFilter ? "1" : "0",
        "data-base-stroke": baseStrokeW,
        "data-show-dots-default": showDotsByDefault && inFilter ? "1" : "0",
      }, linesLayer);

      const d = series.pts
        .map((p, i) => `${i === 0 ? "M" : "L"}${scaleX(p.gp, xMax).toFixed(1)},${scaleY(p.pace, yDom).toFixed(1)}`)
        .join(" ");

      el("path", { d, stroke: color, "stroke-width": baseStrokeW, class: "team-line" }, g);
      if (inFilter) el("path", { d, class: "team-hit" }, g);

      const dotsGroup = el("g", { class: "team-dots-layer" }, g);
      if (inFilter && series.pts.length > 1) {
        for (const p of series.pts) {
          if (p.interpolated || !p.raw) continue;
          el("circle", {
            cx: scaleX(p.gp, xMax).toFixed(1),
            cy: scaleY(p.pace, yDom).toFixed(1),
            r: 2.8,
            fill: color,
            class: "team-dot",
          }, dotsGroup);
        }
      }

      const endX = scaleX(series.endX, xMax);
      const endY = scaleY(series.endY, yDom);
      el("circle", { cx: endX.toFixed(1), cy: endY.toFixed(1), r: 2.6, fill: color, class: "team-endpoint-dot" }, g);

      g.addEventListener("pointerenter", (ev) => onItemEnter(id, ev));
      g.addEventListener("pointermove", (ev) => onItemMove(id, ev));
      g.addEventListener("pointerleave", () => onItemLeave());
      g.addEventListener("click", (ev) => { ev.stopPropagation(); togglePin(id); });

      if (inFilter) {
        const lp = posMap.get(id);
        const logoX = lp ? lp.logoX : endX + 10;
        const logoY = lp ? lp.logoY : endY;

        const lg = el("g", {
          class: "team-group",
          "data-id": id,
          "data-in-filter": "1",
          "data-show-label-default": showLabelByDefault ? "1" : "0",
        }, logosLayer);

        if (Math.abs(logoY - endY) > 2) {
          el("line", { x1: endX + 2, y1: endY, x2: logoX + 1, y2: logoY, stroke: color, class: "team-leader-line" }, lg);
        }

        const img = el("image", {
          href: logo,
          x: (logoX - 2).toFixed(1),
          y: (logoY - logoSize / 2).toFixed(1),
          width: logoSize,
          height: logoSize,
          preserveAspectRatio: "xMidYMid meet",
        }, lg);

        img.addEventListener("error", () => {
          img.remove();
          const r = logoSize * 0.44;
          el("circle", { cx: (logoX + r).toFixed(1), cy: logoY.toFixed(1), r: r.toFixed(1), fill: color, class: "logo-fallback-circle" }, lg);
          const t = el("text", { x: (logoX + r).toFixed(1), y: logoY.toFixed(1), class: "logo-fallback-text" }, lg);
          t.textContent = team.abbrev;
        });

        const paceVal = series.latestGame ? series.latestGame.pace : 0;
        const lbl = el("text", {
          x: (logoX + logoSize + 4).toFixed(1),
          y: logoY.toFixed(1),
          class: "team-badge-text",
        }, lg);
        lbl.textContent = `${team.abbrev} ${fmtSigned(paceVal)}`;

        lg.addEventListener("pointerenter", (ev) => onItemEnter(id, ev));
        lg.addEventListener("pointermove", (ev) => onItemMove(id, ev));
        lg.addEventListener("pointerleave", () => onItemLeave());
        lg.addEventListener("click", (ev) => { ev.stopPropagation(); togglePin(id); });
      }
    }

    renderTeamStandings(ranked);
    updateHighlight();
  }

  function renderTeamStandings(ranked) {
    standingsGrid.innerHTML = "";
    const frag = document.createDocumentFragment();
    ranked.forEach((e, idx) => {
      const g = e.series.latestGame;
      const pace = g ? g.pace : 0;
      const rec = g ? `${g.w}-${g.l}-${g.otl} · L10 ${e.series.form.l10} · ${e.series.form.streak}` : "0-0-0 · 0 pts";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.id = e.id;
      btn.className = "st-card" + (state.pinnedTeams.has(e.id) ? " pinned" : "");
      btn.innerHTML = `
        <span class="st-rank">${idx + 1}</span>
        <span class="st-swatch" style="background:${e.color}"></span>
        <img class="st-logo" src="${e.logo}" alt="${e.team.commonName} logo" loading="lazy">
        <span class="st-info">
          <div class="st-abbrev">${e.team.abbrev} <span style="font-weight:500;color:var(--muted);font-size:0.74rem">${g ? `${g.pts} pts (${g.gp} GP)` : ""}</span></div>
          <div class="st-rec">${rec}</div>
        </span>
        <span class="st-pace ${pace > 0 ? "pos" : pace < 0 ? "neg" : ""}">${fmtSigned(pace)}</span>
      `;
      const img = btn.querySelector("img");
      img.addEventListener("error", () => { img.style.display = "none"; });
      btn.addEventListener("mouseenter", () => { state.hoveredTeam = e.id; updateHighlight(); });
      btn.addEventListener("mouseleave", () => { state.hoveredTeam = null; updateHighlight(); });
      btn.addEventListener("click", () => togglePin(e.id));
      frag.appendChild(btn);
    });
    standingsGrid.appendChild(frag);
  }

  // --- Players Chart ---
  function renderPlayers() {
    if (!PLAYER_DATA || !Array.isArray(PLAYER_DATA.players)) {
      visibleCountEl.textContent = "No player data found — run refresh-data.ps1";
      return;
    }

    const cat = state.playerCat;
    const catShort = { pts: "PTS", g: "G", a: "A", pm: "+/−" }[cat];
    const catYTitle = { pts: "Cumulative Points", g: "Cumulative Goals", a: "Cumulative Assists", pm: "Cumulative +/−" }[cat];

    const allEntries = PLAYER_DATA.players.map((p) => ({
      id: String(p.id),
      player: p,
      series: getPlayerSeries(p, cat),
      color: entityColor(p),
    }));

    // Sort by current value descending
    allEntries.sort((a, b) => {
      const va = a.series.latestGame ? a.series.latestGame[cat] : 0;
      const vb = b.series.latestGame ? b.series.latestGame[cat] : 0;
      if (vb !== va) return vb - va;
      return (b.series.latestGame?.pts || 0) - (a.series.latestGame?.pts || 0);
    });

    const visibleEntries = state.showAllPlayers
      ? allEntries
      : allEntries.slice(0, 15).concat(
          allEntries.slice(15).filter((e) => state.pinnedPlayers.has(e.id))
        );

    visibleCountEl.textContent = `Showing ${visibleEntries.length} of ${allEntries.length} leaders`;

    if (visibleEntries.length && visibleEntries[0].series.latestGame) {
      const l = visibleEntries[0];
      const v = l.series.latestGame[cat];
      leaderValue.textContent = `${l.player.lastName} ${cat === "pm" ? fmtSigned(v) : v} ${catShort}`;
      milestoneStrip.hidden = false;
      milestoneStrip.innerHTML = `<span class="ms-badge"><span class="ms-dot" style="background:${l.color}"></span>Current ${catShort} Leader: ${l.player.name} (${l.player.team}) — ${cat === "pm" ? fmtSigned(v) : v} in ${l.series.latestGame.gp} GP</span>`;
    } else {
      leaderValue.textContent = "—";
      milestoneStrip.hidden = true;
    }

    let minY = 0, maxY = cat === "pm" ? 5 : 10;
    for (const e of visibleEntries) {
      for (const p of e.series.pts) {
        if (p.val < minY) minY = p.val;
        if (p.val > maxY) maxY = p.val;
      }
    }
    const span = maxY - minY;
    const step = span <= 15 ? 2 : span <= 35 ? 5 : 10;
    const yDom = {
      min: cat === "pm" ? Math.floor((minY - 1) / step) * step : 0,
      max: Math.ceil((maxY + 2) / step) * step,
      step,
    };

    const xMax = PLAYER_DATA.maxGP;
    drawAxes(xMax, yDom, yTitleWithCat(catYTitle), false);

    function yTitleWithCat(t) { return t; }

    const defs = el("defs", {}, svg);
    const avatarSize = 26;
    const rAvatar = avatarSize / 2;
    const endItems = visibleEntries.map((e) => ({
      id: e.id,
      rawX: scaleX(e.series.endX, xMax),
      rawY: scaleY(e.series.endY, yDom),
      logoX: 0,
      logoY: 0,
    }));
    resolveEndPositions(endItems, avatarSize, PAD.top + 8, PAD.top + currentPlotH() - 8);
    const posMap = new Map(endItems.map((it) => [it.id, it]));

    const linesLayer = el("g", { class: "lines-layer" }, svg);
    const logosLayer = el("g", { class: "logos-layer" }, svg);

    for (const e of visibleEntries) {
      const { id, player, series, color } = e;
      const baseStrokeW = 2.3;

      const g = el("g", {
        class: "team-group",
        "data-id": id,
        "data-in-filter": "1",
        "data-base-stroke": baseStrokeW,
        "data-show-dots-default": "0",
      }, linesLayer);

      const d = series.pts
        .map((p, i) => `${i === 0 ? "M" : "L"}${scaleX(p.gp, xMax).toFixed(1)},${scaleY(p.val, yDom).toFixed(1)}`)
        .join(" ");

      el("path", { d, stroke: color, "stroke-width": baseStrokeW, class: "team-line" }, g);
      el("path", { d, class: "team-hit" }, g);

      const dotsGroup = el("g", { class: "team-dots-layer" }, g);
      for (const p of series.pts) {
        if (p.interpolated || !p.raw) continue;
        el("circle", {
          cx: scaleX(p.gp, xMax).toFixed(1),
          cy: scaleY(p.val, yDom).toFixed(1),
          r: 2.8,
          fill: color,
          class: "team-dot",
        }, dotsGroup);
      }

      const endX = scaleX(series.endX, xMax);
      const endY = scaleY(series.endY, yDom);
      el("circle", { cx: endX.toFixed(1), cy: endY.toFixed(1), r: 2.8, fill: color, class: "team-endpoint-dot" }, g);

      g.addEventListener("pointerenter", (ev) => onItemEnter(id, ev));
      g.addEventListener("pointermove", (ev) => onItemMove(id, ev));
      g.addEventListener("pointerleave", () => onItemLeave());
      g.addEventListener("click", (ev) => { ev.stopPropagation(); togglePin(id); });

      const lp = posMap.get(id);
      const logoX = lp ? lp.logoX : endX + 10;
      const logoY = lp ? lp.logoY : endY;
      const cx = logoX + rAvatar;

      const clipId = `clip-p-${id}`;
      const cp = el("clipPath", { id: clipId }, defs);
      el("circle", { cx: cx.toFixed(1), cy: logoY.toFixed(1), r: (rAvatar - 1).toFixed(1) }, cp);

      const lg = el("g", {
        class: "team-group",
        "data-id": id,
        "data-in-filter": "1",
        "data-show-label-default": lp && lp.tieCount === 1 ? "1" : "0",
      }, logosLayer);

      if (Math.abs(logoY - endY) > 2) {
        el("line", { x1: endX + 2, y1: endY, x2: logoX + 1, y2: logoY, stroke: color, class: "team-leader-line" }, lg);
      }

      el("circle", { cx: cx.toFixed(1), cy: logoY.toFixed(1), r: rAvatar.toFixed(1), fill: "var(--surface-elev)", stroke: color, "stroke-width": 1.8 }, lg);

      const img = el("image", {
        href: player.headshot,
        x: logoX.toFixed(1),
        y: (logoY - rAvatar).toFixed(1),
        width: avatarSize,
        height: avatarSize,
        "clip-path": `url(#${clipId})`,
        preserveAspectRatio: "xMidYMin slice",
      }, lg);

      img.addEventListener("error", () => {
        img.remove();
        const t = el("text", { x: cx.toFixed(1), y: logoY.toFixed(1), class: "logo-fallback-text", fill: color }, lg);
        t.textContent = `${player.firstName[0]}${player.lastName[0]}`;
      });

      const val = series.latestGame ? series.latestGame[cat] : 0;
      const lbl = el("text", {
        x: (logoX + avatarSize + 5).toFixed(1),
        y: logoY.toFixed(1),
        class: "team-badge-text",
      }, lg);
      lbl.textContent = `${player.lastName} ${cat === "pm" ? fmtSigned(val) : val}`;

      lg.addEventListener("pointerenter", (ev) => onItemEnter(id, ev));
      lg.addEventListener("pointermove", (ev) => onItemMove(id, ev));
      lg.addEventListener("pointerleave", () => onItemLeave());
      lg.addEventListener("click", (ev) => { ev.stopPropagation(); togglePin(id); });
    }

    renderPlayerStandings(visibleEntries, cat, catShort);
    updateHighlight();
  }

  function renderPlayerStandings(entries, cat, catShort) {
    standingsGrid.innerHTML = "";
    const frag = document.createDocumentFragment();
    entries.forEach((e, idx) => {
      const g = e.series.latestGame;
      const v = g ? g[cat] : 0;
      const sub = g ? `${e.player.team} · ${g.g}G ${g.a}A · ${g.pts}P (${g.gp} GP)` : `${e.player.team} · 0 GP`;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.id = e.id;
      btn.className = "st-card" + (state.pinnedPlayers.has(e.id) ? " pinned" : "");
      btn.innerHTML = `
        <span class="st-rank">${idx + 1}</span>
        <span class="st-swatch" style="background:${e.color}"></span>
        <img class="st-headshot" src="${e.player.headshot}" alt="${e.player.name}" loading="lazy">
        <span class="st-info">
          <div class="st-abbrev">${e.player.name}</div>
          <div class="st-rec">${sub}</div>
        </span>
        <span class="st-pace ${cat === "pm" ? (v > 0 ? "pos" : v < 0 ? "neg" : "") : ""}">${cat === "pm" ? fmtSigned(v) : v}</span>
      `;
      const img = btn.querySelector("img");
      img.addEventListener("error", () => { img.style.display = "none"; });
      btn.addEventListener("mouseenter", () => { state.hoveredPlayer = e.id; updateHighlight(); });
      btn.addEventListener("mouseleave", () => { state.hoveredPlayer = null; updateHighlight(); });
      btn.addEventListener("click", () => togglePin(e.id));
      frag.appendChild(btn);
    });
    standingsGrid.appendChild(frag);
  }

  // --- In-place Highlighting (zero DOM teardown on hover!) ---
  function updateHighlight() {
    const isTeams = state.tab === "teams";
    const hovered = isTeams ? state.hoveredTeam : state.hoveredPlayer;
    const pinnedSet = isTeams ? state.pinnedTeams : state.pinnedPlayers;
    const hasFocus = hovered !== null || pinnedSet.size > 0;

    const linesLayer = svg.querySelector(".lines-layer");
    const logosLayer = svg.querySelector(".logos-layer");

    const isFocusedId = (id) => (hovered === id) || pinnedSet.has(id);

    if (linesLayer) {
      const toRaise = [];
      linesLayer.querySelectorAll(".team-group").forEach((g) => {
        const id = g.dataset.id;
        const inFilter = g.dataset.inFilter === "1";
        const baseStroke = Number(g.dataset.baseStroke) || 1.9;
        const showDotsDefault = g.dataset.showDotsDefault === "1";

        const focused = isFocusedId(id);
        const dimmedByFilter = !inFilter && state.dimOthers;
        const dimmedByFocus = hasFocus && !focused;

        let opacity = 0.9;
        if (dimmedByFilter) opacity = 0.12;
        else if (dimmedByFocus) opacity = 0.15;
        else if (focused) opacity = 1;

        g.setAttribute("opacity", opacity.toFixed(2));
        const line = g.querySelector(".team-line");
        if (line) line.setAttribute("stroke-width", focused ? (hovered === id ? "4.0" : "3.4") : String(baseStroke));

        const dots = g.querySelector(".team-dots-layer");
        if (dots) {
          const show = focused || (showDotsDefault && !dimmedByFocus);
          dots.style.display = show ? "" : "none";
          if (show) {
            const r = focused ? "3.2" : "2.3";
            dots.querySelectorAll(".team-dot").forEach((c) => c.setAttribute("r", r));
          }
        }
        const ep = g.querySelector(".team-endpoint-dot");
        if (ep) ep.setAttribute("r", focused ? "4.2" : "2.6");

        if (pinnedSet.has(id) || hovered === id) toRaise.push(g);
      });
      toRaise.sort((a, b) => (a.dataset.id === hovered ? 1 : -1));
      toRaise.forEach((n) => linesLayer.appendChild(n));
    }

    if (logosLayer) {
      const toRaise = [];
      logosLayer.querySelectorAll(".team-group").forEach((lg) => {
        const id = lg.dataset.id;
        const showLabelDefault = lg.dataset.showLabelDefault === "1";
        const focused = isFocusedId(id);
        const dimmedByFocus = hasFocus && !focused;

        lg.setAttribute("opacity", (dimmedByFocus ? 0.15 : focused ? 1 : 0.92).toFixed(2));
        const lbl = lg.querySelector(".team-badge-text");
        if (lbl) lbl.style.display = focused || showLabelDefault ? "" : "none";

        if (pinnedSet.has(id) || hovered === id) toRaise.push(lg);
      });
      toRaise.sort((a, b) => (a.dataset.id === hovered ? 1 : -1));
      toRaise.forEach((n) => logosLayer.appendChild(n));
    }

    standingsGrid.querySelectorAll(".st-card").forEach((card) => {
      card.classList.toggle("pinned", pinnedSet.has(card.dataset.id));
    });
  }

  // --- Tooltip ---
  function onItemEnter(id, ev) {
    if (state.tab === "teams") state.hoveredTeam = id;
    else state.hoveredPlayer = id;
    updateHighlight();
    showTooltip(id, ev);
  }

  function onItemMove(id, ev) {
    const cur = state.tab === "teams" ? state.hoveredTeam : state.hoveredPlayer;
    if (cur !== id) {
      if (state.tab === "teams") state.hoveredTeam = id;
      else state.hoveredPlayer = id;
      updateHighlight();
    }
    showTooltip(id, ev);
  }

  function onItemLeave() {
    if (state.tab === "teams") state.hoveredTeam = null;
    else state.hoveredPlayer = null;
    tooltip.hidden = true;
    updateHighlight();
  }

  svg.addEventListener("pointerleave", () => {
    state.hoveredTeam = null;
    state.hoveredPlayer = null;
    tooltip.hidden = true;
    updateHighlight();
  });

  svg.addEventListener("click", () => {
    const set = state.tab === "teams" ? state.pinnedTeams : state.pinnedPlayers;
    if (set.size > 0) {
      set.clear();
      renderPinnedBar();
      updateHighlight();
    }
  });

  function showTooltip(id, ev) {
    if (state.tab === "teams") {
      const team = TEAM_DATA.teams.find((t) => t.abbrev === id);
      if (!team) return;
      const { latestGame, form } = getTeamSeries(team);
      const pace = latestGame ? latestGame.pace : 0;
      const paceCls = pace > 0 ? "pos" : pace < 0 ? "neg" : "";
      const lastHtml = latestGame
        ? `Last: <strong>${latestGame.res}</strong> ${latestGame.gf}–${latestGame.ga} ${latestGame.home ? "vs" : "@"} ${latestGame.opp} · ${fmtDate(latestGame.date)}`
        : "No games played yet";

      tooltip.innerHTML = `
        <div class="tt-head">
          <img class="tt-logo" src="${teamLogo(team)}" alt="">
          <div>
            <div class="tt-name">${team.name}</div>
            <div class="tt-sub">${team.conference} · ${team.division}</div>
          </div>
        </div>
        <div class="tt-grid">
          <div class="tt-stat"><span class="tt-k">Pace</span><span class="tt-v ${paceCls}">${fmtSigned(pace)}</span></div>
          <div class="tt-stat"><span class="tt-k">Points</span><span class="tt-v">${latestGame ? latestGame.pts : 0}</span></div>
          <div class="tt-stat"><span class="tt-k">Record</span><span class="tt-v">${latestGame ? `${latestGame.w}-${latestGame.l}-${latestGame.otl}` : "0-0-0"}</span></div>
          <div class="tt-stat"><span class="tt-k">L10</span><span class="tt-v">${form.l10}</span></div>
          <div class="tt-stat"><span class="tt-k">Streak</span><span class="tt-v ${form.streakType === "W" ? "pos" : form.streakType === "L" ? "neg" : ""}">${form.streak}</span></div>
          <div class="tt-stat"><span class="tt-k">GP</span><span class="tt-v">${latestGame ? latestGame.gp : 0}</span></div>
        </div>
        <div class="tt-last">${lastHtml}</div>
      `;
    } else {
      const player = PLAYER_DATA.players.find((p) => String(p.id) === id);
      if (!player) return;
      const { latestGame } = getPlayerSeries(player, state.playerCat);
      const pm = latestGame ? latestGame.pm : 0;
      const ppg = latestGame && latestGame.gp > 0 ? (latestGame.pts / latestGame.gp).toFixed(2) : "0.00";
      const lastHtml = latestGame
        ? `Last: <strong>${latestGame.gG}G, ${latestGame.gA}A</strong> (${fmtSigned(latestGame.gPM)}) ${latestGame.home ? "vs" : "@"} ${latestGame.opp} · ${fmtDate(latestGame.date)}`
        : "No games played yet";

      tooltip.innerHTML = `
        <div class="tt-head">
          <img class="tt-headshot" src="${player.headshot}" alt="">
          <div>
            <div class="tt-name">${player.name}</div>
            <div class="tt-sub">${player.team} · #${player.sweater} · ${player.position}</div>
          </div>
        </div>
        <div class="tt-grid">
          <div class="tt-stat"><span class="tt-k">Points</span><span class="tt-v">${latestGame ? latestGame.pts : 0}</span></div>
          <div class="tt-stat"><span class="tt-k">Goals</span><span class="tt-v">${latestGame ? latestGame.g : 0}</span></div>
          <div class="tt-stat"><span class="tt-k">Assists</span><span class="tt-v">${latestGame ? latestGame.a : 0}</span></div>
          <div class="tt-stat"><span class="tt-k">+/−</span><span class="tt-v ${pm > 0 ? "pos" : pm < 0 ? "neg" : ""}">${fmtSigned(pm)}</span></div>
          <div class="tt-stat"><span class="tt-k">P/GP</span><span class="tt-v">${ppg}</span></div>
          <div class="tt-stat"><span class="tt-k">GP</span><span class="tt-v">${latestGame ? latestGame.gp : 0}</span></div>
        </div>
        <div class="tt-last">${lastHtml}</div>
      `;
    }

    const img = tooltip.querySelector("img");
    if (img) img.addEventListener("error", () => { img.style.display = "none"; });

    tooltip.hidden = false;
    const wrapRect = chartWrap.getBoundingClientRect();
    let left = ev.clientX - wrapRect.left + 16;
    let top = ev.clientY - wrapRect.top - 12;
    const ttW = tooltip.offsetWidth || 235;
    const ttH = tooltip.offsetHeight || 135;
    if (left + ttW > wrapRect.width - 8) left = ev.clientX - wrapRect.left - ttW - 16;
    if (top + ttH > wrapRect.height - 8) top = wrapRect.height - ttH - 8;
    if (top < 6) top = 6;
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  function togglePin(id) {
    const set = state.tab === "teams" ? state.pinnedTeams : state.pinnedPlayers;
    if (set.has(id)) set.delete(id);
    else set.add(id);
    renderPinnedBar();
    updateHighlight();
  }

  // --- Export PNG ---
  document.getElementById("export-png-btn").addEventListener("click", () => {
    const vbh = currentVBH();
    const scale = 2;
    const clone = svg.cloneNode(true);
    // Inline computed CSS colors so standalone SVG renders accurately
    const cs = getComputedStyle(document.documentElement);
    const bgColor = cs.getPropertyValue("--surface").trim() || "#121926";
    const textColor = cs.getPropertyValue("--text").trim() || "#edf2f7";
    const mutedColor = cs.getPropertyValue("--muted").trim() || "#94a3b8";
    const gridColor = cs.getPropertyValue("--grid").trim() || "#1f2b3f";
    const zeroColor = cs.getPropertyValue("--zero").trim() || "#94a3b8";

    const styleEl = document.createElementNS(SVG_NS, "style");
    styleEl.textContent = `
      text { font-family: system-ui, -apple-system, Segoe UI, sans-serif; }
      .grid-line { stroke: ${gridColor}; stroke-width: 1; }
      .zero-line { stroke: ${zeroColor}; stroke-width: 2; stroke-dasharray: 6 4; }
      .pace-ref-line { stroke: ${mutedColor}; stroke-width: 1.25; stroke-dasharray: 4 5; opacity: 0.55; }
      .pace-ref-label, .axis-label, .axis-title, .pace-guide-text { fill: ${mutedColor}; }
      .zero-badge { fill: ${zeroColor}; font-weight: 700; }
      .team-line { fill: none; stroke-linecap: round; stroke-linejoin: round; }
      .team-dot, .team-endpoint-dot { stroke: ${bgColor}; stroke-width: 1.5; }
      .team-badge-text { fill: ${textColor}; font-size: 11px; font-weight: 700; }
      .team-leader-line { stroke-width: 1; stroke-dasharray: 2 2; opacity: 0.65; }
      .team-hit { display: none; }
    `;
    clone.insertBefore(styleEl, clone.firstChild);

    // Strip external cross-origin images so canvas export never gets tainted
    clone.querySelectorAll("image").forEach((im) => {
      const parent = im.parentNode;
      const abbrev = parent?.dataset?.id || "";
      const x = parseFloat(im.getAttribute("x") || "0");
      const y = parseFloat(im.getAttribute("y") || "0");
      const w = parseFloat(im.getAttribute("width") || "22");
      const r = w * 0.44;
      const lineColor = parent?.querySelector("circle,line")?.getAttribute("stroke") || "#58a6ff";
      const c = el("circle", { cx: x + r, cy: y + w / 2, r, fill: lineColor, stroke: bgColor, "stroke-width": 1.5 });
      const t = el("text", { x: x + r, y: y + w / 2 + 3, fill: "#fff", "font-size": 8.5, "font-weight": 800, "text-anchor": "middle" });
      if (state.tab === "teams") {
        t.textContent = abbrev;
      } else {
        const pl = PLAYER_DATA.players.find((p) => String(p.id) === abbrev);
        t.textContent = pl ? `${pl.firstName[0]}${pl.lastName[0]}` : "";
      }
      im.replaceWith(c, t);
    });

    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(clone);
    const blob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = VB_W * scale;
      canvas.height = (vbh + 44) * scale;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = textColor;
      ctx.font = `700 ${18 * scale}px system-ui, -apple-system, Segoe UI, sans-serif`;
      ctx.fillText(`NHL 2026–27 · ${pageTitle.textContent}`, 24 * scale, 28 * scale);
      ctx.drawImage(img, 0, 40 * scale, VB_W * scale, vbh * scale);
      URL.revokeObjectURL(url);
      canvas.toBlob((pngBlob) => {
        if (!pngBlob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(pngBlob);
        a.download = `nhl-2026-27-${state.tab === "teams" ? "pace" : state.playerCat}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      });
    };
    img.src = url;
  });

  // --- Animation loop ---
  let rafId = null;
  let lastTs = 0;

  function setPlaying(next) {
    state.playing = next;
    playIcon.textContent = next ? "❚❚" : "▶";
    playLabel.textContent = next ? "Pause" : "Play";
    playBtn.setAttribute("aria-label", next ? "Pause animation" : "Play animation");

    if (next) {
      const maxP = maxProgressForMode();
      if (state.progress >= maxP - 0.01) state.progress = 0;
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function tick(ts) {
    if (!state.playing) return;
    const dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    const baseRate = state.mode === "gp" ? 4.5 : 9.0;
    state.progress += dt * baseRate * state.speed;
    const maxP = maxProgressForMode();
    if (state.progress >= maxP) {
      state.progress = maxP;
      render();
      setPlaying(false);
      return;
    }
    render();
    rafId = requestAnimationFrame(tick);
  }

  // --- Wire up Tabs & Controls ---
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.tab;
      if (next === state.tab) return;
      setPlaying(false);
      state.tab = next;
      state.hoveredTeam = null;
      state.hoveredPlayer = null;
      tooltip.hidden = true;
      state.progress = maxProgressForMode();
      document.querySelectorAll(".tab-btn").forEach((b) => {
        const act = b === btn;
        b.classList.toggle("active", act);
        b.setAttribute("aria-selected", act ? "true" : "false");
      });
      render();
    });
  });

  document.querySelectorAll("#conf-filters .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.conference = btn.dataset.conf;
      state.division = null;
      syncFilterChips();
      render();
    });
  });

  document.querySelectorAll("#div-filters .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      const div = btn.dataset.div;
      if (state.division === div) state.division = null;
      else {
        state.division = div;
        state.conference = div === "Atlantic" || div === "Metropolitan" ? "Eastern" : "Western";
      }
      syncFilterChips();
      render();
    });
  });

  function syncFilterChips() {
    document.querySelectorAll("#conf-filters .chip").forEach((btn) => {
      btn.classList.toggle("active", !state.division && btn.dataset.conf === state.conference);
    });
    document.querySelectorAll("#div-filters .chip").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.div === state.division);
    });
  }

  document.querySelectorAll("#player-cat-filters .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.playerCat = btn.dataset.cat;
      document.querySelectorAll("#player-cat-filters .chip").forEach((b) => b.classList.toggle("active", b === btn));
      render();
    });
  });

  document.getElementById("player-all-toggle").addEventListener("change", (e) => {
    state.showAllPlayers = e.target.checked;
    render();
  });

  document.getElementById("pace-lines-toggle").addEventListener("change", (e) => {
    state.showPaceLines = e.target.checked;
    render();
  });

  document.getElementById("dim-others-toggle").addEventListener("change", (e) => {
    state.dimOthers = e.target.checked;
    render();
  });

  teamSearch.addEventListener("change", () => {
    const val = teamSearch.value.trim().toUpperCase();
    const match = TEAM_DATA.teams.find((t) => val.startsWith(t.abbrev) || t.name.toUpperCase().includes(val));
    if (match) {
      state.pinnedTeams.add(match.abbrev);
      teamSearch.value = "";
      renderPinnedBar();
      updateHighlight();
    }
  });

  playerSearch.addEventListener("change", () => {
    if (!PLAYER_DATA) return;
    const val = playerSearch.value.trim().toLowerCase();
    const match = PLAYER_DATA.players.find((p) => val.startsWith(p.name.toLowerCase()) || p.lastName.toLowerCase().includes(val));
    if (match) {
      state.pinnedPlayers.add(String(match.id));
      playerSearch.value = "";
      renderPinnedBar();
      render();
    }
  });

  document.getElementById("clear-pin-btn").addEventListener("click", () => {
    if (state.tab === "teams") state.pinnedTeams.clear();
    else state.pinnedPlayers.clear();
    renderPinnedBar();
    updateHighlight();
  });

  playBtn.addEventListener("click", () => setPlaying(!state.playing));

  document.getElementById("step-back-btn").addEventListener("click", () => {
    setPlaying(false);
    state.progress = Math.max(0, Math.round(state.progress) - 1);
    render();
  });

  document.getElementById("step-fwd-btn").addEventListener("click", () => {
    setPlaying(false);
    state.progress = Math.min(maxProgressForMode(), Math.round(state.progress) + 1);
    render();
  });

  document.getElementById("reset-btn").addEventListener("click", () => {
    setPlaying(false);
    state.progress = maxProgressForMode();
    render();
  });

  scrubber.addEventListener("input", (e) => {
    setPlaying(false);
    state.progress = Number(e.target.value);
    render();
  });

  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextMode = btn.dataset.mode;
      if (nextMode === state.mode) return;
      setPlaying(false);
      const frac = maxProgressForMode() > 0 ? state.progress / maxProgressForMode() : 1;
      state.mode = nextMode;
      state.progress = Math.round(frac * maxProgressForMode());
      document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      render();
    });
  });

  document.getElementById("speed-select").addEventListener("change", (e) => {
    state.speed = Number(e.target.value);
  });

  window.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    if (e.code === "Space") {
      e.preventDefault();
      setPlaying(!state.playing);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setPlaying(false);
      state.progress = Math.max(0, Math.round(state.progress) - 1);
      render();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setPlaying(false);
      state.progress = Math.min(maxProgressForMode(), Math.round(state.progress) + 1);
      render();
    } else if (e.key === "Escape") {
      state.pinnedTeams.clear();
      state.pinnedPlayers.clear();
      state.hoveredTeam = null;
      state.hoveredPlayer = null;
      tooltip.hidden = true;
      renderPinnedBar();
      updateHighlight();
    }
  });

  render();
})();
