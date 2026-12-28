(function () {
  "use strict";

  const state = {
    user: null,
    csrfToken: "",
    activeTab: "grab",
    queue: "available",
    page: 1,
    totalPages: 1,
    complaints: [],
    counts: { available: 0, active: 0, resolved: 0, totalPoints: 0 },
    lbPeriod: "this_month",
    lbCache: {},
    lbInFlight: false,
    actionMode: "resolve",
    actionComplaintId: null,
    actionPhotoData: "",
    regPhotoData: "",
    notifUnread: 0,
    notifItems: [],
    notifTimer: null
  };

  const $ = (id) => document.getElementById(id);

  function debounce(fn, delay = 220) {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), delay);
    };
  }

  function showToast(msg, type = "") {
    const el = document.createElement("div");
    el.className = `toast ${type}`.trim();
    el.textContent = msg;
    $("staffToastContainer").appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  function setBtnLoading(btn, loading, text) {
    if (!btn) return;
    if (loading) {
      btn.dataset.orig = btn.textContent;
      btn.textContent = text;
      btn.disabled = true;
    } else {
      btn.textContent = btn.dataset.orig || btn.textContent;
      btn.disabled = false;
    }
  }

  function getInitials(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "ST";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function formatDate(iso) {
    try {
      return new Date(iso).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch {
      return iso || "";
    }
  }

  async function apiFetch(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = {
      "X-Portal-Role": "staff",
      ...(options.headers || {})
    };
    if (options.body && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    if (method !== "GET" && method !== "HEAD" && state.csrfToken) {
      headers["X-CSRF-Token"] = state.csrfToken;
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await fetch(url, {
        ...options,
        method,
        headers,
        signal: ctrl.signal,
        credentials: "same-origin"
      });
      let data = {};
      try {
        data = await res.json();
      } catch {
        data = {};
      }
      if (res.status === 401 && state.user && !url.startsWith("/api/auth/")) {
        state.user = null;
        state.csrfToken = "";
        stopNotifPolling();
        renderShell();
        showToast("Session expired. Please sign in again.", "error");
      }
      return { ok: res.ok, status: res.status, data };
    } catch {
      return { ok: false, status: 0, data: { error: "Network error or server unavailable." } };
    } finally {
      clearTimeout(timer);
    }
  }

  function readFileAsCompressedDataUrl(file, cb) {
    if (!file) return cb("");
    const reader = new FileReader();
    reader.onload = () => cb(String(reader.result || ""));
    reader.readAsDataURL(file);
  }

  function switchAuthMode(mode) {
    const isReg = mode === "register";
    $("staffTabLogin").classList.toggle("active", !isReg);
    $("staffTabRegister").classList.toggle("active", isReg);
    $("staffLoginForm").classList.toggle("hidden", isReg);
    $("staffRegisterForm").classList.toggle("hidden", !isReg);
  }

  function renderShell() {
    const authed = Boolean(state.user && state.user.role === "staff");
    $("staffAuthView").classList.toggle("hidden", authed);
    $("staffAppShell").classList.toggle("hidden", !authed);

    if (!authed) {
      document.body.classList.remove("staff-portal-active", "staff-lb-mode");
      stopNotifPolling();
      return;
    }

    document.body.classList.add("staff-portal-active");

    $("staffHeaderName").textContent = state.user.name || "Staff";
    $("staffHeaderCode").textContent = state.user.staffCode || "FIX-STAFF";
    $("staffHeaderAvatar").textContent = getInitials(state.user.name);
    switchMainTab(state.activeTab);
    loadStaffComplaints();
    loadStaffNotifications();
    startNotifPolling();
  }

  function switchMainTab(tab) {
    state.activeTab = tab === "leaderboard" ? "leaderboard" : "grab";
    document.body.classList.toggle("staff-lb-mode", state.activeTab === "leaderboard");
    $("navGrabComplaints").classList.toggle("active", state.activeTab === "grab");
    $("navLeaderboard").classList.toggle("active", state.activeTab === "leaderboard");
    $("staffTabGrab").classList.toggle("hidden", state.activeTab !== "grab");
    $("staffTabLeaderboard").classList.toggle("hidden", state.activeTab !== "leaderboard");
    if (state.activeTab === "leaderboard") {
      loadStaffLeaderboard();
    }
    window.scrollTo(0, 0);
  }

  async function restoreStaffSession() {
    const { ok, data } = await apiFetch("/api/auth/session");
    if (ok && data.authenticated && data.user && data.user.role === "staff") {
      state.user = data.user;
      state.csrfToken = data.csrfToken || "";
    } else {
      state.user = null;
      state.csrfToken = "";
    }
  }

  async function loadStaffComplaints() {
    $("staffCmpError").classList.add("hidden");
    if (state.complaints.length === 0) {
      $("staffCmpGrid").classList.add("hidden");
      $("staffCmpEmpty").classList.add("hidden");
      $("staffCmpLoading").classList.remove("hidden");
    }

    const params = new URLSearchParams({
      tab: state.queue,
      category: $("staffCmpCategory").value,
      priority: $("staffCmpPriority").value,
      sort: $("staffCmpSort").value,
      search: $("staffCmpSearch").value.trim(),
      page: String(state.page),
      limit: "12"
    });
    const { ok, data } = await apiFetch(`/api/staff/complaints?${params.toString()}`);
    $("staffCmpLoading").classList.add("hidden");

    if (!ok) {
      $("staffCmpGrid").classList.add("hidden");
      $("staffCmpEmpty").classList.add("hidden");
      $("staffCmpErrorMsg").textContent = data.error || "Unable to load complaints.";
      $("staffCmpError").classList.remove("hidden");
      return;
    }
    state.complaints = data.complaints || [];
    state.counts = data.counts || state.counts;
    state.totalPages = (data.pagination && data.pagination.totalPages) || 1;

    $("cntAvailable").textContent = state.counts.available;
    $("cntActive").textContent = state.counts.active;
    $("cntResolved").textContent = state.counts.resolved;
    $("cntAvailableCard").textContent = state.counts.available;
    $("cntActiveCard").textContent = state.counts.active;
    $("cntResolvedCard").textContent = state.counts.resolved;
    $("cntTotalPointsCard").textContent = state.counts.totalPoints || 0;
    renderComplaintsGrid();
  }

  function renderComplaintsGrid() {
    const grid = $("staffCmpGrid");
    const empty = $("staffCmpEmpty");
    const pag = $("staffCmpPagination");
    grid.replaceChildren();

    if (state.complaints.length === 0) {
      grid.classList.add("hidden");
      const hasFilters =
        $("staffCmpSearch").value.trim() !== "" ||
        $("staffCmpCategory").value !== "All" ||
        $("staffCmpPriority").value !== "All";
      empty.textContent = hasFilters
        ? "No complaints match your selected filters."
        : state.queue === "available"
        ? "No available complaints right now."
        : state.queue === "active"
        ? "You have no active complaints yet."
        : "You have not resolved any complaints yet.";
      empty.classList.remove("hidden");
      pag.classList.add("hidden");
      return;
    }

    empty.classList.add("hidden");
    grid.classList.remove("hidden");

    const frag = document.createDocumentFragment();
    for (const c of state.complaints) {
      const card = document.createElement("article");
      card.className = "staff-cmp-card";

      const top = document.createElement("div");
      top.className = "staff-cmp-top";
      const idSpan = document.createElement("span");
      idSpan.className = "complaint-id";
      idSpan.textContent = `#${c.id}`;

      const badges = document.createElement("div");
      badges.className = "staff-cmp-badges";
      const prio = document.createElement("span");
      prio.className = `badge ${c.priority === "High" ? "prio-high" : c.priority === "Medium" ? "prio-medium" : "prio-low"}`;
      prio.textContent = c.priority;
      const pts = document.createElement("span");
      pts.className = "points-chip";
      pts.textContent = `+${c.expectedPoints} pts`;
      badges.append(prio, pts);
      top.append(idSpan, badges);

      const title = document.createElement("h3");
      title.className = "staff-cmp-title";
      title.textContent = c.title;

      const desc = document.createElement("p");
      desc.className = "staff-cmp-desc";
      desc.textContent = c.description;

      const meta = document.createElement("div");
      meta.className = "staff-cmp-meta";
      const m1 = document.createElement("span");
      m1.textContent = c.category;
      const m2 = document.createElement("span");
      m2.textContent = c.location;
      const m3 = document.createElement("span");
      m3.textContent = formatDate(c.createdAt);
      meta.append(m1, m2, m3);
      if (c.hasPhoto) {
        const m4 = document.createElement("span");
        m4.textContent = "Photo attached";
        meta.appendChild(m4);
      }

      const actions = document.createElement("div");
      actions.className = "staff-cmp-actions";
      const viewBtn = document.createElement("button");
      viewBtn.className = "btn btn-outline btn-sm";
      viewBtn.type = "button";
      viewBtn.textContent = "View Details";
      viewBtn.addEventListener("click", () => openDetailModal(c));
      actions.appendChild(viewBtn);

      if (state.queue === "available") {
        const claimBtn = document.createElement("button");
        claimBtn.className = "btn btn-primary btn-sm";
        claimBtn.type = "button";
        claimBtn.textContent = "Grab Complaint";
        claimBtn.addEventListener("click", () => handleClaimComplaint(c.id, claimBtn));
        actions.appendChild(claimBtn);
      } else if (state.queue === "active") {
        const right = document.createElement("div");
        right.style.display = "flex";
        right.style.gap = "8px";
        const progBtn = document.createElement("button");
        progBtn.className = "btn btn-soft btn-sm";
        progBtn.type = "button";
        progBtn.textContent = "Update Progress";
        progBtn.addEventListener("click", () => openActionModal("progress", c));
        const resBtn = document.createElement("button");
        resBtn.className = "btn btn-primary btn-sm";
        resBtn.type = "button";
        resBtn.textContent = "Mark as Resolved";
        resBtn.addEventListener("click", () => openActionModal("resolve", c));
        right.append(progBtn, resBtn);
        actions.appendChild(right);
      } else {
        const doneBadge = document.createElement("span");
        doneBadge.className = "badge badge-resolved";
        doneBadge.textContent = `Resolved (+${c.expectedPoints} pts)`;
        actions.appendChild(doneBadge);
      }

      card.append(top, title, desc, meta);
      if (c.photoData) {
        const thumbWrap = document.createElement("div");
        thumbWrap.className = "staff-cmp-thumb-wrap";
        const img = document.createElement("img");
        img.className = "staff-cmp-thumb";
        img.loading = "lazy";
        img.alt = "Complaint photo";
        img.src = c.photoData;
        thumbWrap.appendChild(img);
        card.appendChild(thumbWrap);
      }
      card.appendChild(actions);
      frag.appendChild(card);
    }
    grid.appendChild(frag);

    if (state.totalPages > 1) {
      pag.classList.remove("hidden");
      $("staffPageInfo").textContent = `Page ${state.page} of ${state.totalPages}`;
      $("staffPrevPageBtn").disabled = state.page <= 1;
      $("staffNextPageBtn").disabled = state.page >= state.totalPages;
    } else {
      pag.classList.add("hidden");
    }
  }

  async function handleClaimComplaint(id, btn) {
    setBtnLoading(btn, true, "Claiming...");
    try {
      const { ok, data } = await apiFetch(`/api/staff/complaints/${encodeURIComponent(id)}/claim`, {
        method: "POST"
      });
      if (!ok) {
        showToast(data.error || "Unable to claim complaint.", "error");
        await loadStaffComplaints();
        return;
      }
      showToast(data.message || "Complaint claimed!", "success");
      await loadStaffComplaints();
    } finally {
      setBtnLoading(btn, false);
    }
  }

  async function openDetailModal(summary) {
    $("sdComplaintId").textContent = `#${summary.id}`;
    $("sdTitle").textContent = summary.title;
    $("sdCategory").textContent = summary.category;
    $("sdPriority").textContent = summary.priority;
    $("sdLocation").textContent = summary.location;
    $("sdStatus").textContent = summary.status;
    $("sdPoints").textContent = `+${summary.expectedPoints} pts`;
    $("sdCreated").textContent = formatDate(summary.createdAt);
    $("sdDesc").textContent = summary.description;
    $("sdPhotoWrap").classList.add("hidden");
    $("sdHistory").textContent = "Loading history...";
    $("staffDetailModal").classList.remove("hidden");

    const { ok, data } = await apiFetch(`/api/staff/complaints/${encodeURIComponent(summary.id)}`);
    if (!ok || !data.complaint) return;
    const c = data.complaint;
    if (c.photoData) {
      $("sdPhoto").src = c.photoData;
      $("sdPhotoWrap").classList.remove("hidden");
    }
    const histEl = $("sdHistory");
    histEl.replaceChildren();
    for (const h of data.history || []) {
      const row = document.createElement("div");
      row.className = "history-item";
      const left = document.createElement("div");
      const strong = document.createElement("strong");
      strong.textContent = `${h.status} • ${h.assignedTo || "Unassigned"}`;
      const p = document.createElement("p");
      p.textContent = h.remark || "";
      left.append(strong, p);
      const t = document.createElement("span");
      t.className = "history-time";
      t.textContent = formatDate(h.changedAt);
      row.append(left, t);
      histEl.appendChild(row);
    }
  }

  function openActionModal(mode, c) {
    state.actionMode = mode;
    state.actionComplaintId = c.id;
    state.actionPhotoData = "";
    $("staffActionForm").reset();
    $("saComplaintId").textContent = `#${c.id}`;
    $("saTitle").textContent =
      mode === "resolve" ? `Resolve Complaint (+${c.expectedPoints} pts)` : "Post Progress Update";
    $("saRemarkLabel").textContent =
      mode === "resolve" ? "Resolution Remarks *" : "Progress Update *";
    $("saPhotoGroup").classList.toggle("hidden", mode !== "resolve");
    $("saSubmitBtn").textContent = mode === "resolve" ? "Confirm Resolution" : "Post Update";
    $("staffActionModal").classList.remove("hidden");
  }

  function animateCounter(el, target) {
    const end = Number(target) || 0;
    const startTime = performance.now();
    const duration = 500;
    function frame(now) {
      const p = Math.min(1, (now - startTime) / duration);
      el.textContent = `${Math.round(end * p)} pts`;
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  const LB_PERIOD_LABELS = {
    this_month: "This Month",
    all: "All Time",
    prev_month: "Previous Month"
  };

  function createMedalSvg(rank) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", rank === 1 ? "26" : "22");
    svg.setAttribute("height", rank === 1 ? "26" : "22");
    svg.setAttribute("aria-hidden", "true");

    if (rank === 1) {
      const crown = document.createElementNS(ns, "path");
      crown.setAttribute("d", "M3 18h18v2H3v-2zm0-2l2-9 4.5 4L12 5l2.5 6L19 7l2 9H3z");
      crown.setAttribute("fill", "#FFF1B8");
      crown.setAttribute("stroke", "#7A5700");
      crown.setAttribute("stroke-width", "1.4");
      crown.setAttribute("stroke-linejoin", "round");
      svg.appendChild(crown);
      return svg;
    }

    const ribbon = document.createElementNS(ns, "path");
    ribbon.setAttribute("d", "M8 2h3l1 5H9L8 2zm5 0h3l-1 5h-3l1-5z");
    ribbon.setAttribute("fill", rank === 2 ? "#525252" : "#6B3910");

    const circle = document.createElementNS(ns, "circle");
    circle.setAttribute("cx", "12");
    circle.setAttribute("cy", "14");
    circle.setAttribute("r", "6.5");
    circle.setAttribute("fill", rank === 2 ? "#F2F2F2" : "#F4C095");
    circle.setAttribute("stroke", rank === 2 ? "#525252" : "#6B3910");
    circle.setAttribute("stroke-width", "1.5");

    const star = document.createElementNS(ns, "circle");
    star.setAttribute("cx", "12");
    star.setAttribute("cy", "14");
    star.setAttribute("r", "2.6");
    star.setAttribute("fill", rank === 2 ? "#858585" : "#92521C");

    svg.append(ribbon, circle, star);
    return svg;
  }

  function renderLeaderboardData(data) {
    $("staffLbError").classList.add("hidden");
    $("staffLbLoading").classList.add("hidden");
    $("staffLbListCard").classList.remove("hidden");

    const podiumWrap = $("staffPodiumWrap");
    podiumWrap.replaceChildren();
    const podium = data.podium || [];
    podiumWrap.classList.toggle("hidden", podium.length === 0);

    for (const item of podium) {
      const slot = document.createElement("div");
      slot.className = `podium-slot rank-${item.rank}`;

      const medalWrap = document.createElement("div");
      medalWrap.className = `podium-medal-wrap medal-rank-${item.rank}`;
      medalWrap.appendChild(createMedalSvg(item.rank));

      const badge = document.createElement("div");
      badge.className = `podium-rank-badge badge-rank-${item.rank}`;
      badge.textContent =
        item.rank === 1 ? "#1 Gold Champion" : item.rank === 2 ? "#2 Silver" : "#3 Bronze";

      const av = document.createElement("div");
      av.className = "podium-avatar";
      av.textContent = getInitials(item.fullName);

      const nm = document.createElement("h3");
      nm.className = "podium-staff-name";
      nm.textContent = item.fullName;

      const code = document.createElement("span");
      code.className = "podium-staff-code";
      code.textContent = `${item.staffCode} • ${item.team}`;

      const pts = document.createElement("div");
      pts.className = "podium-points-big";
      animateCounter(pts, item.points);

      const sub = document.createElement("span");
      sub.className = "podium-sub-stat";
      sub.textContent = `${item.resolvedCount} resolved`;

      slot.append(medalWrap, badge, av, nm, code, pts, sub);
      podiumWrap.appendChild(slot);
    }

    const myRankEl = $("staffMyRankBanner");
    if (data.myRank) {
      myRankEl.replaceChildren();
      const left = document.createElement("div");
      const strong = document.createElement("strong");
      strong.textContent = `Your Standing: Rank #${data.myRank.rank} (${data.myRank.staffCode})`;
      const sub = document.createElement("p");
      sub.className = "page-sub";
      sub.style.margin = "2px 0 0";
      sub.textContent = `${data.myRank.team} • ${data.myRank.resolvedCount} resolved`;
      left.append(strong, sub);

      const right = document.createElement("strong");
      right.style.fontSize = "1.25rem";
      right.style.color = "#105f8f";
      right.textContent = `${data.myRank.points} pts`;
      myRankEl.append(left, right);
      myRankEl.classList.remove("hidden");
    } else {
      myRankEl.classList.add("hidden");
    }

    const tbody = $("staffLbBody");
    const empty = $("staffLbEmpty");
    tbody.replaceChildren();
    const list = data.leaderboard || [];
    if (list.length === 0) {
      empty.classList.remove("hidden");
      return;
    }
    empty.classList.add("hidden");
    for (const r of list) {
      const tr = document.createElement("tr");
      const isMe = Boolean(state.user && r.id === state.user.staffId);
      if (isMe) tr.className = "lb-row-me";

      const tdRank = document.createElement("td");
      tdRank.dataset.label = "Rank";
      tdRank.textContent = `#${r.rank}`;

      const tdName = document.createElement("td");
      tdName.dataset.label = "Staff Member";
      const cell = document.createElement("div");
      cell.className = "assignee-cell";
      const av = document.createElement("span");
      av.className = "staff-avatar";
      av.textContent = getInitials(r.fullName);
      const info = document.createElement("div");
      info.className = "assignee-info";
      const nm = document.createElement("span");
      nm.className = "assignee-name";
      nm.textContent = r.fullName;
      if (isMe) {
        const you = document.createElement("span");
        you.className = "lb-you-pill";
        you.textContent = "You";
        nm.appendChild(you);
      }
      const cd = document.createElement("span");
      cd.className = "assignee-sub";
      cd.textContent = r.staffCode;
      info.append(nm, cd);
      cell.append(av, info);
      tdName.appendChild(cell);

      const tdTeam = document.createElement("td");
      tdTeam.dataset.label = "Maintenance Team";
      tdTeam.textContent = r.team;

      const tdRes = document.createElement("td");
      tdRes.className = "td-num";
      tdRes.dataset.label = "Resolved";
      tdRes.textContent = String(r.resolvedCount);

      const tdPts = document.createElement("td");
      tdPts.className = "td-num";
      tdPts.dataset.label = "Total Points";
      const ptsStrong = document.createElement("strong");
      ptsStrong.textContent = `${r.points} pts`;
      tdPts.appendChild(ptsStrong);

      tr.append(tdRank, tdName, tdTeam, tdRes, tdPts);
      tbody.appendChild(tr);
    }
  }

  async function loadStaffLeaderboard(forceRefresh = false) {
    const period = state.lbPeriod;
    $("staffLbPeriodBadge").textContent = LB_PERIOD_LABELS[period] || "This Month";

    const cached = state.lbCache[period];
    if (!forceRefresh && cached && Date.now() - cached.ts < 15000) {
      renderLeaderboardData(cached.data);
      return;
    }

    if (state.lbInFlight) return;
    state.lbInFlight = true;
    $("staffLbError").classList.add("hidden");
    $("staffPodiumWrap").classList.add("hidden");
    $("staffMyRankBanner").classList.add("hidden");
    $("staffLbListCard").classList.add("hidden");
    $("staffLbLoading").classList.remove("hidden");

    try {
      const { ok, data } = await apiFetch(
        `/api/staff/leaderboard?period=${encodeURIComponent(period)}`
      );
      if (!ok) {
        $("staffLbLoading").classList.add("hidden");
        $("staffLbErrorMsg").textContent = data.error || "Unable to load leaderboard data.";
        $("staffLbError").classList.remove("hidden");
        return;
      }
      state.lbCache[period] = { ts: Date.now(), data };
      renderLeaderboardData(data);
    } finally {
      state.lbInFlight = false;
    }
  }

  async function loadStaffNotifications() {
    if (!state.user) return;
    const { ok, data } = await apiFetch("/api/notifications?limit=8&page=1");
    if (!ok) return;
    state.notifUnread = Number(data.unreadCount) || 0;
    state.notifItems = data.notifications || [];
    const badge = $("staffNotifBadge");
    const ddCount = $("staffNotifDdCount");
    if (state.notifUnread > 0) {
      badge.textContent = state.notifUnread > 99 ? "99+" : String(state.notifUnread);
      badge.classList.remove("hidden");
      ddCount.textContent = `${state.notifUnread} unread`;
      ddCount.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
      ddCount.classList.add("hidden");
    }
    const listEl = $("staffNotifDdList");
    const emptyEl = $("staffNotifDdEmpty");
    listEl.replaceChildren();
    if (state.notifItems.length === 0) {
      listEl.classList.add("hidden");
      emptyEl.classList.remove("hidden");
      return;
    }
    emptyEl.classList.add("hidden");
    listEl.classList.remove("hidden");
    for (const n of state.notifItems) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `notif-item ${n.isRead ? "" : "unread"}`.trim();
      const body = document.createElement("div");
      body.className = "notif-item-body";
      const t = document.createElement("span");
      t.className = "notif-item-title";
      t.textContent = n.title;
      const m = document.createElement("p");
      m.className = "notif-item-msg";
      m.textContent = n.message;
      body.append(t, m);
      btn.appendChild(body);
      btn.addEventListener("click", async () => {
        if (!n.isRead) {
          await apiFetch(`/api/notifications/${encodeURIComponent(n.id)}/read`, { method: "PATCH" });
          loadStaffNotifications();
        }
        $("staffNotifDropdown").classList.add("hidden");
      });
      listEl.appendChild(btn);
    }
  }

  function startNotifPolling() {
    stopNotifPolling();
    state.notifTimer = setInterval(() => {
      if (document.visibilityState === "visible" && state.user) loadStaffNotifications();
    }, 30000);
  }

  function stopNotifPolling() {
    if (state.notifTimer) {
      clearInterval(state.notifTimer);
      state.notifTimer = null;
    }
  }

  async function openProfileModal() {
    $("spStaffCodeBadge").textContent = state.user.staffCode || "FIX-STAFF";
    $("spTeam").textContent = state.user.team || "-";
    $("spEditName").value = state.user.name || "";
    $("spEditMobile").value = state.user.mobileNumber || "";
    $("staffProfileModal").classList.remove("hidden");

    const { ok, data } = await apiFetch("/api/staff/profile");
    if (ok && data.stats) {
      $("spModalPoints").textContent = `${data.stats.totalPoints} pts`;
      $("spModalMonth").textContent = `${data.stats.currentMonthPoints} pts / ${data.stats.resolvedCount} resolved`;
    }
  }

  function bindEvents() {
    $("staffTabLogin").addEventListener("click", () => {
      window.history.replaceState({}, "", "/staff/login");
      switchAuthMode("login");
    });
    $("staffTabRegister").addEventListener("click", () => {
      window.history.replaceState({}, "", "/staff/register");
      switchAuthMode("register");
    });

    document.addEventListener("click", (e) => {
      const pwBtn = e.target.closest("[data-toggle-pw]");
      if (pwBtn) {
        const inp = $(pwBtn.dataset.togglePw);
        if (inp) {
          const isHidden = inp.type === "password";
          inp.type = isHidden ? "text" : "password";
          pwBtn.textContent = isHidden ? "Hide" : "Show";
        }
      }
      if (!e.target.closest("#staffNotifWrap")) {
        $("staffNotifDropdown").classList.add("hidden");
      }
    });

    $("staffRegPhoto").addEventListener("change", (e) => {
      readFileAsCompressedDataUrl(e.target.files[0], (d) => {
        state.regPhotoData = d;
      });
    });

    $("saPhotoInput").addEventListener("change", (e) => {
      readFileAsCompressedDataUrl(e.target.files[0], (d) => {
        state.actionPhotoData = d;
      });
    });

    $("staffLoginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("staffLoginSubmitBtn");
      setBtnLoading(btn, true, "Signing in...");
      try {
        const { ok, data } = await apiFetch("/api/auth/staff/login", {
          method: "POST",
          body: JSON.stringify({
            identifier: $("staffLoginIdentifier").value.trim(),
            password: $("staffLoginPassword").value
          })
        });
        if (!ok) {
          showToast(data.error || "Sign in failed.", "error");
          return;
        }
        state.user = data.user;
        state.csrfToken = data.csrfToken || "";
        window.history.replaceState({}, "", "/staff");
        $("staffLoginForm").reset();
        renderShell();
      } finally {
        setBtnLoading(btn, false);
      }
    });

    $("staffRegisterForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("staffRegSubmitBtn");
      setBtnLoading(btn, true, "Submitting...");
      try {
        const { ok, data } = await apiFetch("/api/auth/staff/register", {
          method: "POST",
          body: JSON.stringify({
            fullName: $("staffRegName").value.trim(),
            mobileNumber: $("staffRegMobile").value.trim(),
            team: $("staffRegTeam").value,
            email: $("staffRegEmail").value.trim(),
            password: $("staffRegPassword").value,
            confirmPassword: $("staffRegConfirm").value,
            photoData: state.regPhotoData
          })
        });
        if (!ok) {
          showToast(data.error || "Registration failed.", "error");
          return;
        }
        $("staffRegisterForm").reset();
        state.regPhotoData = "";
        const box = $("staffRegSuccessBox");
        box.textContent = data.message;
        box.classList.remove("hidden");
        showToast(`Registered! Staff ID: ${data.staffCode}`, "success");
      } finally {
        setBtnLoading(btn, false);
      }
    });

    $("staffLogoutBtn").addEventListener("click", async () => {
      await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
      state.user = null;
      state.csrfToken = "";
      window.history.replaceState({}, "", "/staff/login");
      renderShell();
      showToast("Logged out of Staff Portal.");
    });

    document.querySelectorAll("[data-staff-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchMainTab(btn.dataset.staffTab));
    });

    document.querySelectorAll("[data-queue]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-queue]").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        state.queue = btn.dataset.queue;
        state.page = 1;
        loadStaffComplaints();
      });
    });

    $("staffCmpSearch").addEventListener(
      "input",
      debounce(() => {
        state.page = 1;
        loadStaffComplaints();
      }, 220)
    );
    $("staffCmpCategory").addEventListener("change", () => {
      state.page = 1;
      loadStaffComplaints();
    });
    $("staffCmpPriority").addEventListener("change", () => {
      state.page = 1;
      loadStaffComplaints();
    });
    $("staffCmpSort").addEventListener("change", () => {
      state.page = 1;
      loadStaffComplaints();
    });
    $("staffClearFiltersBtn").addEventListener("click", () => {
      $("staffCmpSearch").value = "";
      $("staffCmpCategory").value = "All";
      $("staffCmpPriority").value = "All";
      $("staffCmpSort").value = "priority";
      state.page = 1;
      loadStaffComplaints();
    });
    $("staffRefreshBtn").addEventListener("click", async () => {
      const btn = $("staffRefreshBtn");
      setBtnLoading(btn, true, "Refreshing...");
      try {
        await loadStaffComplaints();
      } finally {
        setBtnLoading(btn, false);
      }
    });
    $("staffCmpRetryBtn").addEventListener("click", loadStaffComplaints);
    $("staffPrevPageBtn").addEventListener("click", () => {
      if (state.page > 1) {
        state.page -= 1;
        loadStaffComplaints();
      }
    });
    $("staffNextPageBtn").addEventListener("click", () => {
      if (state.page < state.totalPages) {
        state.page += 1;
        loadStaffComplaints();
      }
    });

    $("staffLbPeriods").addEventListener("click", (e) => {
      const pill = e.target.closest("[data-lb-period]");
      if (!pill) return;
      $("staffLbPeriods").querySelectorAll(".pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      state.lbPeriod = pill.dataset.lbPeriod;
      loadStaffLeaderboard();
    });
    $("staffLbRetryBtn").addEventListener("click", () => loadStaffLeaderboard(true));

    $("staffNotifBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      $("staffNotifDropdown").classList.toggle("hidden");
      loadStaffNotifications();
    });
    $("staffNotifMarkAllBtn").addEventListener("click", async () => {
      await apiFetch("/api/notifications/mark-all-read", { method: "POST" });
      loadStaffNotifications();
    });

    $("sdCloseBtn").addEventListener("click", () => $("staffDetailModal").classList.add("hidden"));
    $("saCloseBtn").addEventListener("click", () => $("staffActionModal").classList.add("hidden"));
    $("saCancelBtn").addEventListener("click", () => $("staffActionModal").classList.add("hidden"));
    $("staffProfileBtn").addEventListener("click", openProfileModal);
    $("spCloseBtn").addEventListener("click", () => $("staffProfileModal").classList.add("hidden"));

    // Backdrop click & Escape key close staff modals; auto-lock body scroll
    ["staffDetailModal", "staffActionModal", "staffProfileModal"].forEach((id) => {
      const el = $(id);
      if (el) {
        el.addEventListener("click", (e) => {
          if (e.target === el) el.classList.add("hidden");
        });
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      $("staffNotifDropdown").classList.add("hidden");
      ["staffActionModal", "staffDetailModal", "staffProfileModal"].forEach((id) => {
        const el = $(id);
        if (el && !el.classList.contains("hidden")) el.classList.add("hidden");
      });
    });
    const syncStaffModalLock = () => {
      const anyOpen = Boolean(document.querySelector(".modal-backdrop:not(.hidden)"));
      document.body.classList.toggle("modal-open", anyOpen);
    };
    const staffModalObserver = new MutationObserver(syncStaffModalLock);
    document.querySelectorAll(".modal-backdrop").forEach((m) => {
      staffModalObserver.observe(m, { attributes: true, attributeFilter: ["class"] });
    });
    syncStaffModalLock();

    $("staffActionForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("saSubmitBtn");
      setBtnLoading(btn, true, "Saving...");
      try {
        const isResolve = state.actionMode === "resolve";
        const url = isResolve
          ? `/api/staff/complaints/${encodeURIComponent(state.actionComplaintId)}/resolve`
          : `/api/staff/complaints/${encodeURIComponent(state.actionComplaintId)}/progress`;
        const body = isResolve
          ? {
              resolutionRemark: $("saRemarkInput").value.trim(),
              resolutionPhotoData: state.actionPhotoData
            }
          : { remark: $("saRemarkInput").value.trim() };

        const { ok, data } = await apiFetch(url, { method: "POST", body: JSON.stringify(body) });
        if (!ok) {
          showToast(data.error || "Operation failed.", "error");
          return;
        }
        $("staffActionModal").classList.add("hidden");
        state.lbCache = {};
        showToast(data.message || "Updated!", "success");
        await loadStaffComplaints();
      } finally {
        setBtnLoading(btn, false);
      }
    });

    $("staffProfileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("spSaveProfileBtn");
      setBtnLoading(btn, true, "Saving...");
      try {
        const { ok, data } = await apiFetch("/api/staff/profile", {
          method: "PATCH",
          body: JSON.stringify({
            fullName: $("spEditName").value.trim(),
            mobileNumber: $("spEditMobile").value.trim()
          })
        });
        if (!ok) {
          showToast(data.error || "Could not update profile.", "error");
          return;
        }
        state.user = data.profile;
        $("staffHeaderName").textContent = state.user.name;
        $("staffHeaderAvatar").textContent = getInitials(state.user.name);
        showToast("Profile updated.", "success");
      } finally {
        setBtnLoading(btn, false);
      }
    });

    $("staffPwForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("spSavePwBtn");
      setBtnLoading(btn, true, "Updating...");
      try {
        const { ok, data } = await apiFetch("/api/auth/change-password", {
          method: "POST",
          body: JSON.stringify({
            currentPassword: $("spCurPw").value,
            newPassword: $("spNewPw").value
          })
        });
        if (!ok) {
          showToast(data.error || "Could not update password.", "error");
          return;
        }
        state.csrfToken = data.csrfToken || state.csrfToken;
        $("staffPwForm").reset();
        showToast("Password updated.", "success");
      } finally {
        setBtnLoading(btn, false);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", async () => {
    bindEvents();
    if (window.location.pathname === "/staff/register") {
      switchAuthMode("register");
    } else {
      switchAuthMode("login");
    }
    await restoreStaffSession();
    renderShell();
  });
})();
