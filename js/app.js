/**
 * FIXORA - Application Logic (js/app.js)
 * --------------------------------------
 * - Tab-scoped Admin authentication via sessionStorage (X-Admin-Token)
 * - Cookie-based HTTP-only Student authentication
 * - Full Student ERP Workspace & Admin ERP Workspace backed by PostgreSQL
 */

(function () {
  "use strict";

  const ADMIN_TOKEN_KEY = "fixora_admin_token";
  const QR_TOKEN_KEY = "fixora_qr_token";

  const state = {
    currentUser: null,
    csrfToken: "",
    mustChangePassword: false,
    registeredStudents: [],
    adminComplaints: [],
    adminStaff: [],
    adminLocations: [],
    adminLocationsSummary: { totalLocations: 0, activeQrCodes: 0, totalQrComplaints: 0 },
    activeQrLocationId: null,
    pendingQrToken: "",
    pendingQrLocation: null,
    qrInvalidError: "",
    adminLeaderboard: [],
    adminLeaderboardPeriod: "all",
    adminPerfSummary: null,
    campusHeroes: { allTime: [], monthlyTop: [] },
    studentComplaints: [],
    studentRecentComplaints: [],
    studentStats: { total: 0, pending: 0, inProgress: 0, resolved: 0 },
    studentPagination: { page: 1, limit: 8, total: 0, totalPages: 1 },
    studentLoadError: "",
    selectedAuthRole: "student",
    uploadedPhotoData: "",
    activeModalComplaintId: null,
    activeModalComplaintPriority: "Medium",
    notifUnreadCount: 0,
    notifDropdownItems: [],
    notifPageItems: [],
    notifPageFilter: "all",
    notifPageType: "all",
    notifPagination: { page: 1, limit: 15, total: 0, totalPages: 1 },
    notifPollTimer: null,
    repSelectedDatasets: ["complaints"],
    repOverview: null,
    repLastExport: "",
    qrCache: {},
    campusHeroesLoadedAt: 0
  };

  const els = {};

  document.addEventListener("DOMContentLoaded", async () => {
    initializeDatabase();
    cacheElements();
    populateCategoryDropdowns();
    bindEvents();
    switchAuthRole(getRouteRole());
    await checkIncomingQrToken();
    await restoreSession();
    await renderApp();
  });

  function cacheElements() {
    const ids = [
      "appHeader",
      "headerBrand",
      "admMobileMenuBtn",
      "admHeaderSectionTitle",
      "headerUserName",
      "headerUserMeta",
      "headerRoleBadge",
      "logoutBtn",
      "authView",
      "authQrBanner",
      "qrInvalidView",
      "qrInvalidMessage",
      "qrInvalidBackBtn",
      "qrLocationBanner",
      "studentModeToggle",
      "btnShowLogin",
      "btnShowRegister",
      "loginForm",
      "loginHeading",
      "loginSubtext",
      "loginEmail",
      "loginPassword",
      "loginSubmitBtn",
      "btnForgotPassword",
      "forgotPasswordForm",
      "forgotEmail",
      "forgotSubmitBtn",
      "devResetTokenBox",
      "btnHaveResetToken",
      "btnBackToLoginFromForgot",
      "resetPasswordForm",
      "resetTokenInput",
      "resetNewPassword",
      "resetSubmitBtn",
      "btnBackToLoginFromReset",
      "notifBellWrap",
      "notifBellBtn",
      "notifUnreadBadge",
      "notifDropdown",
      "notifDdUnreadPill",
      "notifDdMarkAllBtn",
      "notifDdList",
      "notifDdEmpty",
      "notifViewAllBtn",
      "stuSecNotifications",
      "stuNotifMarkAllBtn",
      "stuNotifFilterPills",
      "stuNotifTypeFilter",
      "stuNotifList",
      "stuNotifEmpty",
      "stuNotifPagination",
      "stuNotifPrevBtn",
      "stuNotifPageInfo",
      "stuNotifNextBtn",
      "admSecNotifications",
      "admNotifMarkAllBtn",
      "admNotifFilterPills",
      "admNotifTypeFilter",
      "admNotifList",
      "admNotifEmpty",
      "admNotifPagination",
      "admNotifPrevBtn",
      "admNotifPageInfo",
      "admNotifNextBtn",
      "registerForm",
      "regName",
      "regRollNo",
      "regCourse",
      "regSemester",
      "regEmail",
      "regPassword",
      "regConfirmPassword",
      "registerSubmitBtn",
      "studentSidebar",
      "stuSidebarCollapseBtn",
      "stuNavComplaintsCount",
      "studentView",
      "studentWelcome",
      "stuPageSub",
      "stuQuickViewAllBtn",
      "openNewComplaintTabBtn",
      "stuDashboardSection",
      "stuStripName",
      "stuStripRoll",
      "stuStripCourse",
      "stuStripEmail",
      "stuStatTotal",
      "stuStatPending",
      "stuStatProgress",
      "stuStatResolved",
      "stuDashViewAllBtn",
      "stuRecentList",
      "stuUpdatesList",
      "stuComplaintsSection",
      "stuSearchInput",
      "stuFilterStatus",
      "stuFilterCategory",
      "stuFilterPriority",
      "stuSortOrder",
      "stuComplaintsState",
      "stuComplaintsList",
      "stuPaginationWrap",
      "stuPrevPageBtn",
      "stuPageInfo",
      "stuNextPageBtn",
      "stuSubmitSection",
      "complaintForm",
      "cmpCategory",
      "cmpPriority",
      "cmpLocation",
      "cmpTitle",
      "cmpDescription",
      "cmpPhoto",
      "clearPhotoBtn",
      "cmpPhotoPreviewWrap",
      "cmpPhotoPreview",
      "cancelComplaintBtn",
      "cmpSubmitBtn",
      "stuProfileSection",
      "stuProfRoll",
      "stuProfEmail",
      "stuProfCreated",
      "stuProfileForm",
      "stuProfNameInput",
      "stuProfCourseInput",
      "stuProfSemesterInput",
      "stuProfSaveBtn",
      "stuSettingsSection",
      "stuSettingsPasswordForm",
      "stuSetCurrentPw",
      "stuSetNewPw",
      "stuSetConfirmPw",
      "stuSetPwSubmitBtn",
      "adminSidebar",
      "admSidebarBackdrop",
      "admSidebarCollapseBtn",
      "adminView",
      "admPageTitle",
      "admPageSub",
      "admKpiSection",
      "admStatTotal",
      "admStatPending",
      "admStatProgress",
      "admStatResolved",
      "admResolutionRate",
      "admStudentsCount",
      "admAnalyticsCard",
      "admRecentSection",
      "admRecentBody",
      "admRecentEmpty",
      "admViewAllComplaintsBtn",
      "admTableCard",
      "admStudentsSection",
      "admTeamsSection",
      "admPerfOverviewSection",
      "admPerfActiveStaff",
      "admPerfTotalPoints",
      "admPerfTopName",
      "admPerfMonthResolved",
      "admStaffSection",
      "admStaffTotalCount",
      "admStaffActiveCount",
      "admStaffInactiveCount",
      "admStaffTeamsCount",
      "admStaffFormCard",
      "admOpenAddStaffBtn",
      "admStaffForm",
      "admStaffFormTitle",
      "admStaffCancelEditBtn",
      "admStaffEditId",
      "admStaffNameInput",
      "admStaffTeamInput",
      "admStaffEmpIdInput",
      "admStaffContactInput",
      "admStaffSubmitBtn",
      "admStaffSearchInput",
      "admStaffTeamFilter",
      "admStaffStatusFilter",
      "admStaffTableBody",
      "admStaffEmpty",
      "admSecReports",
      "repTotalDatasets",
      "repTotalRecords",
      "repLastExport",
      "repSelectAllBtn",
      "repDatasetsList",
      "repScope",
      "repFilterFields",
      "repDateFrom",
      "repDateTo",
      "repStatus",
      "repPriority",
      "repTeam",
      "repStaff",
      "repRefreshPreviewBtn",
      "repPrevDatasets",
      "repPrevFilters",
      "repPrevCount",
      "repPrevFilename",
      "admExportCsvBtn",
      "admLeaderboardSection",
      "admLeaderboardPodium",
      "admLeaderboardPeriodPills",
      "admLbSearchInput",
      "admLbTeamFilter",
      "admLeaderboardBody",
      "admLeaderboardEmpty",
      "admLocationsSection",
      "admLocTotal",
      "admLocActive",
      "admLocQrComplaints",
      "admOpenAddLocBtn",
      "admLocSearch",
      "admLocFilterArea",
      "admLocFilterBuilding",
      "admLocationsBody",
      "admLocationsEmpty",
      "locationFormModal",
      "locModalTitle",
      "closeLocModalBtn",
      "cancelLocModalBtn",
      "locationForm",
      "locEditId",
      "locNameInput",
      "locBuildingInput",
      "locFloorInput",
      "locAreaTypeInput",
      "locDescInput",
      "locSubmitBtn",
      "qrPreviewModal",
      "closeQrModalBtn",
      "qrModalLocName",
      "qrModalLocSub",
      "qrModalImg",
      "qrModalUrlText",
      "qrRegenerateBtn",
      "qrPrintBtn",
      "qrDownloadBtn",
      "deleteLocationModal",
      "closeDeleteLocBtn",
      "cancelDeleteLocBtn",
      "confirmDeleteLocBtn",
      "deleteLocName",
      "deleteLocMeta",
      "deleteLocComplaintNote",
      "locFloatingMenu",
      "stuHeroesSection",
      "stuHeroesPodium",
      "stuHeroesMonthlyList",
      "stuHeroesTableBody",
      "stuHeroesEmpty",
      "admSettingsSection",
      "admSetName",
      "admSetEmail",
      "admSetRole",
      "admSetDept",
      "admSetDesignation",
      "admSettingsPasswordForm",
      "admSetCurrentPw",
      "admSetNewPw",
      "admSetConfirmPw",
      "admSetPwSubmitBtn",
      "categoryChart",
      "admSearchInput",
      "admFilterStatus",
      "admFilterCategory",
      "admFilterPriority",
      "admFilterLocation",
      "admComplaintsBody",
      "admEmptyState",
      "admStudentSearch",
      "admStudentsBody",
      "admStudentsEmpty",
      "admTeamsGrid",
      "complaintModal",
      "closeModalBtn",
      "cancelModalBtn",
      "modalComplaintId",
      "modalTitle",
      "modalStepper",
      "modalCategory",
      "modalLocation",
      "modalPriority",
      "modalAssignedTeam",
      "modalStudent",
      "modalCreated",
      "modalUpdated",
      "modalDescription",
      "modalPhotoSection",
      "modalPhoto",
      "modalHistorySection",
      "modalHistoryList",
      "studentRemarkBox",
      "modalAssignedReadOnly",
      "modalRemarkReadOnly",
      "adminUpdateForm",
      "editStatus",
      "editAssignedTo",
      "editResolvedByWrap",
      "editResolvedBy",
      "resolverPicker",
      "editResolverTrigger",
      "editResolverTriggerText",
      "editResolverMenu",
      "editResolverSearch",
      "editResolverOptions",
      "quickAddStaffOption",
      "editPointsPreview",
      "editRemark",
      "quickStaffModal",
      "closeQuickStaffModalBtn",
      "cancelQuickStaffBtn",
      "quickStaffForm",
      "quickStaffName",
      "quickStaffTeam",
      "quickStaffSubmitBtn",
      "staffPerfModal",
      "staffPerfTeamBadge",
      "staffPerfName",
      "closeStaffPerfModalBtn",
      "spTotalPoints",
      "spMonthPoints",
      "spTotalResolved",
      "spMonthResolved",
      "spPriorityChart",
      "spLedgerBody",
      "spLedgerEmpty",
      "forcePasswordModal",
      "forcePasswordForm",
      "forceCurrentPassword",
      "forceNewPassword",
      "forceConfirmPassword",
      "forcePasswordSubmitBtn",
      "forceLogoutBtn",
      "toastContainer"
    ];

    ids.forEach((id) => {
      els[id] = document.getElementById(id);
    });
  }

  function populateCategoryDropdowns() {
    COMPLAINT_CATEGORIES.forEach((category) => {
      [els.cmpCategory, els.admFilterCategory, els.stuFilterCategory].forEach((selectEl) => {
        if (!selectEl) return;
        const opt = document.createElement("option");
        opt.value = category;
        opt.textContent = category;
        selectEl.appendChild(opt);
      });
    });
  }

  let studentListAbort = null;

  function debounce(fn, delay = 220) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), delay);
    };
  }

  function bindEvents() {
    // Sign in / Register / Forgot / Reset toggles
    els.btnShowLogin.addEventListener("click", () => switchAuthForm("login"));
    els.btnShowRegister.addEventListener("click", () => switchAuthForm("register"));
    els.btnForgotPassword.addEventListener("click", () => switchAuthForm("forgot"));
    els.btnHaveResetToken.addEventListener("click", () => switchAuthForm("reset"));
    els.btnBackToLoginFromForgot.addEventListener("click", () => switchAuthForm("login"));
    els.btnBackToLoginFromReset.addEventListener("click", () => switchAuthForm("login"));
    const backFromRegisterBtn = document.getElementById("btnBackToLoginFromRegister");
    if (backFromRegisterBtn) {
      backFromRegisterBtn.addEventListener("click", () => switchAuthForm("login"));
    }

    // Auth form submissions
    els.loginForm.addEventListener("submit", handleLoginSubmit);
    els.registerForm.addEventListener("submit", handleRegisterSubmit);
    els.forgotPasswordForm.addEventListener("submit", handleForgotPasswordSubmit);
    els.resetPasswordForm.addEventListener("submit", handleResetPasswordSubmit);
    els.forcePasswordForm.addEventListener("submit", handleForcePasswordSubmit);

    // Password visibility toggles
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-toggle-pw]");
      if (!btn) return;
      const input = document.getElementById(btn.dataset.togglePw);
      if (!input) return;
      const isHidden = input.type === "password";
      input.type = isHidden ? "text" : "password";
      btn.textContent = isHidden ? "Hide" : "Show";
      btn.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
    });

    // Logout
    els.logoutBtn.addEventListener("click", handleLogout);
    els.forceLogoutBtn.addEventListener("click", handleLogout);

    // Shared sidebar collapse & mobile drawer
    [els.admSidebarCollapseBtn, els.stuSidebarCollapseBtn].forEach((btn) => {
      btn.addEventListener("click", () => {
        const collapsed = document.body.classList.toggle("adm-sidebar-collapsed");
        btn.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
        btn.setAttribute("title", collapsed ? "Expand sidebar" : "Collapse sidebar");
      });
    });
    els.admMobileMenuBtn.addEventListener("click", openMobileSidebar);
    els.admSidebarBackdrop.addEventListener("click", closeMobileSidebar);
    const stuCloseBtn = document.getElementById("stuSidebarCloseBtn");
    const admCloseBtn = document.getElementById("admSidebarCloseBtn");
    if (stuCloseBtn) stuCloseBtn.addEventListener("click", closeMobileSidebar);
    if (admCloseBtn) admCloseBtn.addEventListener("click", closeMobileSidebar);

    // Automatically lock/unlock body scroll whenever any modal is open
    const syncBodyModalLock = () => {
      const anyOpen = Boolean(document.querySelector(".modal-backdrop:not(.hidden)"));
      document.body.classList.toggle("modal-open", anyOpen);
    };
    const modalObserver = new MutationObserver(syncBodyModalLock);
    document.querySelectorAll(".modal-backdrop").forEach((m) => {
      modalObserver.observe(m, { attributes: true, attributeFilter: ["class"] });
    });
    syncBodyModalLock();

    // Student sidebar & actions
    document.querySelectorAll("[data-stu-nav]").forEach((btn) => {
      btn.addEventListener("click", () => switchStudentSection(btn.dataset.stuNav));
    });
    els.openNewComplaintTabBtn.addEventListener("click", () => switchStudentSection("submit"));
    els.stuQuickViewAllBtn.addEventListener("click", () => switchStudentSection("complaints"));
    els.stuDashViewAllBtn.addEventListener("click", () => switchStudentSection("complaints"));
    els.cancelComplaintBtn.addEventListener("click", () => switchStudentSection("complaints"));

    const debouncedStudentSearch = debounce(() => {
      state.studentPagination.page = 1;
      loadStudentComplaints();
    }, 240);
    els.stuSearchInput.addEventListener("input", debouncedStudentSearch);
    [els.stuFilterStatus, els.stuFilterCategory, els.stuFilterPriority, els.stuSortOrder].forEach((el) => {
      el.addEventListener("change", () => {
        state.studentPagination.page = 1;
        loadStudentComplaints();
      });
    });
    els.stuPrevPageBtn.addEventListener("click", () => {
      if (state.studentPagination.page > 1) {
        state.studentPagination.page -= 1;
        loadStudentComplaints();
      }
    });
    els.stuNextPageBtn.addEventListener("click", () => {
      if (state.studentPagination.page < state.studentPagination.totalPages) {
        state.studentPagination.page += 1;
        loadStudentComplaints();
      }
    });

    els.cmpPhoto.addEventListener("change", handlePhotoUpload);
    els.clearPhotoBtn.addEventListener("click", clearUploadedPhoto);
    els.complaintForm.addEventListener("submit", handleComplaintSubmit);
    els.stuProfileForm.addEventListener("submit", handleStudentProfileSubmit);
    els.stuSettingsPasswordForm.addEventListener("submit", handleStudentSettingsPasswordSubmit);

    // Admin sidebar navigation, filters & actions
    document.querySelectorAll("[data-adm-nav]").forEach((btn) => {
      btn.addEventListener("click", () => switchAdminSection(btn.dataset.admNav));
    });
    els.admViewAllComplaintsBtn.addEventListener("click", () => switchAdminSection("complaints"));
    els.admSettingsPasswordForm.addEventListener("submit", handleAdminSettingsPasswordSubmit);

    // Maintenance Staff & Leaderboard events
    els.admOpenAddStaffBtn.addEventListener("click", () => {
      resetStaffForm();
      els.admStaffFormCard.classList.remove("hidden");
      els.admStaffNameInput.focus();
    });
    els.admStaffForm.addEventListener("submit", handleAdminStaffSubmit);
    els.admStaffCancelEditBtn.addEventListener("click", resetStaffForm);
    els.admStaffSearchInput.addEventListener("input", renderAdminStaff);
    els.admLeaderboardPeriodPills.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-lb-period]");
      if (!btn) return;
      els.admLeaderboardPeriodPills.querySelectorAll(".pill").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      state.adminLeaderboardPeriod = btn.dataset.lbPeriod;
      loadAdminLeaderboard();
    });
    els.admLbSearchInput.addEventListener("input", debounce(loadAdminLeaderboard, 240));
    els.admLbTeamFilter.addEventListener("change", loadAdminLeaderboard);
    els.editStatus.addEventListener("change", toggleResolvedByField);

    // Searchable Resolver Dropdown & Quick Add Staff Modal
    els.editResolverTrigger.addEventListener("click", toggleResolverMenu);
    els.editResolverSearch.addEventListener("input", renderResolverOptions);
    els.quickAddStaffOption.addEventListener("click", openQuickStaffModal);
    els.closeQuickStaffModalBtn.addEventListener("click", closeQuickStaffModal);
    els.cancelQuickStaffBtn.addEventListener("click", closeQuickStaffModal);
    els.quickStaffModal.addEventListener("click", (e) => {
      if (e.target === els.quickStaffModal) closeQuickStaffModal();
    });
    els.quickStaffForm.addEventListener("submit", handleQuickStaffSubmit);
    document.addEventListener("click", (e) => {
      if (
        !els.editResolverMenu.classList.contains("hidden") &&
        !els.resolverPicker.contains(e.target)
      ) {
        closeResolverMenu();
      }
    });

    els.closeStaffPerfModalBtn.addEventListener("click", closeStaffPerfModal);
    els.staffPerfModal.addEventListener("click", (e) => {
      if (e.target === els.staffPerfModal) closeStaffPerfModal();
    });

    els.admStaffSearchInput.addEventListener("input", debounce(renderAdminStaff, 180));
    els.admStaffTeamFilter.addEventListener("change", renderAdminStaff);
    els.admStaffStatusFilter.addEventListener("change", renderAdminStaff);
    els.admSearchInput.addEventListener("input", debounce(renderAdminTable, 180));
    els.admFilterStatus.addEventListener("change", renderAdminTable);
    els.admFilterCategory.addEventListener("change", renderAdminTable);
    els.admFilterPriority.addEventListener("change", renderAdminTable);
    els.admFilterLocation.addEventListener("change", renderAdminTable);
    els.admStudentSearch.addEventListener("input", debounce(renderAdminStudents, 180));

    // QR Code Management events
    els.qrInvalidBackBtn.addEventListener("click", () => {
      state.qrInvalidError = "";
      state.pendingQrToken = "";
      state.pendingQrLocation = null;
      sessionStorage.removeItem(QR_TOKEN_KEY);
      if (window.location.pathname === "/report") {
        window.history.replaceState({}, "", "/student");
      }
      switchAuthRole(getRouteRole());
      renderApp();
    });
    els.admOpenAddLocBtn.addEventListener("click", () => openLocationModal());
    els.closeLocModalBtn.addEventListener("click", closeLocationModal);
    els.cancelLocModalBtn.addEventListener("click", closeLocationModal);
    els.locationFormModal.addEventListener("click", (e) => {
      if (e.target === els.locationFormModal) closeLocationModal();
    });
    els.locationForm.addEventListener("submit", handleLocationFormSubmit);
    els.admLocSearch.addEventListener("input", debounce(renderAdminLocations, 180));
    els.admLocFilterArea.addEventListener("change", renderAdminLocations);
    els.admLocFilterBuilding.addEventListener("change", renderAdminLocations);
    els.closeQrModalBtn.addEventListener("click", closeQrPreviewModal);
    els.qrPreviewModal.addEventListener("click", (e) => {
      if (e.target === els.qrPreviewModal) closeQrPreviewModal();
    });
    els.qrPrintBtn.addEventListener("click", () => window.print());
    els.qrRegenerateBtn.addEventListener("click", handleRegenerateQr);
    els.closeDeleteLocBtn.addEventListener("click", closeDeleteLocationModal);
    els.cancelDeleteLocBtn.addEventListener("click", closeDeleteLocationModal);
    els.deleteLocationModal.addEventListener("click", (e) => {
      if (e.target === els.deleteLocationModal) closeDeleteLocationModal();
    });
    els.confirmDeleteLocBtn.addEventListener("click", handleConfirmDeleteLocation);
    document.addEventListener("click", (e) => {
      if (
        !els.locFloatingMenu.classList.contains("hidden") &&
        !els.locFloatingMenu.contains(e.target) &&
        !e.target.closest("[data-loc-menu-toggle]")
      ) {
        closeLocationRowMenu(false);
      }
    });
    window.addEventListener("resize", () => closeLocationRowMenu(false), { passive: true });
    window.addEventListener("scroll", () => closeLocationRowMenu(false), { passive: true });

    // Centralized Data & Reports events
    els.repSelectAllBtn.addEventListener("click", () => {
      if (!state.repOverview) return;
      const allIds = state.repOverview.datasets.map((d) => d.id);
      if (state.repSelectedDatasets.length === allIds.length) {
        state.repSelectedDatasets = ["complaints"];
      } else {
        state.repSelectedDatasets = allIds;
      }
      renderReportsDatasets();
      loadReportsPreview();
    });
    els.repDatasetsList.addEventListener("change", (e) => {
      const cb = e.target.closest("input[data-rep-dataset]");
      if (!cb) return;
      const id = cb.dataset.repDataset;
      if (cb.checked) {
        if (!state.repSelectedDatasets.includes(id)) {
          state.repSelectedDatasets.push(id);
        }
      } else {
        state.repSelectedDatasets = state.repSelectedDatasets.filter((x) => x !== id);
        if (state.repSelectedDatasets.length === 0) {
          state.repSelectedDatasets = [id];
          cb.checked = true;
          showToast("Select at least one dataset.", "error");
          return;
        }
      }
      renderReportsDatasets();
      loadReportsPreview();
    });
    [
      els.repScope,
      els.repDateFrom,
      els.repDateTo,
      els.repStatus,
      els.repPriority,
      els.repTeam,
      els.repStaff
    ].forEach((ctrl) => {
      ctrl.addEventListener("change", () => {
        els.repFilterFields.classList.toggle("hidden", els.repScope.value !== "filtered");
        loadReportsPreview();
      });
    });
    els.repRefreshPreviewBtn.addEventListener("click", loadReportsPreview);
    els.admExportCsvBtn.addEventListener("click", handleExportReports);

    // Notification bell, dropdown, and history pages
    els.notifBellBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleNotifDropdown();
    });
    els.notifDdMarkAllBtn.addEventListener("click", markAllNotificationsRead);
    els.stuNotifMarkAllBtn.addEventListener("click", markAllNotificationsRead);
    els.admNotifMarkAllBtn.addEventListener("click", markAllNotificationsRead);
    els.notifViewAllBtn.addEventListener("click", () => {
      closeNotifDropdown();
      if (!state.currentUser) return;
      if (state.currentUser.role === "admin") {
        switchAdminSection("notifications");
      } else {
        switchStudentSection("notifications");
      }
    });

    const handleNotifClick = async (e) => {
      const markBtn = e.target.closest("[data-notif-mark-read]");
      if (markBtn) {
        e.stopPropagation();
        await markNotificationRead(markBtn.dataset.notifMarkRead);
        return;
      }
      const itemEl = e.target.closest("[data-notif-id]");
      if (!itemEl) return;
      const notifId = itemEl.dataset.notifId;
      const complaintId = itemEl.dataset.complaintId || "";
      const isUnread = itemEl.dataset.unread === "true";
      if (isUnread) {
        await markNotificationRead(notifId);
      }
      closeNotifDropdown();
      if (complaintId) {
        await openComplaintModal(complaintId);
      } else if (itemEl.dataset.hasComplaintType === "true") {
        showToast("This complaint is no longer available (it may have been deleted).", "error");
      }
    };
    els.notifDdList.addEventListener("click", handleNotifClick);
    els.stuNotifList.addEventListener("click", handleNotifClick);
    els.admNotifList.addEventListener("click", handleNotifClick);

    const bindNotifFilterBar = (pillsEl, typeEl, prevEl, nextEl) => {
      pillsEl.addEventListener("click", (e) => {
        const pill = e.target.closest("[data-notif-filter]");
        if (!pill) return;
        state.notifPageFilter = pill.dataset.notifFilter || "all";
        state.notifPagination.page = 1;
        syncNotifFilterPills();
        loadNotificationsPage();
      });
      typeEl.addEventListener("change", () => {
        state.notifPageType = typeEl.value || "all";
        state.notifPagination.page = 1;
        loadNotificationsPage();
      });
      prevEl.addEventListener("click", () => {
        if (state.notifPagination.page > 1) {
          state.notifPagination.page -= 1;
          loadNotificationsPage();
        }
      });
      nextEl.addEventListener("click", () => {
        if (state.notifPagination.page < state.notifPagination.totalPages) {
          state.notifPagination.page += 1;
          loadNotificationsPage();
        }
      });
    };
    bindNotifFilterBar(
      els.stuNotifFilterPills,
      els.stuNotifTypeFilter,
      els.stuNotifPrevBtn,
      els.stuNotifNextBtn
    );
    bindNotifFilterBar(
      els.admNotifFilterPills,
      els.admNotifTypeFilter,
      els.admNotifPrevBtn,
      els.admNotifNextBtn
    );

    document.addEventListener("click", (e) => {
      if (
        els.notifDropdown &&
        !els.notifDropdown.classList.contains("hidden") &&
        !els.notifBellWrap.contains(e.target)
      ) {
        closeNotifDropdown();
      }
      if (!e.target.closest(".row-menu-wrap")) {
        document.querySelectorAll(".row-menu-dropdown:not(.hidden)").forEach((m) => {
          m.classList.add("hidden");
        });
      }
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && state.currentUser && !state.mustChangePassword) {
        pollUnreadNotifications();
      }
    });

    // Modal controls
    els.closeModalBtn.addEventListener("click", closeModal);
    els.cancelModalBtn.addEventListener("click", closeModal);
    els.complaintModal.addEventListener("click", (e) => {
      if (e.target === els.complaintModal) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!els.locFloatingMenu.classList.contains("hidden")) {
          closeLocationRowMenu(true);
        } else if (!els.deleteLocationModal.classList.contains("hidden")) {
          closeDeleteLocationModal();
        } else if (!els.notifDropdown.classList.contains("hidden")) {
          closeNotifDropdown();
        } else if (!els.qrPreviewModal.classList.contains("hidden")) {
          closeQrPreviewModal();
        } else if (!els.locationFormModal.classList.contains("hidden")) {
          closeLocationModal();
        } else if (!els.quickStaffModal.classList.contains("hidden")) {
          closeQuickStaffModal();
        } else if (!els.staffPerfModal.classList.contains("hidden")) {
          closeStaffPerfModal();
        } else if (!els.complaintModal.classList.contains("hidden")) {
          closeModal();
        } else if (
          els.adminSidebar.classList.contains("drawer-open") ||
          els.studentSidebar.classList.contains("drawer-open")
        ) {
          closeMobileSidebar();
        }
      }
    });
    els.adminUpdateForm.addEventListener("submit", handleAdminUpdateSubmit);
  }

  /* =========================================================
     API & SESSION HELPERS
     ========================================================= */
  function getStoredAdminToken() {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_KEY) || "";
    } catch {
      return "";
    }
  }

  function setStoredAdminToken(token) {
    try {
      if (token) {
        sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
      } else {
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  window.addEventListener("unhandledrejection", (event) => {
    if (event && event.reason && event.reason.name === "AbortError") {
      event.preventDefault();
    }
  });

  async function apiFetch(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = {
      ...(options.headers || {})
    };

    if (options.body && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    const adminToken = getStoredAdminToken();
    if (adminToken && !headers["X-Admin-Token"]) {
      headers["X-Admin-Token"] = adminToken;
    }

    if (method !== "GET" && method !== "HEAD" && state.csrfToken) {
      headers["X-CSRF-Token"] = state.csrfToken;
    }

    const timeoutMs = Number(options.timeoutMs) || 20000;
    const timeoutController = new AbortController();
    const callerSignal = options.signal;
    let timedOut = false;

    const onCallerAbort = () => timeoutController.abort();
    if (callerSignal) {
      if (callerSignal.aborted) {
        timeoutController.abort();
      } else {
        callerSignal.addEventListener("abort", onCallerAbort, { once: true });
      }
    }

    const timerId = setTimeout(() => {
      timedOut = true;
      timeoutController.abort();
    }, timeoutMs);

    let res;
    try {
      res = await fetch(url, {
        ...options,
        signal: timeoutController.signal,
        method,
        headers,
        credentials: "same-origin"
      });
    } catch (err) {
      if (callerSignal && callerSignal.aborted) {
        throw err;
      }
      return {
        ok: false,
        status: 0,
        data: {
          error: timedOut
            ? "Request timed out. Please try again."
            : "Network error or server unavailable. Please check your connection.",
          code: timedOut ? "TIMEOUT" : "NETWORK_ERROR"
        }
      };
    } finally {
      clearTimeout(timerId);
      if (callerSignal) {
        callerSignal.removeEventListener("abort", onCallerAbort);
      }
    }

    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }

    if (!res.ok && !data.error) {
      if (res.status === 429) {
        data.error = "Too many requests. Please wait a moment and try again.";
      } else if (res.status >= 500) {
        data.error = "Server error occurred. Please try again shortly.";
      } else if (res.status === 413) {
        data.error = "Request payload is too large.";
      } else {
        data.error = "Request could not be completed.";
      }
    }

    if (res.status === 401 && state.currentUser && !url.startsWith("/api/auth/")) {
      if (state.currentUser.role === "admin") {
        setStoredAdminToken("");
      }
      state.currentUser = null;
      state.csrfToken = "";
      state.mustChangePassword = false;
      state.registeredStudents = [];
      state.adminComplaints = [];
      showToast("Your session expired or was revoked. Please sign in again.", "error");
      await renderApp();
    }

    return { ok: res.ok, status: res.status, data };
  }

  function getRouteRole() {
    return window.location.pathname === "/admin" ? "admin" : "student";
  }

  async function restoreSession() {
    const routeRole = getRouteRole();
    try {
      if (routeRole === "admin" && !getStoredAdminToken()) {
        state.currentUser = null;
        state.csrfToken = "";
        state.mustChangePassword = false;
        return;
      }
      const { ok, data } = await apiFetch("/api/auth/session");
      if (ok && data.authenticated && data.user && data.user.role === routeRole) {
        state.currentUser = data.user;
        state.csrfToken = data.csrfToken || "";
        state.mustChangePassword = Boolean(data.mustChangePassword);
      } else {
        if (routeRole === "admin") {
          setStoredAdminToken("");
        }
        state.currentUser = null;
        state.csrfToken = "";
        state.mustChangePassword = false;
      }
    } catch {
      state.currentUser = null;
      state.csrfToken = "";
      state.mustChangePassword = false;
    }
  }

  /* =========================================================
     AUTHENTICATION HANDLERS
     ========================================================= */
  function switchAuthRole(role) {
    const normalizedRole = role === "admin" ? "admin" : "student";
    state.selectedAuthRole = normalizedRole;

    const loginEmailLabel = document.querySelector('label[for="loginEmail"]');

    if (normalizedRole === "admin") {
      els.studentModeToggle.classList.add("hidden");
      switchAuthForm("login");
      els.loginHeading.textContent = "Admin Sign In";
      els.loginSubtext.textContent = "Authorized campus maintenance staff sign in.";
      if (loginEmailLabel) loginEmailLabel.textContent = "Admin ID";
      els.loginEmail.type = "text";
      els.loginEmail.placeholder = "admin";
      els.forgotEmail.type = "text";
      els.forgotEmail.placeholder = "admin";
    } else {
      els.studentModeToggle.classList.remove("hidden");
      switchAuthForm("login");
      els.loginHeading.textContent = "Welcome Back";
      els.loginSubtext.textContent = "Sign in to your FIXORA student account to submit and track campus complaints.";
      if (loginEmailLabel) loginEmailLabel.textContent = "Email Address";
      els.loginEmail.type = "email";
      els.loginEmail.placeholder = "e.g. aarav@college.edu";
      els.forgotEmail.type = "email";
      els.forgotEmail.placeholder = "e.g. aarav@college.edu";
    }
  }

  function switchAuthForm(mode) {
    const effectiveMode =
      state.selectedAuthRole === "admin" && mode === "register" ? "login" : mode;
    els.btnShowLogin.classList.toggle("active", effectiveMode === "login");
    els.btnShowRegister.classList.toggle("active", effectiveMode === "register");
    els.loginForm.classList.toggle("hidden", effectiveMode !== "login");
    els.registerForm.classList.toggle("hidden", effectiveMode !== "register");
    els.forgotPasswordForm.classList.toggle("hidden", effectiveMode !== "forgot");
    els.resetPasswordForm.classList.toggle("hidden", effectiveMode !== "reset");
    if (effectiveMode !== "forgot") {
      els.devResetTokenBox.classList.add("hidden");
      els.devResetTokenBox.textContent = "";
    }
  }

  function setButtonLoading(btn, isLoading, loadingText) {
    if (!btn) return;
    if (isLoading) {
      btn.dataset.origText = btn.textContent;
      btn.textContent = loadingText;
      btn.disabled = true;
    } else {
      btn.textContent = btn.dataset.origText || btn.textContent;
      btn.disabled = false;
    }
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    const email = els.loginEmail.value.trim().toLowerCase();
    const password = els.loginPassword.value;
    const isAdmin = state.selectedAuthRole === "admin";
    const loginUrl = isAdmin ? "/api/auth/admin/login" : "/api/auth/student/login";

    if (!isAdmin) {
      setStoredAdminToken("");
    }

    setButtonLoading(els.loginSubmitBtn, true, "Signing in...");
    try {
      const { ok, data } = await apiFetch(loginUrl, {
        method: "POST",
        body: JSON.stringify({ email, password })
      });

      if (!ok) {
        showToast(data.error || "Invalid email or password.", "error");
        return;
      }

      if (data.user.role === "admin" && data.adminToken) {
        setStoredAdminToken(data.adminToken);
      } else {
        setStoredAdminToken("");
      }

      state.currentUser = data.user;
      state.csrfToken = data.csrfToken || "";
      state.mustChangePassword = Boolean(data.mustChangePassword);

      els.loginForm.reset();
      showToast(`Welcome, ${data.user.name}!`, "success");
      await renderApp();
    } finally {
      setButtonLoading(els.loginSubmitBtn, false);
    }
  }

  async function handleRegisterSubmit(e) {
    e.preventDefault();
    const fullName = els.regName.value.trim();
    const enrollmentNumber = els.regRollNo.value.trim();
    const course = els.regCourse.value.trim();
    const semester = els.regSemester.value.trim();
    const email = els.regEmail.value.trim().toLowerCase();
    const password = els.regPassword.value;
    const confirmPassword = els.regConfirmPassword.value;

    if (!/^\d{11}$/.test(enrollmentNumber)) {
      showToast("Enrollment Number must be exactly 11 digits (numbers only).", "error");
      return;
    }
    if (password !== confirmPassword) {
      showToast("Password and confirm password do not match.", "error");
      return;
    }

    setStoredAdminToken("");
    setButtonLoading(els.registerSubmitBtn, true, "Creating account...");
    try {
      const { ok, data } = await apiFetch("/api/auth/student/register", {
        method: "POST",
        body: JSON.stringify({
          fullName,
          enrollmentNumber,
          course,
          semester,
          email,
          password,
          confirmPassword
        })
      });

      if (!ok) {
        showToast(data.error || "Could not create account.", "error");
        return;
      }

      state.currentUser = data.user;
      state.csrfToken = data.csrfToken || "";
      state.mustChangePassword = false;

      els.registerForm.reset();
      showToast("Student account created! Welcome to FIXORA.", "success");
      await renderApp();
    } finally {
      setButtonLoading(els.registerSubmitBtn, false);
    }
  }

  async function handleForgotPasswordSubmit(e) {
    e.preventDefault();
    const email = els.forgotEmail.value.trim().toLowerCase();

    setButtonLoading(els.forgotSubmitBtn, true, "Requesting...");
    try {
      const { ok, data } = await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email, role: state.selectedAuthRole })
      });

      if (!ok) {
        showToast(data.error || "Could not process request.", "error");
        return;
      }

      showToast(data.message || "Reset instructions generated.", "success");

      if (data.devResetToken) {
        els.devResetTokenBox.innerHTML = `<strong>Development Reset Token:</strong><br/><code>${escapeHtml(data.devResetToken)}</code>`;
        els.devResetTokenBox.classList.remove("hidden");
        els.resetTokenInput.value = data.devResetToken;
      }
    } finally {
      setButtonLoading(els.forgotSubmitBtn, false);
    }
  }

  async function handleResetPasswordSubmit(e) {
    e.preventDefault();
    const token = els.resetTokenInput.value.trim();
    const newPassword = els.resetNewPassword.value;

    setButtonLoading(els.resetSubmitBtn, true, "Updating...");
    try {
      const { ok, data } = await apiFetch("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token, newPassword })
      });

      if (!ok) {
        showToast(data.error || "Password reset failed.", "error");
        return;
      }

      els.resetPasswordForm.reset();
      els.forgotPasswordForm.reset();
      showToast(data.message || "Password reset! Please sign in.", "success");
      switchAuthForm("login");
    } finally {
      setButtonLoading(els.resetSubmitBtn, false);
    }
  }

  async function handleForcePasswordSubmit(e) {
    e.preventDefault();
    const currentPassword = els.forceCurrentPassword.value;
    const newPassword = els.forceNewPassword.value;
    const confirmPassword = els.forceConfirmPassword.value;

    if (newPassword !== confirmPassword) {
      showToast("New password and confirmation do not match.", "error");
      return;
    }

    setButtonLoading(els.forcePasswordSubmitBtn, true, "Saving...");
    try {
      const { ok, data } = await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword })
      });

      if (!ok) {
        showToast(data.error || "Could not update password.", "error");
        return;
      }

      if (data.adminToken) {
        setStoredAdminToken(data.adminToken);
      }
      state.currentUser = data.user;
      state.csrfToken = data.csrfToken || state.csrfToken;
      state.mustChangePassword = false;
      els.forcePasswordForm.reset();
      stopNotifPolling();
    closeNotifDropdown();
    state.notifUnreadCount = 0;
    state.notifDropdownItems = [];
    state.notifPageItems = [];
    renderNotifBadges();
    els.forcePasswordModal.classList.add("hidden");
      showToast("Password updated successfully.", "success");
      await renderApp();
    } finally {
      setButtonLoading(els.forcePasswordSubmitBtn, false);
    }
  }

  async function handleLogout() {
    const logoutRole = state.currentUser ? state.currentUser.role : getRouteRole();
    if (state.currentUser) {
      await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    }
    setStoredAdminToken("");
    state.currentUser = null;
    state.csrfToken = "";
    state.mustChangePassword = false;
    state.registeredStudents = [];
    state.adminComplaints = [];
    state.studentComplaints = [];
    state.studentRecentComplaints = [];
    stopNotifPolling();
    closeNotifDropdown();
    state.notifUnreadCount = 0;
    state.notifDropdownItems = [];
    state.notifPageItems = [];
    renderNotifBadges();
    els.forcePasswordModal.classList.add("hidden");
    closeModal();
    closeMobileSidebar();
    const targetUrl = logoutRole === "admin" ? "/admin" : "/student";
    if (window.location.pathname !== targetUrl) {
      window.history.replaceState({}, "", targetUrl);
    }
    switchAuthRole(logoutRole);
    showToast("You have been logged out.");
    await renderApp();
  }

  /* =========================================================
     MAIN VIEW ROUTER
     ========================================================= */
  async function checkIncomingQrToken() {
    const params = new URLSearchParams(window.location.search);
    const urlToken = (params.get("location") || "").trim();
    const savedToken = sessionStorage.getItem(QR_TOKEN_KEY) || "";
    const tokenToValidate = urlToken || savedToken;
    if (!tokenToValidate) return;

    try {
      const res = await fetch(
        `/api/locations/validate?token=${encodeURIComponent(tokenToValidate)}`
      );
      const data = await res.json();
      if (!res.ok || !data.valid) {
        sessionStorage.removeItem(QR_TOKEN_KEY);
        state.pendingQrToken = "";
        state.pendingQrLocation = null;
        if (urlToken) {
          state.qrInvalidError =
            data.error ||
            "This location QR code is invalid or no longer active. Please contact college administration.";
        }
        return;
      }

      sessionStorage.setItem(QR_TOKEN_KEY, tokenToValidate);
      state.pendingQrToken = tokenToValidate;
      state.pendingQrLocation = data.location;
      state.qrInvalidError = "";
    } catch {
      if (urlToken) {
        state.qrInvalidError =
          "Unable to verify location QR code right now. Please try again or contact college administration.";
      }
    }
  }

  async function renderApp() {
    const user = state.currentUser;

    if (state.qrInvalidError && (!user || user.role === "student")) {
      stopNotifPolling();
      document.body.classList.remove("admin-erp-mode", "admin-panel-active", "adm-sidebar-collapsed", "adm-drawer-open");
      els.adminSidebar.classList.add("hidden");
      els.studentSidebar.classList.add("hidden");
      els.admSidebarBackdrop.classList.add("hidden");
      els.appHeader.classList.add("hidden");
      els.studentView.classList.add("hidden");
      els.adminView.classList.add("hidden");
      els.authView.classList.add("hidden");
      stopNotifPolling();
    closeNotifDropdown();
    state.notifUnreadCount = 0;
    state.notifDropdownItems = [];
    state.notifPageItems = [];
    renderNotifBadges();
    els.forcePasswordModal.classList.add("hidden");
      els.qrInvalidMessage.textContent = state.qrInvalidError;
      els.qrInvalidView.classList.remove("hidden");
      return;
    }

    els.qrInvalidView.classList.add("hidden");

    if (!user) {
      stopNotifPolling();
      document.body.classList.remove("admin-erp-mode", "admin-panel-active", "adm-sidebar-collapsed", "adm-drawer-open");
      els.adminSidebar.classList.add("hidden");
      els.studentSidebar.classList.add("hidden");
      els.admSidebarBackdrop.classList.add("hidden");
      els.appHeader.classList.add("hidden");
      els.studentView.classList.add("hidden");
      els.adminView.classList.add("hidden");
      stopNotifPolling();
    closeNotifDropdown();
    state.notifUnreadCount = 0;
    state.notifDropdownItems = [];
    state.notifPageItems = [];
    renderNotifBadges();
    els.forcePasswordModal.classList.add("hidden");
      els.authView.classList.remove("hidden");

      if (state.pendingQrLocation) {
        els.authQrBanner.innerHTML = `<strong>QR Location Detected:</strong> ${escapeHtml(state.pendingQrLocation.displayLabel)}<br/>Please sign in or register as a student to report this issue.`;
        els.authQrBanner.classList.remove("hidden");
      } else {
        els.authQrBanner.classList.add("hidden");
      }
      return;
    }

    els.authQrBanner.classList.add("hidden");
    els.authView.classList.add("hidden");
    els.appHeader.classList.remove("hidden");
    updateHeaderUserInfo(user);

    if (state.mustChangePassword) {
      stopNotifPolling();
      document.body.classList.remove("admin-erp-mode", "admin-panel-active", "adm-sidebar-collapsed", "adm-drawer-open");
      els.adminSidebar.classList.add("hidden");
      els.studentSidebar.classList.add("hidden");
      els.admSidebarBackdrop.classList.add("hidden");
      els.studentView.classList.add("hidden");
      els.adminView.classList.add("hidden");
      els.forcePasswordModal.classList.remove("hidden");
      return;
    }

    stopNotifPolling();
    closeNotifDropdown();
    state.notifUnreadCount = 0;
    state.notifDropdownItems = [];
    state.notifPageItems = [];
    renderNotifBadges();
    els.forcePasswordModal.classList.add("hidden");
    document.body.classList.add("admin-erp-mode");
    els.headerBrand.classList.add("hidden");
    els.admMobileMenuBtn.classList.remove("hidden");
    els.admHeaderSectionTitle.classList.remove("hidden");

    if (user.role === "admin") {
      document.body.classList.add("admin-panel-active");
      els.studentSidebar.classList.add("hidden");
      els.studentView.classList.add("hidden");
      els.adminSidebar.classList.remove("hidden");
      els.adminView.classList.remove("hidden");
      switchAdminSection("dashboard");
      await loadAdminData();
      renderAdminDashboard();
      renderAdminSettings();
      await loadDropdownNotifications();
      startNotifPolling();
    } else {
      document.body.classList.remove("admin-panel-active");
      els.adminSidebar.classList.add("hidden");
      els.adminView.classList.add("hidden");
      els.studentSidebar.classList.remove("hidden");
      els.studentView.classList.remove("hidden");
      renderStudentProfile();
      await refreshStudentWorkspace();
      await loadDropdownNotifications();
      startNotifPolling();

      if (state.pendingQrLocation) {
        applyQrLocationToForm();
        switchStudentSection("submit");
      } else {
        clearQrLocationFromForm();
        switchStudentSection("dashboard");
      }
    }
  }

  function applyQrLocationToForm() {
    if (!state.pendingQrLocation) return;
    els.cmpLocation.value = state.pendingQrLocation.displayLabel;
    els.cmpLocation.readOnly = true;
    els.qrLocationBanner.innerHTML = `<strong>QR Verified Location:</strong> ${escapeHtml(state.pendingQrLocation.displayLabel)} (Locked from scanned QR code)`;
    els.qrLocationBanner.classList.remove("hidden");
  }

  function clearQrLocationFromForm() {
    els.cmpLocation.readOnly = false;
    els.qrLocationBanner.classList.add("hidden");
    els.qrLocationBanner.textContent = "";
  }

  function updateHeaderUserInfo(user) {
    els.headerUserName.textContent = user.name;
    els.headerUserMeta.textContent = user.rollNo
      ? `${user.rollNo} • ${user.department}`
      : user.department || user.email;

    els.headerRoleBadge.textContent = user.role === "admin" ? "Admin" : "Student";
    els.headerRoleBadge.classList.toggle("admin", user.role === "admin");
  }

  /* =========================================================
     SIDEBAR DRAWER HELPERS
     ========================================================= */
  function openMobileSidebar() {
    const activeSidebar =
      state.currentUser && state.currentUser.role === "admin"
        ? els.adminSidebar
        : els.studentSidebar;
    activeSidebar.classList.add("drawer-open");
    els.admSidebarBackdrop.classList.remove("hidden");
    document.body.classList.add("adm-drawer-open");
    els.admMobileMenuBtn.setAttribute("aria-expanded", "true");
  }

  function closeMobileSidebar() {
    els.adminSidebar.classList.remove("drawer-open");
    els.studentSidebar.classList.remove("drawer-open");
    els.admSidebarBackdrop.classList.add("hidden");
    document.body.classList.remove("adm-drawer-open");
    els.admMobileMenuBtn.setAttribute("aria-expanded", "false");
  }

  /* =========================================================
     STUDENT ERP PANEL
     ========================================================= */
  const STUDENT_SECTION_META = {
    dashboard: {
      title: "Dashboard",
      sub: "Your campus maintenance summary, recent complaints, and status updates."
    },
    complaints: {
      title: "My Complaints",
      sub: "Search, filter, and track every maintenance request you have submitted."
    },
    submit: {
      title: "Submit Complaint",
      sub: "Report a new campus facility or infrastructure issue."
    },
    heroes: {
      title: "Campus Heroes",
      sub: "Recognizing top-performing campus maintenance staff."
    },
    profile: {
      title: "My Profile",
      sub: "View your verified student details and update your course or semester."
    },
    reports: {
      title: "Data & Reports",
      sub: "Centralized CSV & ZIP export center for verified PostgreSQL records."
    },
    settings: {
      title: "Account Settings",
      sub: "Manage your student account password and session security."
    },
    notifications: {
      title: "Notifications",
      sub: "Updates on your submitted complaints, remarks, and assignments."
    }
  };

  function switchStudentSection(section) {
    const user = state.currentUser;
    const meta = STUDENT_SECTION_META[section] || STUDENT_SECTION_META.dashboard;
    els.admHeaderSectionTitle.textContent = meta.title;
    els.studentWelcome.textContent =
      section === "dashboard" && user
        ? `Welcome, ${user.name.split(" ")[0]}!`
        : meta.title;
    els.stuPageSub.textContent = meta.sub;

    document.querySelectorAll("[data-stu-nav]").forEach((btn) => {
      const isActive = btn.dataset.stuNav === section;
      btn.classList.toggle("active", isActive);
      if (isActive) {
        btn.setAttribute("aria-current", "page");
      } else {
        btn.removeAttribute("aria-current");
      }
    });

    els.stuDashboardSection.classList.toggle("hidden", section !== "dashboard");
    els.stuComplaintsSection.classList.toggle("hidden", section !== "complaints");
    els.stuSubmitSection.classList.toggle("hidden", section !== "submit");
    els.stuHeroesSection.classList.toggle("hidden", section !== "heroes");
    els.stuProfileSection.classList.toggle("hidden", section !== "profile");
    els.stuSettingsSection.classList.toggle("hidden", section !== "settings");
    els.stuSecNotifications.classList.toggle("hidden", section !== "notifications");

    if (section === "heroes") {
      loadStudentCampusHeroes();
    } else if (section === "notifications") {
      state.notifPagination.page = 1;
      syncNotifFilterPills();
      loadNotificationsPage();
    }

    closeMobileSidebar();
    window.scrollTo(0, 0);
  }

  async function loadStudentCampusHeroes() {
    if (state.campusHeroes.allTime.length > 0 && Date.now() - state.campusHeroesLoadedAt < 20000) {
      renderStudentCampusHeroes();
      return;
    }
    const { ok, data } = await apiFetch("/api/student/campus-heroes");
    if (!ok) {
      showToast(data.error || "Unable to load Campus Heroes.", "error");
      return;
    }
    state.campusHeroes = {
      allTime: Array.isArray(data.allTime) ? data.allTime : [],
      monthlyTop: Array.isArray(data.monthlyTop) ? data.monthlyTop : []
    };
    state.campusHeroesLoadedAt = Date.now();
    renderStudentCampusHeroes();
  }

  function renderStudentCampusHeroes() {
    const { allTime, monthlyTop } = state.campusHeroes;
    els.stuHeroesPodium.innerHTML = buildPodiumHtml(allTime.slice(0, 3), "totalPoints");

    if (monthlyTop.length === 0) {
      els.stuHeroesMonthlyList.innerHTML =
        '<div class="empty-state">No monthly performance data yet.</div>';
    } else {
      els.stuHeroesMonthlyList.innerHTML = monthlyTop
        .map(
          (m) => `
          <div class="stu-mini-item">
            <div class="stu-mini-item-main">
              <strong>#${m.rank} • ${escapeHtml(m.fullName)}</strong>
              <span>${escapeHtml(m.team)} • ${m.resolvedCount} resolved</span>
            </div>
            <span class="badge badge-progress">${m.monthPoints} pts</span>
          </div>`
        )
        .join("");
    }

    if (allTime.length === 0) {
      els.stuHeroesTableBody.innerHTML = "";
      els.stuHeroesEmpty.classList.remove("hidden");
    } else {
      els.stuHeroesEmpty.classList.add("hidden");
      els.stuHeroesTableBody.innerHTML = allTime
        .map(
          (s) => `
          <tr>
            <td><span class="rank-pill ${s.rank <= 3 ? `rank-pill-${s.rank}` : ""}">#${s.rank}</span></td>
            <td><strong>${escapeHtml(s.fullName)}</strong></td>
            <td>${escapeHtml(s.team)}</td>
            <td>${s.resolvedCount}</td>
            <td><strong>${s.totalPoints}</strong></td>
          </tr>`
        )
        .join("");
    }
  }

  async function refreshStudentWorkspace() {
    await Promise.all([loadStudentDashboardOverview(), loadStudentComplaints()]);
  }

  async function loadStudentDashboardOverview() {
    const { ok, data } = await apiFetch("/api/student/complaints?limit=10&sort=newest");
    if (!ok) return;

    state.studentStats = data.stats || { total: 0, pending: 0, inProgress: 0, resolved: 0 };
    state.studentRecentComplaints = Array.isArray(data.complaints) ? data.complaints : [];
    renderStudentDashboard();
  }

  async function loadStudentComplaints() {
    if (studentListAbort) {
      studentListAbort.abort();
    }
    studentListAbort = new AbortController();
    const { signal } = studentListAbort;

    if (state.studentComplaints.length === 0) {
      els.stuComplaintsState.textContent = "Loading complaints...";
      els.stuComplaintsState.classList.remove("hidden");
    }
    els.stuPaginationWrap.classList.add("hidden");

    const params = new URLSearchParams({
      search: els.stuSearchInput.value.trim(),
      status: els.stuFilterStatus.value,
      category: els.stuFilterCategory.value,
      priority: els.stuFilterPriority.value,
      sort: els.stuSortOrder.value,
      page: String(state.studentPagination.page),
      limit: String(state.studentPagination.limit)
    });

    try {
      const { ok, data } = await apiFetch(`/api/student/complaints?${params.toString()}`, { signal });
      if (signal.aborted) return;
      if (!ok) {
        els.stuComplaintsState.textContent =
          data.error || "Unable to load complaints. Please try again.";
        els.stuComplaintsState.classList.remove("hidden");
        return;
      }

      state.studentComplaints = Array.isArray(data.complaints) ? data.complaints : [];
      state.studentStats = data.stats || state.studentStats;
      state.studentPagination = data.pagination || state.studentPagination;

      renderStudentComplaints();
    } catch (err) {
      if (err && err.name === "AbortError") return;
      els.stuComplaintsState.textContent = "Unable to load complaints. Please try again.";
      els.stuComplaintsState.classList.remove("hidden");
    }
  }

  function renderStudentDashboard() {
    const user = state.currentUser;
    if (!user) return;

    els.stuStripName.textContent = user.name || "-";
    els.stuStripRoll.textContent = user.rollNo || "-";
    els.stuStripCourse.textContent = user.department || `${user.course} - ${user.semester}`;
    els.stuStripEmail.textContent = user.email || "-";

    const s = state.studentStats;
    els.stuStatTotal.textContent = s.total;
    els.stuStatPending.textContent = s.pending;
    els.stuStatProgress.textContent = s.inProgress;
    els.stuStatResolved.textContent = s.resolved;
    els.stuNavComplaintsCount.textContent = s.total;

    const recent = state.studentRecentComplaints.slice(0, 4);
    if (recent.length === 0) {
      els.stuRecentList.innerHTML =
        '<div class="empty-state">No complaints submitted yet. Click <strong>+ Submit Complaint</strong> to report an issue.</div>';
    } else {
      els.stuRecentList.innerHTML = recent
        .map(
          (c) => `
          <div class="stu-mini-item">
            <div class="stu-mini-item-main">
              <strong>#${escapeHtml(c.id)} • ${escapeHtml(c.title)}</strong>
              <span>${escapeHtml(c.category)} • ${formatDate(c.createdAt)}</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
              <span class="badge ${getStatusBadgeClass(c.status)}">${escapeHtml(c.status)}</span>
              <button class="btn btn-soft btn-sm" type="button" data-view-id="${escapeHtml(c.id)}">Details</button>
            </div>
          </div>`
        )
        .join("");

      els.stuRecentList.querySelectorAll("[data-view-id]").forEach((btn) => {
        btn.addEventListener("click", () => openComplaintModal(btn.dataset.viewId));
      });
    }

    const updates = state.studentRecentComplaints
      .filter((c) => c.adminRemark || c.status !== "Pending" || (c.assignedTo && c.assignedTo !== "Unassigned"))
      .slice(0, 4);

    if (updates.length === 0) {
      els.stuUpdatesList.innerHTML =
        '<div class="empty-state">No maintenance updates yet. Updates from administration will appear here.</div>';
    } else {
      els.stuUpdatesList.innerHTML = updates
        .map(
          (c) => `
          <div class="stu-mini-item">
            <div class="stu-mini-item-main">
              <strong>#${escapeHtml(c.id)} • ${escapeHtml(c.status)} (${escapeHtml(c.assignedTo || "Unassigned")})</strong>
              <span>${escapeHtml(c.adminRemark || "Assigned for maintenance review.")} • ${formatDate(c.updatedAt)}</span>
            </div>
            <button class="btn btn-outline btn-sm" type="button" data-view-id="${escapeHtml(c.id)}">Track</button>
          </div>`
        )
        .join("");

      els.stuUpdatesList.querySelectorAll("[data-view-id]").forEach((btn) => {
        btn.addEventListener("click", () => openComplaintModal(btn.dataset.viewId));
      });
    }
  }

  function renderStudentComplaints() {
    const list = state.studentComplaints;
    if (list.length === 0) {
      els.stuComplaintsList.innerHTML = "";
      els.stuComplaintsState.innerHTML =
        state.studentStats.total === 0
          ? 'You have not submitted any complaints yet. Click <strong>"+ Submit Complaint"</strong> to report an issue.'
          : "No complaints match your current search or filters.";
      els.stuComplaintsState.classList.remove("hidden");
      els.stuPaginationWrap.classList.add("hidden");
      return;
    }

    els.stuComplaintsState.classList.add("hidden");
    els.stuComplaintsList.innerHTML = list.map((c) => buildStudentComplaintCard(c)).join("");
    els.stuComplaintsList.querySelectorAll("[data-view-id]").forEach((btn) => {
      btn.addEventListener("click", () => openComplaintModal(btn.dataset.viewId));
    });

    const p = state.studentPagination;
    if (p.totalPages > 1) {
      els.stuPageInfo.textContent = `Page ${p.page} of ${p.totalPages} (${p.total} total)`;
      els.stuPrevPageBtn.disabled = p.page <= 1;
      els.stuNextPageBtn.disabled = p.page >= p.totalPages;
      els.stuPaginationWrap.classList.remove("hidden");
    } else {
      els.stuPaginationWrap.classList.add("hidden");
    }
  }

  function buildStudentComplaintCard(c) {
    const remarkHtml = c.adminRemark
      ? `<div class="card-remark">
           <strong>Admin Remark (${escapeHtml(c.assignedTo || "Unassigned")}):</strong> ${escapeHtml(c.adminRemark)}
         </div>`
      : `<div class="card-remark">
           <strong>Assigned Team:</strong> ${escapeHtml(c.assignedTo || "Unassigned")}
         </div>`;

    return `
      <article class="complaint-card">
        <div class="complaint-card-top">
          <span class="complaint-id">#${escapeHtml(c.id)}</span>
          <div style="display:flex; gap:6px; align-items:center;">
            <span class="badge ${getPriorityBadgeClass(c.priority)}">${escapeHtml(c.priority)}</span>
            <span class="badge ${getStatusBadgeClass(c.status)}">${escapeHtml(c.status)}</span>
          </div>
        </div>

        <h3 class="complaint-title">${escapeHtml(c.title)}</h3>

        <div class="complaint-meta">
          <span><strong>Category:</strong> ${escapeHtml(c.category)}</span>
          <span><strong>Location:</strong> ${escapeHtml(c.location)}</span>
        </div>

        ${buildStepperHtml(c.status)}
        ${remarkHtml}

        <div class="complaint-card-foot">
          <span>Submitted ${formatDate(c.createdAt)}</span>
          <button class="btn btn-soft btn-sm" type="button" data-view-id="${escapeHtml(c.id)}">
            View Details
          </button>
        </div>
      </article>
    `;
  }

  function handlePhotoUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      showToast("Please choose a JPEG, PNG, or WebP image file.", "error");
      clearUploadedPhoto();
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast("Image file must be under 5 MB.", "error");
      clearUploadedPhoto();
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const maxWidth = 720;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
        if (dataUrl.length > 650000) {
          showToast("Compressed photo is still too large. Please choose a smaller image.", "error");
          clearUploadedPhoto();
          return;
        }

        state.uploadedPhotoData = dataUrl;
        els.cmpPhotoPreview.src = dataUrl;
        els.cmpPhotoPreviewWrap.classList.remove("hidden");
        els.clearPhotoBtn.classList.remove("hidden");
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  }

  function clearUploadedPhoto() {
    state.uploadedPhotoData = "";
    els.cmpPhoto.value = "";
    els.cmpPhotoPreview.src = "";
    els.cmpPhotoPreviewWrap.classList.add("hidden");
    els.clearPhotoBtn.classList.add("hidden");
  }

  async function handleComplaintSubmit(e) {
    e.preventDefault();
    const category = els.cmpCategory.value;
    const priority = els.cmpPriority.value;
    const location = els.cmpLocation.value.trim();
    const title = els.cmpTitle.value.trim();
    const description = els.cmpDescription.value.trim();

    if (location.length < 3) {
      showToast("Exact location must be at least 3 characters.", "error");
      return;
    }
    if (title.length < 5 || title.length > 120) {
      showToast("Complaint title must be between 5 and 120 characters.", "error");
      return;
    }
    if (description.length < 10 || description.length > 2000) {
      showToast("Detailed description must be between 10 and 2000 characters.", "error");
      return;
    }

    setButtonLoading(els.cmpSubmitBtn, true, "Submitting...");
    try {
      const { ok, data } = await apiFetch("/api/student/complaints", {
        method: "POST",
        body: JSON.stringify({
          category,
          priority,
          location,
          qrToken: state.pendingQrToken || "",
          title,
          description,
          photoData: state.uploadedPhotoData
        })
      });

      if (!ok) {
        showToast(data.error || "Failed to submit complaint.", "error");
        return;
      }

      state.pendingQrToken = "";
      state.pendingQrLocation = null;
      sessionStorage.removeItem(QR_TOKEN_KEY);
      if (window.location.pathname === "/report") {
        window.history.replaceState({}, "", "/student");
      }
      clearQrLocationFromForm();

      els.complaintForm.reset();
      clearUploadedPhoto();
      state.studentPagination.page = 1;
      await refreshStudentWorkspace();
      await loadDropdownNotifications();
      switchStudentSection("complaints");
      showToast(`Complaint #${data.complaint.id} submitted successfully!`, "success");
    } finally {
      setButtonLoading(els.cmpSubmitBtn, false);
    }
  }

  function renderStudentProfile() {
    const user = state.currentUser;
    if (!user || user.role !== "student") return;
    els.stuProfRoll.textContent = user.rollNo || "-";
    els.stuProfEmail.textContent = user.email || "-";
    els.stuProfCreated.textContent = user.createdAt ? formatDate(user.createdAt) : "-";
    els.stuProfNameInput.value = user.name || "";
    els.stuProfCourseInput.value = user.course || "";
    els.stuProfSemesterInput.value = user.semester || "";
  }

  async function handleStudentProfileSubmit(e) {
    e.preventDefault();
    const name = els.stuProfNameInput.value.trim();
    const course = els.stuProfCourseInput.value.trim();
    const semester = els.stuProfSemesterInput.value.trim();

    if (name.length < 2 || course.length < 2 || semester.length < 1) {
      showToast("Please complete name, course, and semester.", "error");
      return;
    }

    setButtonLoading(els.stuProfSaveBtn, true, "Saving...");
    try {
      const { ok, data } = await apiFetch("/api/student/profile", {
        method: "PATCH",
        body: JSON.stringify({ name, course, semester })
      });

      if (!ok) {
        showToast(data.error || "Failed to update profile.", "error");
        return;
      }

      state.currentUser = data.profile;
      updateHeaderUserInfo(state.currentUser);
      renderStudentProfile();
      renderStudentDashboard();
      showToast("Profile updated successfully.", "success");
    } finally {
      setButtonLoading(els.stuProfSaveBtn, false);
    }
  }

  async function handleStudentSettingsPasswordSubmit(e) {
    e.preventDefault();
    const currentPassword = els.stuSetCurrentPw.value;
    const newPassword = els.stuSetNewPw.value;
    const confirmPassword = els.stuSetConfirmPw.value;

    if (newPassword !== confirmPassword) {
      showToast("New password and confirmation do not match.", "error");
      return;
    }

    setButtonLoading(els.stuSetPwSubmitBtn, true, "Updating...");
    try {
      const { ok, data } = await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword })
      });

      if (!ok) {
        showToast(data.error || "Could not update password.", "error");
        return;
      }

      state.currentUser = data.user || state.currentUser;
      state.csrfToken = data.csrfToken || state.csrfToken;
      els.stuSettingsPasswordForm.reset();
      showToast("Password updated successfully.", "success");
    } finally {
      setButtonLoading(els.stuSetPwSubmitBtn, false);
    }
  }

  /* =========================================================
     ADMIN ERP PANEL
     ========================================================= */
  const ADMIN_SECTION_META = {
    dashboard: {
      title: "Dashboard",
      sub: "Campus maintenance overview, category distribution, and recent requests."
    },
    complaints: {
      title: "Complaints",
      sub: "Manage, review and assign campus maintenance complaints."
    },
    students: {
      title: "Registered Students",
      sub: "View registered student profiles, enrollment numbers, and filed complaints."
    },
    teams: {
      title: "Maintenance Teams",
      sub: "Monitor active workload and resolution progress across campus teams."
    },
    staff: {
      title: "Maintenance Staff",
      sub: "Register technicians, manage active status, and inspect individual performance."
    },
    leaderboard: {
      title: "Leaderboard",
      sub: "Track maintenance staff points, monthly rankings, and top performers."
    },
    locations: {
      title: "QR Code Management",
      sub: "Register campus locations, generate permanent QR labels, and monitor QR reports."
    },
    reports: {
      title: "Data & Reports",
      sub: "Centralized CSV & ZIP export center for verified PostgreSQL records."
    },
    settings: {
      title: "Settings",
      sub: "Administrator profile details, password security, and system status."
    },
    notifications: {
      title: "Notifications",
      sub: "Alerts for newly submitted student and QR campus complaints."
    }
  };

  async function loadAdminData() {
    const [studentsRes, complaintsRes, staffRes, lbRes, locRes] = await Promise.all([
      apiFetch("/api/admin/students"),
      apiFetch("/api/admin/complaints"),
      apiFetch("/api/admin/staff"),
      apiFetch(`/api/admin/leaderboard?period=${encodeURIComponent(state.adminLeaderboardPeriod)}`),
      apiFetch("/api/admin/locations")
    ]);

    state.registeredStudents =
      studentsRes.ok && Array.isArray(studentsRes.data.students)
        ? studentsRes.data.students
        : [];
    state.adminComplaints =
      complaintsRes.ok && Array.isArray(complaintsRes.data.complaints)
        ? complaintsRes.data.complaints
        : [];
    state.adminStaff =
      staffRes.ok && Array.isArray(staffRes.data.staff) ? staffRes.data.staff : [];
    state.adminLeaderboard =
      lbRes.ok && Array.isArray(lbRes.data.leaderboard) ? lbRes.data.leaderboard : [];
    state.adminPerfSummary = lbRes.ok && lbRes.data.summary ? lbRes.data.summary : null;
    state.adminLocations =
      locRes.ok && Array.isArray(locRes.data.locations) ? locRes.data.locations : [];
    state.adminLocationsSummary =
      locRes.ok && locRes.data.summary
        ? locRes.data.summary
        : { totalLocations: 0, activeQrCodes: 0, totalQrComplaints: 0 };
  }

  function switchAdminSection(section) {
    const meta = ADMIN_SECTION_META[section] || ADMIN_SECTION_META.dashboard;
    els.admPageTitle.textContent = meta.title;
    els.admPageSub.textContent = meta.sub;
    els.admHeaderSectionTitle.textContent = meta.title;

    document.querySelectorAll("[data-adm-nav]").forEach((btn) => {
      const isActive = btn.dataset.admNav === section;
      btn.classList.toggle("active", isActive);
      if (isActive) {
        btn.setAttribute("aria-current", "page");
      } else {
        btn.removeAttribute("aria-current");
      }
    });

    const isDashboard = section === "dashboard";
    els.admKpiSection.classList.toggle("hidden", !isDashboard);
    els.admPerfOverviewSection.classList.toggle("hidden", !isDashboard);
    els.admAnalyticsCard.classList.toggle("hidden", !isDashboard);
    els.admRecentSection.classList.toggle("hidden", !isDashboard);

    els.admTableCard.classList.toggle("hidden", section !== "complaints");
    els.admStudentsSection.classList.toggle("hidden", section !== "students");
    els.admTeamsSection.classList.toggle("hidden", section !== "teams");
    els.admStaffSection.classList.toggle("hidden", section !== "staff");
    els.admLeaderboardSection.classList.toggle("hidden", section !== "leaderboard");
    els.admLocationsSection.classList.toggle("hidden", section !== "locations");
    els.admSettingsSection.classList.toggle("hidden", section !== "settings");
    els.admSecReports.classList.toggle("hidden", section !== "reports");
    els.admSecNotifications.classList.toggle("hidden", section !== "notifications");

    if (section === "reports") {
      loadReportsOverview();
    } else if (section === "notifications") {
      state.notifPagination.page = 1;
      syncNotifFilterPills();
      loadNotificationsPage();
    }

    closeMobileSidebar();
    window.scrollTo(0, 0);
  }

  function renderAdminDashboard() {
    const complaints = state.adminComplaints;
    const students = state.registeredStudents;
    const total = complaints.length;
    const pending = complaints.filter((c) => c.status === "Pending").length;
    const progress = complaints.filter((c) => c.status === "In Progress").length;
    const resolved = complaints.filter((c) => c.status === "Resolved").length;
    const rate = total > 0 ? Math.round((resolved / total) * 100) : 0;

    els.admStatTotal.textContent = total;
    els.admStatPending.textContent = pending;
    els.admStatProgress.textContent = progress;
    els.admStatResolved.textContent = resolved;
    els.admResolutionRate.textContent = `${rate}%`;
    els.admStudentsCount.textContent = students.length;

    const sum = state.adminPerfSummary;
    els.admPerfActiveStaff.textContent = sum ? sum.totalActiveStaff : 0;
    els.admPerfTotalPoints.textContent = sum ? sum.totalPointsAwarded : 0;
    els.admPerfMonthResolved.textContent = sum ? sum.resolvedThisMonth : 0;
    els.admPerfTopName.textContent =
      sum && sum.topPerformer
        ? `${sum.topPerformer.fullName} (${sum.topPerformer.points} pts)`
        : "No awards yet";

    populateAdminLocationFilters();
    renderCategoryChart(complaints);
    renderAdminRecentComplaints(complaints);
    renderAdminTable();
    renderAdminStudents();
    renderAdminTeams(complaints);
    renderAdminStaff();
    renderAdminLeaderboard();
    renderAdminLocations();
  }

  function renderAdminRecentComplaints(complaints) {
    const recent = [...complaints]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 5);

    if (recent.length === 0) {
      els.admRecentBody.innerHTML = "";
      els.admRecentEmpty.classList.remove("hidden");
      return;
    }

    els.admRecentEmpty.classList.add("hidden");
    els.admRecentBody.innerHTML = recent
      .map(
        (c) => `
        <tr>
          <td><span class="complaint-id">#${escapeHtml(c.id)}</span></td>
          <td>
            <span class="table-title">${escapeHtml(c.title)}</span>
            <span class="table-sub">${escapeHtml(c.location)}</span>
          </td>
          <td>
            <span class="table-title">${escapeHtml(c.studentName)}</span>
            <span class="table-sub">${escapeHtml(c.rollNo)}</span>
          </td>
          <td><span class="badge ${getPriorityBadgeClass(c.priority)}">${escapeHtml(c.priority)}</span></td>
          <td><span class="badge ${getStatusBadgeClass(c.status)}">${escapeHtml(c.status)}</span></td>
          <td>
            <button class="btn btn-soft btn-sm" type="button" data-recent-manage-id="${escapeHtml(c.id)}">
              Manage
            </button>
          </td>
        </tr>
      `
      )
      .join("");

    els.admRecentBody.querySelectorAll("[data-recent-manage-id]").forEach((btn) => {
      btn.addEventListener("click", () => openComplaintModal(btn.dataset.recentManageId));
    });
  }

  function renderAdminSettings() {
    const user = state.currentUser;
    if (!user || user.role !== "admin") return;
    els.admSetName.textContent = user.name || "-";
    els.admSetEmail.textContent = user.email || "-";
    els.admSetRole.textContent = "Administrator";
    els.admSetDept.textContent = user.department || "Administration";
    els.admSetDesignation.textContent = user.designation || "Campus Maintenance Admin";
  }

  async function handleAdminSettingsPasswordSubmit(e) {
    e.preventDefault();
    const currentPassword = els.admSetCurrentPw.value;
    const newPassword = els.admSetNewPw.value;
    const confirmPassword = els.admSetConfirmPw.value;

    if (newPassword !== confirmPassword) {
      showToast("New password and confirmation do not match.", "error");
      return;
    }

    setButtonLoading(els.admSetPwSubmitBtn, true, "Updating...");
    try {
      const { ok, data } = await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword })
      });

      if (!ok) {
        showToast(data.error || "Could not update password.", "error");
        return;
      }

      if (data.adminToken) {
        setStoredAdminToken(data.adminToken);
      }
      state.currentUser = data.user || state.currentUser;
      state.csrfToken = data.csrfToken || state.csrfToken;
      els.admSettingsPasswordForm.reset();
      showToast("Admin password updated successfully.", "success");
    } finally {
      setButtonLoading(els.admSetPwSubmitBtn, false);
    }
  }

  function renderCategoryChart(complaints) {
    const counts = {};
    COMPLAINT_CATEGORIES.forEach((cat) => {
      counts[cat] = 0;
    });
    complaints.forEach((c) => {
      counts[c.category] = (counts[c.category] || 0) + 1;
    });

    const maxCount = Math.max(1, ...Object.values(counts));

    els.categoryChart.innerHTML = Object.entries(counts)
      .map(([cat, count]) => {
        const pct = Math.round((count / maxCount) * 100);
        return `
          <div class="chart-row">
            <div class="chart-label">
              <span>${escapeHtml(cat)}</span>
              <span>${count}</span>
            </div>
            <div class="chart-track">
              <div class="chart-fill" style="width: ${pct}%"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderAdminTable() {
    const search = els.admSearchInput.value.trim().toLowerCase();
    const statusFilter = els.admFilterStatus.value;
    const categoryFilter = els.admFilterCategory.value;
    const priorityFilter = els.admFilterPriority.value;
    const locationFilter = els.admFilterLocation.value;

    const complaints = [...state.adminComplaints]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .filter((c) => {
        const matchStatus = statusFilter === "All" || c.status === statusFilter;
        const matchCategory = categoryFilter === "All" || c.category === categoryFilter;
        const matchPriority = priorityFilter === "All" || c.priority === priorityFilter;
        const matchLocation = locationFilter === "All" || c.locationId === locationFilter;
        const matchSearch =
          !search ||
          c.id.toLowerCase().includes(search) ||
          c.title.toLowerCase().includes(search) ||
          c.studentName.toLowerCase().includes(search) ||
          c.rollNo.toLowerCase().includes(search) ||
          c.location.toLowerCase().includes(search) ||
          (c.assignedTo || "").toLowerCase().includes(search);
        return matchStatus && matchCategory && matchPriority && matchLocation && matchSearch;
      });

    if (complaints.length === 0) {
      els.admComplaintsBody.innerHTML = "";
      els.admEmptyState.classList.remove("hidden");
      return;
    }

    els.admEmptyState.classList.add("hidden");

    els.admComplaintsBody.innerHTML = complaints
      .map(
        (c) => `
      <tr>
        <td data-label="Complaint ID"><span class="complaint-id">#${escapeHtml(c.id)}</span></td>
        <td data-label="Complaint Details">
          <span class="table-title table-clamp-2" title="${escapeHtml(c.title)}">${escapeHtml(c.title)}</span>
          <span class="table-sub table-truncate" title="${escapeHtml(c.location)}">
            ${escapeHtml(c.location)}
            ${c.submissionSource === "QR" ? '<span class="badge badge-progress qr-inline-badge">QR</span>' : ""}
          </span>
        </td>
        <td data-label="Student">
          <span class="table-title table-truncate" title="${escapeHtml(c.studentName)}">${escapeHtml(c.studentName)}</span>
          <span class="table-sub">${escapeHtml(c.rollNo)}</span>
        </td>
        <td data-label="Category"><span class="category-chip" title="${escapeHtml(c.category)}">${escapeHtml(c.category)}</span></td>
        <td data-label="Priority"><span class="badge ${getPriorityBadgeClass(c.priority)}">${escapeHtml(c.priority)}</span></td>
        <td data-label="Status"><span class="badge ${getStatusBadgeClass(c.status)}">${escapeHtml(c.status)}</span></td>
        <td data-label="Assigned To">${renderAssigneeCell(c)}</td>
        <td data-label="Actions" class="td-actions">
          <div class="action-group">
            <button class="btn btn-soft btn-sm" type="button" data-manage-id="${escapeHtml(c.id)}">
              Manage
            </button>
            <button class="btn btn-danger-soft btn-sm" type="button" data-delete-id="${escapeHtml(c.id)}">
              Delete
            </button>
          </div>
        </td>
      </tr>
    `
      )
      .join("");

    els.admComplaintsBody.querySelectorAll("[data-manage-id]").forEach((btn) => {
      btn.addEventListener("click", () => openComplaintModal(btn.dataset.manageId));
    });

    els.admComplaintsBody.querySelectorAll("[data-delete-id]").forEach((btn) => {
      btn.addEventListener("click", () => handleDeleteComplaint(btn.dataset.deleteId));
    });
  }

  async function handleDeleteComplaint(complaintId) {
    if (!confirm(`Delete complaint #${complaintId}? This cannot be undone.`)) return;

    const { ok, data } = await apiFetch(`/api/admin/complaints/${encodeURIComponent(complaintId)}`, {
      method: "DELETE"
    });
    if (!ok) {
      showToast(data.error || "Could not delete complaint.", "error");
      return;
    }

    await refreshAdminComplaintsAndLeaderboard();
    renderAdminDashboard();
    showToast(`Complaint #${complaintId} deleted.`);
  }

  function renderAdminStudents() {
    const query = els.admStudentSearch.value.trim().toLowerCase();
    const students = state.registeredStudents.filter((s) => {
      if (!query) return true;
      return (
        s.name.toLowerCase().includes(query) ||
        (s.rollNo || "").toLowerCase().includes(query) ||
        (s.department || "").toLowerCase().includes(query) ||
        s.email.toLowerCase().includes(query)
      );
    });

    if (students.length === 0) {
      els.admStudentsBody.innerHTML = "";
      els.admStudentsEmpty.classList.remove("hidden");
      return;
    }

    els.admStudentsEmpty.classList.add("hidden");

    els.admStudentsBody.innerHTML = students
      .map(
        (s) => `
          <tr>
            <td><span class="complaint-id">${escapeHtml(s.id)}</span></td>
            <td><strong>${escapeHtml(s.name)}</strong></td>
            <td>${escapeHtml(s.rollNo || "N/A")}</td>
            <td>${escapeHtml(s.department || "N/A")}</td>
            <td>${escapeHtml(s.email)}</td>
            <td>
              <span class="table-title">${s.totalComplaints || 0} total</span>
              <span class="table-sub">${s.openComplaints || 0} open • ${s.resolvedComplaints || 0} resolved</span>
            </td>
            <td>
              <button
                class="btn btn-soft btn-sm"
                type="button"
                data-student-filter="${escapeHtml(s.rollNo || s.name)}"
              >
                View Complaints
              </button>
            </td>
          </tr>
        `
      )
      .join("");

    els.admStudentsBody.querySelectorAll("[data-student-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        els.admSearchInput.value = btn.dataset.studentFilter;
        els.admFilterStatus.value = "All";
        els.admFilterCategory.value = "All";
        els.admFilterPriority.value = "All";
        switchAdminSection("complaints");
        renderAdminTable();
      });
    });
  }

  function renderAdminTeams(complaints) {
    const teams = Array.from(els.editAssignedTo.options).map((opt) => opt.value);

    els.admTeamsGrid.innerHTML = teams
      .map((team) => {
        const assigned = complaints.filter((c) => (c.assignedTo || "Unassigned") === team);
        const pending = assigned.filter((c) => c.status === "Pending").length;
        const progress = assigned.filter((c) => c.status === "In Progress").length;
        const resolved = assigned.filter((c) => c.status === "Resolved").length;

        return `
          <article class="team-card">
            <div class="team-card-head">
              <h3>${escapeHtml(team)}</h3>
              <span class="complaint-id">${assigned.length} tasks</span>
            </div>
            <div class="team-stats">
              <div><span>Pending</span><strong>${pending}</strong></div>
              <div><span>In Progress</span><strong>${progress}</strong></div>
              <div><span>Resolved</span><strong>${resolved}</strong></div>
            </div>
            <button class="btn btn-soft btn-sm" type="button" data-team-filter="${escapeHtml(team)}">
              View Assigned Complaints
            </button>
          </article>
        `;
      })
      .join("");

    els.admTeamsGrid.querySelectorAll("[data-team-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        els.admSearchInput.value = btn.dataset.teamFilter;
        els.admFilterStatus.value = "All";
        els.admFilterCategory.value = "All";
        els.admFilterPriority.value = "All";
        switchAdminSection("complaints");
        renderAdminTable();
      });
    });
  }

  /* =========================================================
     MODAL (SHARED BY STUDENT TRACKING & ADMIN MANAGEMENT)
     ========================================================= */
  function applyComplaintToModal(complaint, history, isLoadingDetails = false) {
    const user = state.currentUser;
    if (!user || !complaint) return;

    state.activeModalComplaintId = complaint.id;
    state.activeModalComplaintPriority = complaint.priority;

    els.modalComplaintId.textContent = `#${complaint.id}`;
    els.modalTitle.textContent = complaint.title;
    els.modalStepper.innerHTML = buildTimelineHtml(complaint.status, history);
    els.modalCategory.textContent = complaint.category;
    els.modalLocation.textContent = complaint.location;
    els.modalPriority.textContent = complaint.priority;
    els.modalAssignedTeam.textContent = complaint.assignedTo || "Unassigned";
    els.modalStudent.textContent = `${complaint.studentName} (${complaint.rollNo})`;
    els.modalCreated.textContent = formatDate(complaint.createdAt);
    els.modalUpdated.textContent = formatDate(complaint.updatedAt);
    els.modalDescription.textContent = complaint.description;

    if (complaint.photoData) {
      els.modalPhoto.src = complaint.photoData;
      els.modalPhotoSection.classList.remove("hidden");
    } else {
      els.modalPhoto.src = "";
      els.modalPhotoSection.classList.add("hidden");
    }

    if (isLoadingDetails) {
      els.modalHistoryList.innerHTML = '<div class="history-item"><span>Loading timeline...</span></div>';
      els.modalHistorySection.classList.remove("hidden");
    } else if (history.length > 0) {
      els.modalHistoryList.innerHTML = history
        .map(
          (h) => `
          <div class="history-item">
            <div>
              <strong>${escapeHtml(h.status)} • ${escapeHtml(h.assignedTo || "Unassigned")}</strong>
              <p>${escapeHtml(h.remark || "Status updated.")}</p>
            </div>
            <span class="history-time">${formatDate(h.changedAt)}</span>
          </div>`
        )
        .join("");
      els.modalHistorySection.classList.remove("hidden");
    } else {
      els.modalHistoryList.innerHTML = "";
      els.modalHistorySection.classList.add("hidden");
    }

    if (user.role === "admin") {
      els.studentRemarkBox.classList.add("hidden");
      els.adminUpdateForm.classList.remove("hidden");
      els.editStatus.value = complaint.status;
      els.editAssignedTo.value = complaint.assignedTo || "Unassigned";
      els.editRemark.value = complaint.adminRemark || "";
      closeResolverMenu();
      selectResolver(complaint.resolvedByStaffId || "");
      toggleResolvedByField();
    } else {
      els.adminUpdateForm.classList.add("hidden");
      els.studentRemarkBox.classList.remove("hidden");
      els.modalAssignedReadOnly.textContent = `Assigned: ${complaint.assignedTo || "Unassigned"}`;
      els.modalRemarkReadOnly.textContent =
        complaint.adminRemark || "No remarks posted yet. Your complaint is in the maintenance queue.";
    }

    els.complaintModal.classList.remove("hidden");
  }

  async function openComplaintModal(complaintId) {
    const user = state.currentUser;
    if (!user) return;

    const cached =
      state.adminComplaints.find((c) => c.id === String(complaintId)) ||
      state.studentComplaints.find((c) => c.id === String(complaintId)) ||
      state.studentRecentComplaints.find((c) => c.id === String(complaintId));

    if (cached) {
      applyComplaintToModal(cached, [], true);
    }

    const endpoint =
      user.role === "admin"
        ? `/api/admin/complaints/${encodeURIComponent(complaintId)}`
        : `/api/student/complaints/${encodeURIComponent(complaintId)}`;

    const { ok, data } = await apiFetch(endpoint);
    if (!ok || !data.complaint) {
      if (!cached) {
        showToast(data.error || "Unable to load complaint details.", "error");
      }
      return;
    }

    applyComplaintToModal(
      data.complaint,
      Array.isArray(data.history) ? data.history : [],
      false
    );
  }

  const PRIORITY_POINTS_MAP = { Low: 5, Medium: 10, High: 15 };

  function getActiveStaffList(includeId = "") {
    return state.adminStaff.filter((s) => s.isActive || s.id === includeId);
  }

  function selectResolver(staffId) {
    els.editResolvedBy.value = staffId || "";
    const selected = state.adminStaff.find((s) => s.id === staffId);
    if (selected) {
      els.editResolverTriggerText.textContent = `${selected.fullName} (${selected.team})`;
    } else {
      els.editResolverTriggerText.textContent = "Select active maintenance staff...";
    }
    updatePointsPreview();
  }

  function toggleResolverMenu() {
    const isHidden = els.editResolverMenu.classList.contains("hidden");
    if (isHidden) {
      els.editResolverSearch.value = "";
      renderResolverOptions();
      els.editResolverMenu.classList.remove("hidden");
      els.editResolverTrigger.setAttribute("aria-expanded", "true");
      els.editResolverSearch.focus();
    } else {
      closeResolverMenu();
    }
  }

  function closeResolverMenu() {
    els.editResolverMenu.classList.add("hidden");
    els.editResolverTrigger.setAttribute("aria-expanded", "false");
  }

  function renderResolverOptions() {
    const query = els.editResolverSearch.value.trim().toLowerCase();
    const selectedId = els.editResolvedBy.value;
    const list = getActiveStaffList(selectedId).filter((s) => {
      if (!query) return true;
      return (
        s.fullName.toLowerCase().includes(query) ||
        s.team.toLowerCase().includes(query)
      );
    });

    if (list.length === 0) {
      els.editResolverOptions.innerHTML =
        '<div class="resolver-empty">No matching staff found. Use "+ Add New Staff Member" below.</div>';
      return;
    }

    els.editResolverOptions.innerHTML = list
      .map(
        (s) => `
        <button
          class="resolver-option ${s.id === selectedId ? "selected" : ""}"
          type="button"
          data-resolver-id="${escapeHtml(s.id)}"
        >
          <span>${escapeHtml(s.fullName)}</span>
          <small>${escapeHtml(s.team)}</small>
        </button>`
      )
      .join("");

    els.editResolverOptions.querySelectorAll("[data-resolver-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectResolver(btn.dataset.resolverId);
        closeResolverMenu();
      });
    });
  }

  function updatePointsPreview() {
    if (els.editStatus.value !== "Resolved") {
      els.editPointsPreview.classList.add("hidden");
      els.editPointsPreview.textContent = "";
      return;
    }

    const priority = state.activeModalComplaintPriority || "Medium";
    const pts = PRIORITY_POINTS_MAP[priority] || 10;
    const selected = state.adminStaff.find((s) => s.id === els.editResolvedBy.value);
    const who = selected ? ` to ${selected.fullName}` : "";
    els.editPointsPreview.textContent = `Points to be awarded${who}: +${pts} pts (${priority} priority)`;
    els.editPointsPreview.classList.remove("hidden");
  }

  function toggleResolvedByField() {
    const isResolved = els.editStatus.value === "Resolved";
    els.editResolvedByWrap.classList.toggle("hidden", !isResolved);
    if (!isResolved) {
      closeResolverMenu();
    }
    updatePointsPreview();
  }

  function openQuickStaffModal() {
    closeResolverMenu();
    els.quickStaffForm.reset();
    const currentTeam = els.editAssignedTo.value;
    if (currentTeam && currentTeam !== "Unassigned") {
      els.quickStaffTeam.value = currentTeam;
    }
    els.quickStaffModal.classList.remove("hidden");
    els.quickStaffName.focus();
  }

  function closeQuickStaffModal() {
    els.quickStaffModal.classList.add("hidden");
  }

  async function handleQuickStaffSubmit(e) {
    e.preventDefault();
    const fullName = els.quickStaffName.value.trim();
    const team = els.quickStaffTeam.value;

    if (fullName.length < 2) {
      showToast("Full name must be at least 2 characters.", "error");
      return;
    }

    setButtonLoading(els.quickStaffSubmitBtn, true, "Saving...");
    try {
      const { ok, data } = await apiFetch("/api/admin/staff", {
        method: "POST",
        body: JSON.stringify({ fullName, team })
      });

      if (!ok || !data.staff) {
        showToast(data.error || "Could not add staff member.", "error");
        return;
      }

      state.adminStaff.unshift(data.staff);
      closeQuickStaffModal();
      selectResolver(data.staff.id);
      renderAdminStaff();
      showToast(`Added ${data.staff.fullName} and selected as resolver.`, "success");
    } finally {
      setButtonLoading(els.quickStaffSubmitBtn, false);
    }
  }

  function closeModal() {
    state.activeModalComplaintId = null;
    closeResolverMenu();
    els.complaintModal.classList.add("hidden");
  }

  async function handleAdminUpdateSubmit(e) {
    e.preventDefault();
    if (!state.activeModalComplaintId) return;

    const status = els.editStatus.value;
    const resolvedByStaffId = status === "Resolved" ? els.editResolvedBy.value : "";
    if (status === "Resolved" && !resolvedByStaffId) {
      showToast("Please select the maintenance staff member who resolved this complaint.", "error");
      return;
    }

    const submitBtn = els.adminUpdateForm.querySelector('button[type="submit"]');
    setButtonLoading(submitBtn, true, "Saving...");
    try {
      const { ok, data } = await apiFetch(
        `/api/admin/complaints/${encodeURIComponent(state.activeModalComplaintId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status,
            assignedTo: els.editAssignedTo.value,
            adminRemark: els.editRemark.value.trim(),
            resolvedByStaffId
          })
        }
      );

      if (!ok) {
        showToast(data.error || "Could not update complaint.", "error");
        return;
      }

      closeModal();
      await refreshAdminComplaintsAndLeaderboard();
      renderAdminDashboard();
      await loadDropdownNotifications();
      showToast(
        `Complaint #${data.complaint.id} updated to "${data.complaint.status}".`,
        "success"
      );
    } finally {
      setButtonLoading(submitBtn, false);
    }
  }

  function getInitials(name) {
    const parts = String(name || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function renderAssigneeCell(c) {
    const staffName = (c.resolvedByName || c.claimedByName || "").trim();
    const teamName = (c.assignedTo || "").trim();
    if (staffName) {
      const sub = teamName && teamName !== "Unassigned" ? teamName : "";
      return `
        <div class="assignee-cell">
          <span class="staff-avatar" aria-hidden="true">${escapeHtml(getInitials(staffName))}</span>
          <div class="assignee-info">
            <span class="assignee-name" title="${escapeHtml(staffName)}">${escapeHtml(staffName)}</span>
            ${sub ? `<span class="assignee-sub" title="${escapeHtml(sub)}">${escapeHtml(sub)}</span>` : ""}
          </div>
        </div>
      `;
    }
    if (teamName && teamName !== "Unassigned") {
      return `
        <div class="assignee-cell">
          <span class="staff-avatar" aria-hidden="true">${escapeHtml(getInitials(teamName))}</span>
          <div class="assignee-info">
            <span class="assignee-name" title="${escapeHtml(teamName)}">${escapeHtml(teamName)}</span>
          </div>
        </div>
      `;
    }
    return '<span class="assignee-unassigned">Unassigned</span>';
  }

  /* =========================================================
     MAINTENANCE STAFF & LEADERBOARD RENDERING
     ========================================================= */
  function renderAdminStaff() {
    const totalStaff = state.adminStaff.length;
    const activeStaff = state.adminStaff.filter((s) => s.isActive).length;
    const inactiveStaff = totalStaff - activeStaff;
    const teamsSet = new Set(state.adminStaff.map((s) => s.team).filter(Boolean));
    els.admStaffTotalCount.textContent = String(totalStaff);
    els.admStaffActiveCount.textContent = String(activeStaff);
    els.admStaffInactiveCount.textContent = String(inactiveStaff);
    els.admStaffTeamsCount.textContent = String(teamsSet.size);

    const query = els.admStaffSearchInput.value.trim().toLowerCase();
    const teamFilter = els.admStaffTeamFilter.value;
    const statusFilter = els.admStaffStatusFilter.value;
    const list = state.adminStaff.filter((s) => {
      const matchTeam = teamFilter === "All" || s.team === teamFilter;
      const matchStatus =
        statusFilter === "All" ||
        (statusFilter === "Active" && s.isActive) ||
        (statusFilter === "Inactive" && !s.isActive);
      const matchQuery =
        !query ||
        s.fullName.toLowerCase().includes(query) ||
        s.team.toLowerCase().includes(query) ||
        (s.employeeId || "").toLowerCase().includes(query) ||
        (s.contactDetails || "").toLowerCase().includes(query);
      return matchTeam && matchStatus && matchQuery;
    });

    if (list.length === 0) {
      els.admStaffTableBody.innerHTML = "";
      els.admStaffEmpty.classList.remove("hidden");
      return;
    }

    els.admStaffEmpty.classList.add("hidden");
    els.admStaffTableBody.innerHTML = list
      .map(
        (s) => `
        <tr>
          <td>
            <div class="assignee-cell">
              <span class="staff-avatar" aria-hidden="true">${escapeHtml(getInitials(s.fullName))}</span>
              <div class="assignee-info">
                <span class="assignee-name">${escapeHtml(s.fullName)}</span>
                <span class="assignee-sub">${escapeHtml(s.staffCode || `Staff #${s.id}`)}</span>
              </div>
            </div>
          </td>
          <td>${escapeHtml(s.employeeId || "—")}</td>
          <td>${escapeHtml(s.team)}</td>
          <td>${escapeHtml(s.mobileNumber || s.contactDetails || s.email || "—")}</td>
          <td>${s.assignedCount !== undefined ? s.assignedCount : s.resolvedCount}</td>
          <td>${s.resolvedCount}</td>
          <td><strong>${s.totalPoints}</strong></td>
          <td>
            <span class="badge ${
              s.approvalStatus === "pending"
                ? "badge-pending"
                : s.approvalStatus === "rejected"
                ? "badge-high"
                : s.isActive
                ? "badge-resolved"
                : "badge-low"
            }">
              ${
                s.approvalStatus === "pending"
                  ? "Pending Approval"
                  : s.approvalStatus === "rejected"
                  ? "Rejected"
                  : s.isActive
                  ? "Active"
                  : "Inactive"
              }
            </span>
          </td>
          <td>
            <div class="action-group">
              ${
                s.approvalStatus === "pending"
                  ? `<button class="btn btn-primary btn-sm" type="button" data-staff-approve="${escapeHtml(s.id)}">Approve</button>
                     <button class="btn btn-danger-soft btn-sm" type="button" data-staff-reject="${escapeHtml(s.id)}">Reject</button>`
                  : `<button class="btn btn-soft btn-sm" type="button" data-staff-perf="${escapeHtml(s.id)}">Details</button>
                     <button class="btn btn-outline btn-sm" type="button" data-staff-edit="${escapeHtml(s.id)}">Edit</button>
                     <button
                       class="btn ${s.isActive ? "btn-danger-soft" : "btn-soft"} btn-sm"
                       type="button"
                       data-staff-toggle="${escapeHtml(s.id)}"
                     >
                       ${s.isActive ? "Deactivate" : "Activate"}
                     </button>`
              }
            </div>
          </td>
        </tr>`
      )
      .join("");

    els.admStaffTableBody.querySelectorAll("[data-staff-approve]").forEach((btn) => {
      btn.addEventListener("click", () => handleStaffApproval(btn.dataset.staffApprove, "approve", btn));
    });
    els.admStaffTableBody.querySelectorAll("[data-staff-reject]").forEach((btn) => {
      btn.addEventListener("click", () => handleStaffApproval(btn.dataset.staffReject, "reject", btn));
    });
    els.admStaffTableBody.querySelectorAll("[data-staff-perf]").forEach((btn) => {
      btn.addEventListener("click", () => openStaffPerformanceModal(btn.dataset.staffPerf));
    });
    els.admStaffTableBody.querySelectorAll("[data-staff-edit]").forEach((btn) => {
      btn.addEventListener("click", () => startEditStaff(btn.dataset.staffEdit));
    });
    els.admStaffTableBody.querySelectorAll("[data-staff-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => handleToggleStaffActive(btn.dataset.staffToggle));
    });
  }

  function startEditStaff(staffId) {
    const s = state.adminStaff.find((item) => item.id === staffId);
    if (!s) return;
    els.admStaffEditId.value = s.id;
    els.admStaffNameInput.value = s.fullName;
    els.admStaffTeamInput.value = s.team;
    els.admStaffEmpIdInput.value = s.employeeId || "";
    els.admStaffContactInput.value = s.contactDetails || "";
    els.admStaffFormTitle.textContent = `Edit Staff Member #${s.id}`;
    els.admStaffSubmitBtn.textContent = "Save Changes";
    els.admStaffFormCard.classList.remove("hidden");
    els.admStaffNameInput.focus();
  }

  function resetStaffForm() {
    els.admStaffForm.reset();
    els.admStaffEditId.value = "";
    els.admStaffFormTitle.textContent = "Add Maintenance Staff Member";
    els.admStaffSubmitBtn.textContent = "Add Staff Member";
    els.admStaffFormCard.classList.add("hidden");
  }

  async function handleAdminStaffSubmit(e) {
    e.preventDefault();
    const editId = els.admStaffEditId.value.trim();
    const payload = {
      fullName: els.admStaffNameInput.value.trim(),
      team: els.admStaffTeamInput.value,
      employeeId: els.admStaffEmpIdInput.value.trim(),
      contactDetails: els.admStaffContactInput.value.trim()
    };

    setButtonLoading(els.admStaffSubmitBtn, true, editId ? "Saving..." : "Adding...");
    try {
      const url = editId
        ? `/api/admin/staff/${encodeURIComponent(editId)}`
        : "/api/admin/staff";
      const method = editId ? "PATCH" : "POST";

      const { ok, data } = await apiFetch(url, {
        method,
        body: JSON.stringify(payload)
      });

      if (!ok) {
        showToast(data.error || "Failed to save staff member.", "error");
        return;
      }

      resetStaffForm();
      await refreshAdminStaffAndLeaderboard();
      renderAdminDashboard();
      showToast(
        editId ? "Staff member updated." : "Maintenance staff member added.",
        "success"
      );
    } finally {
      setButtonLoading(els.admStaffSubmitBtn, false);
    }
  }

  async function handleStaffApproval(staffId, action, btn) {
    if (btn) setButtonLoading(btn, true, action === "approve" ? "Approving..." : "Rejecting...");
    try {
      const { ok, data } = await apiFetch(
        `/api/admin/staff/${encodeURIComponent(staffId)}/approval`,
        {
          method: "POST",
          body: JSON.stringify({ action })
        }
      );
      if (!ok) {
        showToast(data.error || "Could not update staff approval.", "error");
        return;
      }
      await refreshAdminStaffAndLeaderboard();
      renderAdminDashboard();
      showToast(
        `${data.staff.fullName} (${data.staff.staffCode}) ${action === "approve" ? "approved" : "rejected"}.`,
        "success"
      );
    } finally {
      if (btn) setButtonLoading(btn, false);
    }
  }

  async function handleToggleStaffActive(staffId) {
    const s = state.adminStaff.find((item) => item.id === staffId);
    if (!s) return;

    const { ok, data } = await apiFetch(`/api/admin/staff/${encodeURIComponent(staffId)}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive: !s.isActive })
    });

    if (!ok) {
      showToast(data.error || "Could not update staff status.", "error");
      return;
    }

    await refreshAdminStaffAndLeaderboard();
    renderAdminDashboard();
    showToast(
      `${s.fullName} marked as ${data.staff.isActive ? "Active" : "Inactive"}.`,
      "success"
    );
  }

  async function loadAdminLeaderboard() {
    const params = new URLSearchParams({
      period: state.adminLeaderboardPeriod,
      search: els.admLbSearchInput.value.trim(),
      team: els.admLbTeamFilter.value
    });
    const { ok, data } = await apiFetch(`/api/admin/leaderboard?${params.toString()}`);
    if (!ok) return;
    state.adminLeaderboard = Array.isArray(data.leaderboard) ? data.leaderboard : [];
    renderAdminLeaderboard();
  }

  function renderAdminLeaderboard() {
    const list = state.adminLeaderboard;
    els.admLeaderboardPodium.innerHTML = buildPodiumHtml(list.slice(0, 3), "periodPoints");

    if (list.length === 0) {
      els.admLeaderboardBody.innerHTML = "";
      els.admLeaderboardEmpty.classList.remove("hidden");
      return;
    }

    els.admLeaderboardEmpty.classList.add("hidden");
    els.admLeaderboardBody.innerHTML = list
      .map(
        (r) => `
        <tr>
          <td><span class="rank-pill ${r.rank <= 3 ? `rank-pill-${r.rank}` : ""}">#${r.rank}</span></td>
          <td><strong>${escapeHtml(r.fullName)}</strong></td>
          <td>${escapeHtml(r.team)}</td>
          <td>${r.currentMonthPoints}</td>
          <td><strong>${r.allTimePoints}</strong></td>
          <td>${r.totalResolved}</td>
          <td>
            <button class="btn btn-soft btn-sm" type="button" data-lb-perf="${escapeHtml(r.id)}">
              View Performance
            </button>
          </td>
        </tr>`
      )
      .join("");

    els.admLeaderboardBody.querySelectorAll("[data-lb-perf]").forEach((btn) => {
      btn.addEventListener("click", () => openStaffPerformanceModal(btn.dataset.lbPerf));
    });
  }

  function buildPodiumHtml(topThree, pointsKey) {
    if (!topThree || topThree.length === 0) return "";
    const labels = ["1st Place", "2nd Place", "3rd Place"];
    return topThree
      .map(
        (item, idx) => `
        <article class="podium-card podium-rank-${idx + 1}">
          <div class="podium-head">
            <span class="rank-pill rank-pill-${idx + 1}">${labels[idx]}</span>
            <span>${item.resolvedCount ?? item.totalResolved ?? 0} resolved</span>
          </div>
          <h3 class="podium-name">${escapeHtml(item.fullName)}</h3>
          <span class="podium-team">${escapeHtml(item.team)}</span>
          <div class="podium-metrics">
            <span>Points</span>
            <strong>${item[pointsKey] ?? 0}</strong>
          </div>
        </article>`
      )
      .join("");
  }

  async function openStaffPerformanceModal(staffId) {
    const cachedStaff = state.adminStaff.find((s) => s.id === String(staffId));
    if (cachedStaff) {
      els.staffPerfTeamBadge.textContent = cachedStaff.team;
      els.staffPerfName.textContent = cachedStaff.fullName;
      els.spTotalPoints.textContent = cachedStaff.totalPoints;
      els.spMonthPoints.textContent = cachedStaff.currentMonthPoints || 0;
      els.spTotalResolved.textContent = cachedStaff.resolvedCount;
      els.spMonthResolved.textContent = "—";
      els.spPriorityChart.innerHTML = "";
      els.spLedgerEmpty.classList.add("hidden");
      els.spLedgerBody.innerHTML = '<tr><td colspan="5">Loading points history...</td></tr>';
      els.staffPerfModal.classList.remove("hidden");
    }

    const { ok, data } = await apiFetch(
      `/api/admin/staff/${encodeURIComponent(staffId)}/performance`
    );
    if (!ok || !data.staff) {
      if (!cachedStaff) {
        showToast(data.error || "Unable to load staff performance.", "error");
      }
      return;
    }

    const { staff, performance, transactions } = data;
    els.staffPerfTeamBadge.textContent = staff.team;
    els.staffPerfName.textContent = staff.fullName;
    els.spTotalPoints.textContent = performance.totalPoints;
    els.spMonthPoints.textContent = performance.currentMonthPoints;
    els.spTotalResolved.textContent = performance.totalResolved;
    els.spMonthResolved.textContent = performance.monthResolved;

    const maxP = Math.max(
      1,
      performance.lowResolved,
      performance.mediumResolved,
      performance.highResolved
    );
    els.spPriorityChart.innerHTML = [
      { label: "Low (5 pts)", count: performance.lowResolved },
      { label: "Medium (10 pts)", count: performance.mediumResolved },
      { label: "High (15 pts)", count: performance.highResolved }
    ]
      .map(
        (row) => `
        <div class="chart-row">
          <div class="chart-label">
            <span>${row.label}</span>
            <span>${row.count}</span>
          </div>
          <div class="chart-track">
            <div class="chart-fill" style="width: ${Math.round((row.count / maxP) * 100)}%"></div>
          </div>
        </div>`
      )
      .join("");

    if (!transactions || transactions.length === 0) {
      els.spLedgerBody.innerHTML = "";
      els.spLedgerEmpty.classList.remove("hidden");
    } else {
      els.spLedgerEmpty.classList.add("hidden");
      els.spLedgerBody.innerHTML = transactions
        .map(
          (t) => `
          <tr>
            <td><span class="complaint-id">#${escapeHtml(t.id)}</span></td>
            <td>${escapeHtml(t.transactionType)}</td>
            <td>#${escapeHtml(t.complaintRefId)}</td>
            <td>
              <span class="${t.points >= 0 ? "points-pos" : "points-neg"}">
                ${t.points >= 0 ? `+${t.points}` : t.points}
              </span>
            </td>
            <td>${escapeHtml(t.reason)}</td>
            <td>${formatDate(t.createdAt)}</td>
          </tr>`
        )
        .join("");
    }

    els.staffPerfModal.classList.remove("hidden");
  }

  function closeStaffPerfModal() {
    els.staffPerfModal.classList.add("hidden");
  }

  /* =========================================================
     CAMPUS LOCATIONS & QR CODE MANAGEMENT
     ========================================================= */
  function populateAdminLocationFilters() {
    const prevFilter = els.admFilterLocation.value || "All";
    els.admFilterLocation.innerHTML = '<option value="All">All Locations</option>';
    state.adminLocations.forEach((loc) => {
      const opt = document.createElement("option");
      opt.value = loc.id;
      opt.textContent = `${loc.name} (${loc.building})`;
      els.admFilterLocation.appendChild(opt);
    });
    if ([...els.admFilterLocation.options].some((o) => o.value === prevFilter)) {
      els.admFilterLocation.value = prevFilter;
    }

    const prevBld = els.admLocFilterBuilding.value || "All";
    const buildings = [...new Set(state.adminLocations.map((l) => l.building))].sort();
    els.admLocFilterBuilding.innerHTML = '<option value="All">All Buildings</option>';
    buildings.forEach((b) => {
      const opt = document.createElement("option");
      opt.value = b;
      opt.textContent = b;
      els.admLocFilterBuilding.appendChild(opt);
    });
    if (buildings.includes(prevBld)) {
      els.admLocFilterBuilding.value = prevBld;
    }
  }

  function renderAdminLocations() {
    const sum = state.adminLocationsSummary;
    els.admLocTotal.textContent = sum.totalLocations;
    els.admLocActive.textContent = sum.activeQrCodes;
    els.admLocQrComplaints.textContent = sum.totalQrComplaints;

    const query = els.admLocSearch.value.trim().toLowerCase();
    const areaFilter = els.admLocFilterArea.value;
    const buildingFilter = els.admLocFilterBuilding.value;

    const list = state.adminLocations.filter((loc) => {
      const matchArea = areaFilter === "All" || loc.areaType === areaFilter;
      const matchBld = buildingFilter === "All" || loc.building === buildingFilter;
      const matchSearch =
        !query ||
        loc.name.toLowerCase().includes(query) ||
        loc.building.toLowerCase().includes(query) ||
        loc.floor.toLowerCase().includes(query);
      return matchArea && matchBld && matchSearch;
    });

    if (list.length === 0) {
      els.admLocationsBody.innerHTML = "";
      els.admLocationsEmpty.classList.remove("hidden");
      return;
    }

    els.admLocationsEmpty.classList.add("hidden");
    closeLocationRowMenu(false);
    els.admLocationsBody.innerHTML = list
      .map(
        (loc) => `
        <tr>
          <td data-label="Location"><strong class="table-title table-truncate" title="${escapeHtml(loc.name)}">${escapeHtml(loc.name)}</strong></td>
          <td data-label="Building"><span class="table-truncate" title="${escapeHtml(loc.building)}">${escapeHtml(loc.building)}</span></td>
          <td data-label="Floor">${escapeHtml(loc.floor)}</td>
          <td data-label="Area Type"><span class="category-chip">${escapeHtml(loc.areaType)}</span></td>
          <td data-label="QR Status">
            <span class="badge ${loc.isActive ? "badge-resolved" : "badge-low"}">
              ${loc.isActive ? "Active" : "Disabled"}
            </span>
          </td>
          <td data-label="Complaints" class="td-num"><span class="num-cell">${loc.totalComplaints}</span></td>
          <td data-label="Actions" class="td-actions">
            <div class="action-group">
              <button class="btn btn-soft btn-sm" type="button" data-loc-qr="${escapeHtml(loc.id)}">View QR</button>
              <button class="btn btn-outline btn-sm" type="button" data-loc-edit="${escapeHtml(loc.id)}">Edit</button>
              <button class="btn btn-outline btn-sm row-menu-btn" type="button" data-loc-menu-toggle="${escapeHtml(loc.id)}" aria-label="More actions for ${escapeHtml(loc.name)}" aria-haspopup="menu" aria-expanded="false">
                &#8943;
              </button>
            </div>
          </td>
        </tr>`
      )
      .join("");

    els.admLocationsBody.querySelectorAll("[data-loc-menu-toggle]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const locId = btn.dataset.locMenuToggle;
        if (
          !els.locFloatingMenu.classList.contains("hidden") &&
          state.activeLocMenuId === locId
        ) {
          closeLocationRowMenu(false);
        } else {
          openLocationRowMenu(locId, btn);
        }
      });
    });

    els.admLocationsBody.querySelectorAll("[data-loc-qr]").forEach((btn) => {
      btn.addEventListener("click", () => openQrPreviewModal(btn.dataset.locQr));
    });
    els.admLocationsBody.querySelectorAll("[data-loc-edit]").forEach((btn) => {
      btn.addEventListener("click", () => openLocationModal(btn.dataset.locEdit));
    });
  }

  function closeLocationRowMenu(restoreFocus = false) {
    if (!els.locFloatingMenu) return;
    els.locFloatingMenu.classList.add("hidden");
    els.locFloatingMenu.innerHTML = "";
    document.querySelectorAll("[data-loc-menu-toggle]").forEach((b) => {
      b.setAttribute("aria-expanded", "false");
    });
    const prevBtn = state.activeLocMenuBtn;
    state.activeLocMenuId = null;
    state.activeLocMenuBtn = null;
    if (restoreFocus && prevBtn && typeof prevBtn.focus === "function") {
      prevBtn.focus();
    }
  }

  function openLocationRowMenu(locationId, triggerBtn) {
    const loc = state.adminLocations.find((l) => l.id === locationId);
    if (!loc) return;

    closeLocationRowMenu(false);
    state.activeLocMenuId = locationId;
    state.activeLocMenuBtn = triggerBtn;
    triggerBtn.setAttribute("aria-expanded", "true");

    els.locFloatingMenu.innerHTML = `
      <button class="row-menu-item" type="button" role="menuitem" data-menu-action="qr">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM17 17h4v4h-4z"/></svg>
        <span>View QR Code</span>
      </button>
      <button class="row-menu-item" type="button" role="menuitem" data-menu-action="dl">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        <span>Download PNG</span>
      </button>
      <button class="row-menu-item" type="button" role="menuitem" data-menu-action="edit">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        <span>Edit Location</span>
      </button>
      <button class="row-menu-item" type="button" role="menuitem" data-menu-action="complaints">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
        <span>View Complaints</span>
      </button>
      <button class="row-menu-item" type="button" role="menuitem" data-menu-action="regen">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
        <span>Regenerate QR</span>
      </button>
      <button class="row-menu-item" type="button" role="menuitem" data-menu-action="toggle">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>
        <span>${loc.isActive ? "Disable QR" : "Enable QR"}</span>
      </button>
      <div class="row-menu-divider" role="separator"></div>
      <button class="row-menu-item danger" type="button" role="menuitem" data-menu-action="delete">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
        <span>Delete Location</span>
      </button>
    `;

    els.locFloatingMenu.classList.remove("hidden");

    // Position via fixed coordinates, auto-flipping near bottom/right edges
    const btnRect = triggerBtn.getBoundingClientRect();
    const menuRect = els.locFloatingMenu.getBoundingClientRect();
    const margin = 12;

    let left = btnRect.right - menuRect.width;
    left = Math.max(margin, Math.min(left, window.innerWidth - menuRect.width - margin));

    let top = btnRect.bottom + 6;
    if (top + menuRect.height > window.innerHeight - margin) {
      top = Math.max(margin, btnRect.top - menuRect.height - 6);
    }

    els.locFloatingMenu.style.left = `${Math.round(left)}px`;
    els.locFloatingMenu.style.top = `${Math.round(top)}px`;

    els.locFloatingMenu.querySelectorAll("[data-menu-action]").forEach((item) => {
      item.addEventListener("click", () => {
        const action = item.dataset.menuAction;
        closeLocationRowMenu(false);
        if (action === "qr") openQrPreviewModal(locationId);
        else if (action === "dl") downloadLocationQr(locationId);
        else if (action === "edit") openLocationModal(locationId);
        else if (action === "toggle") handleToggleLocationActive(locationId);
        else if (action === "regen") handleRegenerateQrById(locationId);
        else if (action === "delete") openDeleteLocationModal(locationId, triggerBtn);
        else if (action === "complaints") {
          els.admFilterLocation.value = locationId;
          els.admFilterStatus.value = "All";
          els.admFilterCategory.value = "All";
          els.admFilterPriority.value = "All";
          els.admSearchInput.value = "";
          switchAdminSection("complaints");
          renderAdminTable();
        }
      });
    });
  }

  function openLocationModal(locationId = "") {
    els.locationForm.reset();
    if (locationId) {
      const loc = state.adminLocations.find((l) => l.id === locationId);
      if (!loc) return;
      els.locEditId.value = loc.id;
      els.locNameInput.value = loc.name;
      els.locBuildingInput.value = loc.building;
      els.locFloorInput.value = loc.floor;
      els.locAreaTypeInput.value = loc.areaType;
      els.locDescInput.value = loc.description || "";
      els.locModalTitle.textContent = `Edit Location`;
      els.locSubmitBtn.textContent = "Save Changes";
    } else {
      els.locEditId.value = "";
      els.locModalTitle.textContent = "Add New Location";
      els.locSubmitBtn.textContent = "Save & Generate QR";
    }
    els.locationFormModal.classList.remove("hidden");
    els.locNameInput.focus();
  }

  function closeLocationModal() {
    els.locationFormModal.classList.add("hidden");
  }

  async function handleLocationFormSubmit(e) {
    e.preventDefault();
    const editId = els.locEditId.value.trim();
    const payload = {
      name: els.locNameInput.value.trim(),
      building: els.locBuildingInput.value.trim(),
      floor: els.locFloorInput.value.trim(),
      areaType: els.locAreaTypeInput.value,
      description: els.locDescInput.value.trim()
    };

    setButtonLoading(els.locSubmitBtn, true, editId ? "Saving..." : "Generating QR...");
    try {
      const url = editId
        ? `/api/admin/locations/${encodeURIComponent(editId)}`
        : "/api/admin/locations";
      const method = editId ? "PATCH" : "POST";

      const { ok, data } = await apiFetch(url, {
        method,
        body: JSON.stringify(payload)
      });

      if (!ok) {
        showToast(data.error || "Could not save location.", "error");
        return;
      }

      closeLocationModal();
      await refreshAdminLocationsOnly();
      renderAdminDashboard();
      showToast(
        editId ? "Location updated." : "Location registered and QR code generated!",
        "success"
      );

      if (!editId && data.qrDataUrl && data.location) {
        state.qrCache[data.location.id] = {
          location: data.location,
          qrUrl: data.qrUrl,
          qrDataUrl: data.qrDataUrl
        };
        populateQrPreviewModal(data.location, data.qrUrl, data.qrDataUrl);
      } else if (editId) {
        delete state.qrCache[editId];
      }
    } finally {
      setButtonLoading(els.locSubmitBtn, false);
    }
  }

  async function handleToggleLocationActive(locationId) {
    const loc = state.adminLocations.find((l) => l.id === locationId);
    if (!loc) return;

    const { ok, data } = await apiFetch(`/api/admin/locations/${encodeURIComponent(locationId)}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive: !loc.isActive })
    });

    if (!ok) {
      showToast(data.error || "Could not update location status.", "error");
      return;
    }

    await refreshAdminLocationsOnly();
    renderAdminDashboard();
    showToast(
      `${loc.name} QR code ${data.location.isActive ? "enabled" : "disabled"}.`,
      "success"
    );
  }

  function openDeleteLocationModal(locationId, triggerBtn = null) {
    const loc = state.adminLocations.find((l) => l.id === locationId);
    if (!loc) return;

    state.deletingLocationId = locationId;
    state.deleteLocReturnFocus = triggerBtn;
    els.deleteLocName.textContent = loc.name;
    els.deleteLocMeta.textContent = `${loc.building} • Floor ${loc.floor} • ${loc.areaType}`;

    if (loc.totalComplaints > 0) {
      els.deleteLocComplaintNote.textContent =
        `Note: ${loc.totalComplaints} existing complaint${loc.totalComplaints === 1 ? "" : "s"} linked to this location will be preserved in history while the location and its QR code are removed from active use.`;
      els.deleteLocComplaintNote.classList.remove("hidden");
    } else {
      els.deleteLocComplaintNote.textContent = "";
      els.deleteLocComplaintNote.classList.add("hidden");
    }

    els.deleteLocationModal.classList.remove("hidden");
    els.cancelDeleteLocBtn.focus();
  }

  function closeDeleteLocationModal() {
    els.deleteLocationModal.classList.add("hidden");
    const returnEl = state.deleteLocReturnFocus;
    state.deletingLocationId = null;
    state.deleteLocReturnFocus = null;
    if (returnEl && typeof returnEl.focus === "function" && document.body.contains(returnEl)) {
      returnEl.focus();
    }
  }

  async function handleConfirmDeleteLocation() {
    const locationId = state.deletingLocationId;
    if (!locationId || els.confirmDeleteLocBtn.disabled) return;

    setButtonLoading(els.confirmDeleteLocBtn, true, "Deleting...");
    try {
      const { ok, data } = await apiFetch(`/api/admin/locations/${encodeURIComponent(locationId)}`, {
        method: "DELETE"
      });

      if (!ok) {
        showToast(data.error || "Could not delete location.", "error");
        return;
      }

      delete state.qrCache[locationId];
      closeDeleteLocationModal();
      await refreshAdminLocationsOnly();
      renderAdminDashboard();
      showToast(
        data.deletedMode === "soft"
          ? `${data.locationName} removed and QR invalidated (${data.preservedComplaints} historical complaints preserved).`
          : `${data.locationName} deleted and QR invalidated.`,
        "success"
      );
    } finally {
      setButtonLoading(els.confirmDeleteLocBtn, false);
    }
  }

  async function handleRegenerateQrById(locationId) {
    const { ok, data } = await apiFetch(
      `/api/admin/locations/${encodeURIComponent(locationId)}/regenerate-qr`,
      { method: "POST", body: JSON.stringify({}) }
    );
    if (!ok) {
      showToast(data.error || "Could not regenerate QR code.", "error");
      return;
    }
    state.qrCache[locationId] = {
      location: data.location,
      qrUrl: data.qrUrl,
      qrDataUrl: data.qrDataUrl
    };
    showToast(`New QR generated for ${data.location.name}. Old QR is now invalid.`, "success");
    openQrPreviewModal(locationId);
  }

  function populateQrPreviewModal(loc, qrUrl, qrDataUrl) {
    state.activeQrLocationId = loc.id;
    els.qrModalLocName.textContent = loc.name;
    els.qrModalLocSub.textContent = `${loc.building} • ${loc.floor}`;
    els.qrModalImg.src = qrDataUrl;
    els.qrModalUrlText.textContent = qrUrl;
    const safeSlug = loc.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    els.qrDownloadBtn.href = qrDataUrl;
    els.qrDownloadBtn.download = `fixora-qr-${safeSlug || loc.id}.png`;
    els.qrPreviewModal.classList.remove("hidden");
  }

  async function openQrPreviewModal(locationId) {
    const cachedQr = state.qrCache[locationId];
    if (cachedQr) {
      populateQrPreviewModal(cachedQr.location, cachedQr.qrUrl, cachedQr.qrDataUrl);
      return;
    }

    const cachedLoc = state.adminLocations.find((l) => l.id === String(locationId));
    if (cachedLoc) {
      state.activeQrLocationId = cachedLoc.id;
      els.qrModalLocName.textContent = cachedLoc.name;
      els.qrModalLocSub.textContent = `${cachedLoc.building} • ${cachedLoc.floor}`;
      els.qrModalImg.removeAttribute("src");
      els.qrModalUrlText.textContent = "Loading QR code...";
      els.qrPreviewModal.classList.remove("hidden");
    }

    const { ok, data } = await apiFetch(`/api/admin/locations/${encodeURIComponent(locationId)}/qr`);
    if (!ok || !data.qrDataUrl) {
      if (!cachedLoc) {
        showToast(data.error || "Unable to load QR code.", "error");
      } else {
        els.qrModalUrlText.textContent = data.error || "Unable to load QR code.";
      }
      return;
    }
    state.qrCache[locationId] = {
      location: data.location,
      qrUrl: data.qrUrl,
      qrDataUrl: data.qrDataUrl
    };
    populateQrPreviewModal(data.location, data.qrUrl, data.qrDataUrl);
  }

  function closeQrPreviewModal() {
    state.activeQrLocationId = null;
    els.qrPreviewModal.classList.add("hidden");
  }

  async function downloadLocationQr(locationId) {
    let qrPayload = state.qrCache[locationId];
    if (!qrPayload) {
      const { ok, data } = await apiFetch(`/api/admin/locations/${encodeURIComponent(locationId)}/qr`);
      if (!ok || !data.qrDataUrl) {
        showToast(data.error || "Unable to download QR code.", "error");
        return;
      }
      qrPayload = {
        location: data.location,
        qrUrl: data.qrUrl,
        qrDataUrl: data.qrDataUrl
      };
      state.qrCache[locationId] = qrPayload;
    }
    const safeSlug = qrPayload.location.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const link = document.createElement("a");
    link.href = qrPayload.qrDataUrl;
    link.download = `fixora-qr-${safeSlug || qrPayload.location.id}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast("QR code PNG downloaded!", "success");
  }

  async function handleRegenerateQr() {
    if (!state.activeQrLocationId) return;
    if (
      !confirm(
        "Regenerate this QR code? The previous printed QR code will immediately stop working."
      )
    ) {
      return;
    }

    setButtonLoading(els.qrRegenerateBtn, true, "Regenerating...");
    try {
      const { ok, data } = await apiFetch(
        `/api/admin/locations/${encodeURIComponent(state.activeQrLocationId)}/regenerate-qr`,
        { method: "POST" }
      );
      if (!ok || !data.qrDataUrl) {
        showToast(data.error || "Failed to regenerate QR code.", "error");
        return;
      }

      state.qrCache[state.activeQrLocationId] = {
        location: data.location,
        qrUrl: data.qrUrl,
        qrDataUrl: data.qrDataUrl
      };
      populateQrPreviewModal(data.location, data.qrUrl, data.qrDataUrl);
      showToast("New QR code generated. Previous QR token invalidated.", "success");
    } finally {
      setButtonLoading(els.qrRegenerateBtn, false);
    }
  }

  /* =========================================================
     UI HELPERS
     ========================================================= */
  function buildStepperHtml(status) {
    const steps = ["Pending", "In Progress", "Resolved"];
    const activeIndex = steps.indexOf(status);

    return `
      <div class="stepper">
        ${steps
          .map((label, idx) => {
            let cls = "";
            let icon = idx + 1;
            if (idx < activeIndex || (status === "Resolved" && idx === 2)) {
              cls = "done";
              icon = "✓";
            } else if (idx === activeIndex) {
              cls = "current";
            }
            return `
              <div class="step-item ${cls}">
                <span class="step-dot">${icon}</span>
                <span>${label}</span>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function buildTimelineHtml(status, history) {
    const steps = ["Submitted", "Pending", "In Progress", "Resolved"];
    const activeIndex = Math.max(1, steps.indexOf(status));

    const timeByStatus = {};
    history.forEach((h) => {
      timeByStatus[h.status] = h.changedAt;
    });

    return `
      <div class="timeline-4">
        ${steps
          .map((label, idx) => {
            let cls = "";
            let icon = idx + 1;
            if (idx < activeIndex || (status === "Resolved" && idx === 3)) {
              cls = "done";
              icon = "✓";
            } else if (idx === activeIndex) {
              cls = "current";
            }
            const ts = timeByStatus[label] ? formatDate(timeByStatus[label]) : "Not yet";
            return `
              <div class="timeline-step ${cls}">
                <div class="timeline-step-head">
                  <span class="step-dot">${icon}</span>
                  <span>${label}</span>
                </div>
                <span class="timeline-step-time">${escapeHtml(ts)}</span>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function getStatusBadgeClass(status) {
    if (status === "Resolved") return "badge-resolved";
    if (status === "In Progress") return "badge-progress";
    return "badge-pending";
  }

  function getPriorityBadgeClass(priority) {
    if (priority === "High") return "badge-high";
    if (priority === "Medium") return "badge-medium";
    return "badge-low";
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
      return iso;
    }
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(message, type = "") {
    const toast = document.createElement("div");
    toast.className = `toast ${type}`.trim();
    toast.textContent = message;
    els.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.remove();
    }, 3200);
  }

  /* =========================================================
     CENTRALIZED DATA & REPORTS
     ========================================================= */
  async function loadReportsOverview() {
    els.repFilterFields.classList.toggle("hidden", els.repScope.value !== "filtered");

    const currentStaff = els.repStaff.value;
    els.repStaff.innerHTML =
      '<option value="">All Staff Members</option>' +
      state.adminStaff
        .map(
          (s) =>
            `<option value="${escapeHtml(s.id)}">${escapeHtml(s.fullName)} (${escapeHtml(s.team)})</option>`
        )
        .join("");
    if (currentStaff) els.repStaff.value = currentStaff;

    const { ok, data } = await apiFetch("/api/admin/reports/overview");
    if (!ok) {
      showToast(data.error || "Unable to load reports overview.", "error");
      return;
    }

    state.repOverview = data;
    els.repTotalDatasets.textContent = String(data.totalDatasets || 0);
    els.repTotalRecords.textContent = String(data.totalRecords || 0);
    els.repLastExport.textContent = state.repLastExport || "No exports yet";
    renderReportsDatasets();
    await loadReportsPreview();
  }

  function renderReportsDatasets() {
    if (!state.repOverview || !Array.isArray(state.repOverview.datasets)) return;
    const allIds = state.repOverview.datasets.map((d) => d.id);
    els.repSelectAllBtn.textContent =
      state.repSelectedDatasets.length === allIds.length ? "Reset Selection" : "Select All";

    els.repDatasetsList.innerHTML = state.repOverview.datasets
      .map((d) => {
        const isChecked = state.repSelectedDatasets.includes(d.id);
        return `
          <label class="report-dataset-item ${isChecked ? "selected" : ""}">
            <div class="report-dataset-left">
              <input type="checkbox" data-rep-dataset="${escapeHtml(d.id)}" ${isChecked ? "checked" : ""} />
              <div>
                <strong>${escapeHtml(d.label)}</strong>
                <span>${escapeHtml(d.description)}</span>
              </div>
            </div>
            <span class="report-dataset-count">${d.count} records</span>
          </label>
        `;
      })
      .join("");
  }

  function buildReportQueryParams() {
    const params = new URLSearchParams();
    params.set("datasets", state.repSelectedDatasets.join(","));
    params.set("scope", els.repScope.value);
    if (els.repScope.value === "filtered") {
      if (els.repDateFrom.value) params.set("dateFrom", els.repDateFrom.value);
      if (els.repDateTo.value) params.set("dateTo", els.repDateTo.value);
      if (els.repStatus.value) params.set("status", els.repStatus.value);
      if (els.repPriority.value) params.set("priority", els.repPriority.value);
      if (els.repTeam.value) params.set("team", els.repTeam.value);
      if (els.repStaff.value) params.set("staffId", els.repStaff.value);
    }
    return params;
  }

  async function loadReportsPreview() {
    const params = buildReportQueryParams();
    const { ok, data } = await apiFetch(`/api/admin/reports/preview?${params.toString()}`);
    if (!ok) {
      showToast(data.error || "Unable to preview export.", "error");
      return;
    }

    els.repPrevDatasets.textContent = (data.selectedDatasets || [])
      .map((d) => `${d.label} (${d.recordCount})`)
      .join(", ");

    const f = data.appliedFilters || {};
    const activeFilters = [];
    if (f.scope === "filtered") {
      if (f.dateFrom || f.dateTo) activeFilters.push(`${f.dateFrom || "Start"} to ${f.dateTo || "Now"}`);
      if (f.status) activeFilters.push(`Status: ${f.status}`);
      if (f.priority) activeFilters.push(`Priority: ${f.priority}`);
      if (f.team) activeFilters.push(`Team: ${f.team}`);
      if (f.staffId) activeFilters.push(`Staff #${f.staffId}`);
    }
    els.repPrevFilters.textContent =
      activeFilters.length > 0 ? activeFilters.join(" · ") : "All records";
    els.repPrevCount.textContent = String(data.totalRecords || 0);
    els.repPrevFilename.textContent = data.expectedFilename || "fixora-export.csv";
    els.admExportCsvBtn.textContent =
      (data.selectedDatasets || []).length > 1 ? "EXPORT CSV (ZIP)" : "EXPORT CSV";
  }

  async function handleExportReports() {
    const params = buildReportQueryParams();
    setButtonLoading(els.admExportCsvBtn, true, "Exporting...");
    try {
      const headers = {};
      const adminToken = getStoredAdminToken();
      if (adminToken) headers["X-Admin-Token"] = adminToken;

      const res = await fetch(`/api/admin/reports/export?${params.toString()}`, {
        method: "GET",
        headers,
        credentials: "same-origin"
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || "Export failed.", "error");
        return;
      }

      const disp = res.headers.get("Content-Disposition") || "";
      const match = disp.match(/filename="([^"]+)"/);
      const filename = match ? match[1] : els.repPrevFilename.textContent || "fixora-export.csv";

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      state.repLastExport = `${filename} (${formatRelativeTime(new Date().toISOString())})`;
      els.repLastExport.textContent = state.repLastExport;
      showToast(`Exported ${filename}`, "success");
    } finally {
      setButtonLoading(els.admExportCsvBtn, false);
    }
  }

  /* =========================================================
     IN-APP NOTIFICATIONS (BELL, DROPDOWN, PAGE & POLLING)
     ========================================================= */
  function startNotifPolling() {
    stopNotifPolling();
    state.notifPollTimer = setInterval(() => {
      if (document.visibilityState === "visible" && state.currentUser && !state.mustChangePassword) {
        pollUnreadNotifications();
      }
    }, 30000);
  }

  function stopNotifPolling() {
    if (state.notifPollTimer) {
      clearInterval(state.notifPollTimer);
      state.notifPollTimer = null;
    }
  }

  async function pollUnreadNotifications() {
    if (state.notifPollingInFlight) return;
    state.notifPollingInFlight = true;
    try {
      const { ok, data } = await apiFetch("/api/notifications/unread-count");
      if (!ok) return;
      const nextCount = Number(data.unreadCount) || 0;
      const changed = nextCount !== state.notifUnreadCount;
      state.notifUnreadCount = nextCount;
      renderNotifBadges();
      if (changed) {
        await loadDropdownNotifications();
        if (isNotificationsPageVisible()) {
          await loadNotificationsPage();
        }
      }
    } finally {
      state.notifPollingInFlight = false;
    }
  }

  function isNotificationsPageVisible() {
    return (
      !els.stuSecNotifications.classList.contains("hidden") ||
      !els.admSecNotifications.classList.contains("hidden")
    );
  }

  function toggleNotifDropdown() {
    const isHidden = els.notifDropdown.classList.contains("hidden");
    if (isHidden) {
      els.notifDropdown.classList.remove("hidden");
      els.notifBellBtn.setAttribute("aria-expanded", "true");
      loadDropdownNotifications();
    } else {
      closeNotifDropdown();
    }
  }

  function closeNotifDropdown() {
    if (!els.notifDropdown) return;
    els.notifDropdown.classList.add("hidden");
    els.notifBellBtn.setAttribute("aria-expanded", "false");
  }

  async function loadDropdownNotifications() {
    if (!state.currentUser || state.mustChangePassword) return;
    if (!state.notifDropdownLoadedOnce) {
      els.notifDdEmpty.textContent = "Loading notifications...";
      els.notifDdEmpty.classList.remove("hidden");
      els.notifDdList.classList.add("hidden");
    }
    const { ok, data } = await apiFetch("/api/notifications?limit=8&page=1");
    if (!ok) {
      if (!state.notifDropdownLoadedOnce) {
        els.notifDdEmpty.textContent = data.error || "Unable to load notifications.";
        els.notifDdEmpty.classList.remove("hidden");
      }
      return;
    }
    state.notifDropdownLoadedOnce = true;
    state.notifUnreadCount = Number(data.unreadCount) || 0;
    state.notifDropdownItems = Array.isArray(data.notifications) ? data.notifications : [];
    renderNotifBadges();
    renderNotifDropdown();
  }

  function buildSafeNotifContent(n) {
    const frag = document.createDocumentFragment();
    const iconWrap = document.createElement("span");
    iconWrap.innerHTML = renderNotifTypeIcon(n.type);
    frag.appendChild(iconWrap.firstElementChild);

    const body = document.createElement("div");
    body.className = "notif-item-body";

    const top = document.createElement("div");
    top.className = "notif-item-top";

    const titleSpan = document.createElement("span");
    titleSpan.className = "notif-item-title";
    titleSpan.textContent = n.title || "";
    if (n.relatedComplaintId) {
      const tag = document.createElement("span");
      tag.className = "notif-complaint-tag";
      tag.textContent = `#${n.relatedComplaintId}`;
      titleSpan.appendChild(tag);
    }
    top.appendChild(titleSpan);

    if (!n.isRead) {
      const dot = document.createElement("span");
      dot.className = "notif-unread-dot";
      dot.setAttribute("aria-label", "Unread");
      top.appendChild(dot);
    }

    const msg = document.createElement("p");
    msg.className = "notif-item-msg";
    msg.textContent = n.message || "";

    const time = document.createElement("span");
    time.className = "notif-item-time";
    time.textContent = formatRelativeTime(n.createdAt);

    body.appendChild(top);
    body.appendChild(msg);
    body.appendChild(time);
    frag.appendChild(body);
    return frag;
  }

  async function loadNotificationsPage() {
    if (!state.currentUser || state.mustChangePassword) return;
    const isAdmin = state.currentUser.role === "admin";
    const listEl = isAdmin ? els.admNotifList : els.stuNotifList;
    const emptyEl = isAdmin ? els.admNotifEmpty : els.stuNotifEmpty;
    const pagEl = isAdmin ? els.admNotifPagination : els.stuNotifPagination;
    const pageInfoEl = isAdmin ? els.admNotifPageInfo : els.stuNotifPageInfo;
    const prevBtn = isAdmin ? els.admNotifPrevBtn : els.stuNotifPrevBtn;
    const nextBtn = isAdmin ? els.admNotifNextBtn : els.stuNotifNextBtn;

    emptyEl.textContent = "Loading notifications...";
    emptyEl.classList.remove("hidden");
    listEl.classList.add("hidden");

    const params = new URLSearchParams({
      filter: state.notifPageFilter,
      type: state.notifPageType,
      page: String(state.notifPagination.page),
      limit: String(state.notifPagination.limit)
    });
    const { ok, data } = await apiFetch(`/api/notifications?${params.toString()}`);
    if (!ok) {
      emptyEl.textContent = data.error || "Unable to load notifications. Please try again.";
      emptyEl.classList.remove("hidden");
      showToast(data.error || "Unable to load notifications.", "error");
      return;
    }

    state.notifUnreadCount = Number(data.unreadCount) || 0;
    state.notifPageItems = Array.isArray(data.notifications) ? data.notifications : [];
    state.notifPagination = data.pagination || state.notifPagination;
    renderNotifBadges();

    listEl.replaceChildren();
    if (state.notifPageItems.length === 0) {
      listEl.classList.add("hidden");
      emptyEl.textContent = "You're all caught up! No notifications to show.";
      emptyEl.classList.remove("hidden");
    } else {
      emptyEl.classList.add("hidden");
      listEl.classList.remove("hidden");
      const frag = document.createDocumentFragment();
      for (const n of state.notifPageItems) {
        const row = document.createElement("div");
        row.className = `notif-page-row ${n.isRead ? "" : "unread"}`.trim();

        const main = document.createElement("div");
        main.className = "notif-page-main";
        main.dataset.notifId = n.id;
        main.dataset.complaintId = n.relatedComplaintId || "";
        main.dataset.unread = n.isRead ? "false" : "true";
        main.dataset.hasComplaintType = n.type !== "general" ? "true" : "false";
        main.appendChild(buildSafeNotifContent(n));

        const actions = document.createElement("div");
        actions.className = "notif-page-actions";
        if (!n.isRead) {
          const btn = document.createElement("button");
          btn.className = "btn btn-soft btn-sm";
          btn.type = "button";
          btn.dataset.notifMarkRead = n.id;
          btn.textContent = "Mark Read";
          actions.appendChild(btn);
        }

        row.appendChild(main);
        row.appendChild(actions);
        frag.appendChild(row);
      }
      listEl.appendChild(frag);
    }

    if (state.notifPagination.totalPages > 1) {
      pagEl.classList.remove("hidden");
      pageInfoEl.textContent = `Page ${state.notifPagination.page} of ${state.notifPagination.totalPages}`;
      prevBtn.disabled = state.notifPagination.page <= 1;
      nextBtn.disabled = state.notifPagination.page >= state.notifPagination.totalPages;
    } else {
      pagEl.classList.add("hidden");
    }
  }

  function syncNotifFilterPills() {
    [els.stuNotifFilterPills, els.admNotifFilterPills].forEach((container) => {
      if (!container) return;
      container.querySelectorAll("[data-notif-filter]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.notifFilter === state.notifPageFilter);
      });
    });
  }

  function renderNotifBadges() {
    const count = state.notifUnreadCount;
    if (count > 0) {
      els.notifUnreadBadge.textContent = count > 99 ? "99+" : String(count);
      els.notifUnreadBadge.classList.remove("hidden");
      els.notifDdUnreadPill.textContent = `${count} unread`;
      els.notifDdUnreadPill.classList.remove("hidden");
    } else {
      els.notifUnreadBadge.classList.add("hidden");
      els.notifDdUnreadPill.classList.add("hidden");
    }
  }

  function renderNotifDropdown() {
    els.notifDdList.replaceChildren();
    if (state.notifDropdownItems.length === 0) {
      els.notifDdList.classList.add("hidden");
      els.notifDdEmpty.textContent = "You're all caught up!";
      els.notifDdEmpty.classList.remove("hidden");
      return;
    }
    els.notifDdEmpty.classList.add("hidden");
    els.notifDdList.classList.remove("hidden");
    const frag = document.createDocumentFragment();
    for (const n of state.notifDropdownItems) {
      const btn = document.createElement("button");
      btn.className = `notif-item ${n.isRead ? "" : "unread"}`.trim();
      btn.type = "button";
      btn.dataset.notifId = n.id;
      btn.dataset.complaintId = n.relatedComplaintId || "";
      btn.dataset.unread = n.isRead ? "false" : "true";
      btn.dataset.hasComplaintType = n.type !== "general" ? "true" : "false";
      btn.appendChild(buildSafeNotifContent(n));
      frag.appendChild(btn);
    }
    els.notifDdList.appendChild(frag);
  }

  async function refreshAdminComplaintsAndLeaderboard() {
    const [complaintsRes, lbRes] = await Promise.all([
      apiFetch("/api/admin/complaints"),
      apiFetch(`/api/admin/leaderboard?period=${encodeURIComponent(state.adminLeaderboardPeriod)}`)
    ]);
    if (complaintsRes.ok && Array.isArray(complaintsRes.data.complaints)) {
      state.adminComplaints = complaintsRes.data.complaints;
    }
    if (lbRes.ok) {
      if (Array.isArray(lbRes.data.leaderboard)) state.adminLeaderboard = lbRes.data.leaderboard;
      if (lbRes.data.summary) state.adminPerfSummary = lbRes.data.summary;
    }
  }

  async function refreshAdminStaffAndLeaderboard() {
    const [staffRes, lbRes] = await Promise.all([
      apiFetch("/api/admin/staff"),
      apiFetch(`/api/admin/leaderboard?period=${encodeURIComponent(state.adminLeaderboardPeriod)}`)
    ]);
    if (staffRes.ok && Array.isArray(staffRes.data.staff)) {
      state.adminStaff = staffRes.data.staff;
    }
    if (lbRes.ok) {
      if (Array.isArray(lbRes.data.leaderboard)) state.adminLeaderboard = lbRes.data.leaderboard;
      if (lbRes.data.summary) state.adminPerfSummary = lbRes.data.summary;
    }
  }

  async function refreshAdminLocationsOnly() {
    const locRes = await apiFetch("/api/admin/locations");
    if (locRes.ok && Array.isArray(locRes.data.locations)) {
      state.adminLocations = locRes.data.locations;
      state.adminLocationsSummary =
        locRes.data.summary || { totalLocations: 0, activeQrCodes: 0, totalQrComplaints: 0 };
    }
  }

  async function markNotificationRead(id) {
    const strId = String(id);
    const prevCount = state.notifUnreadCount;
    const prevDropdown = state.notifDropdownItems;
    const prevPage = state.notifPageItems;
    const wasUnread =
      prevDropdown.some((n) => n.id === strId && !n.isRead) ||
      prevPage.some((n) => n.id === strId && !n.isRead);

    if (wasUnread && state.notifUnreadCount > 0) {
      state.notifUnreadCount -= 1;
    }
    state.notifDropdownItems = prevDropdown.map((n) =>
      n.id === strId ? { ...n, isRead: true } : n
    );
    state.notifPageItems = prevPage.map((n) =>
      n.id === strId ? { ...n, isRead: true } : n
    );
    renderNotifBadges();
    renderNotifDropdown();

    const { ok, data } = await apiFetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: "PATCH"
    });
    if (!ok) {
      state.notifUnreadCount = prevCount;
      state.notifDropdownItems = prevDropdown;
      state.notifPageItems = prevPage;
      renderNotifBadges();
      renderNotifDropdown();
      showToast(data.error || "Could not mark notification as read.", "error");
      return;
    }
    state.notifUnreadCount = Number(data.unreadCount) || 0;
    renderNotifBadges();
    if (isNotificationsPageVisible()) {
      await loadNotificationsPage();
    }
  }

  async function markAllNotificationsRead() {
    if (state.notifMarkAllInFlight) return;
    state.notifMarkAllInFlight = true;
    const prevCount = state.notifUnreadCount;
    const prevDropdown = state.notifDropdownItems;
    const prevPage = state.notifPageItems;

    state.notifUnreadCount = 0;
    state.notifDropdownItems = prevDropdown.map((n) => ({ ...n, isRead: true }));
    state.notifPageItems = prevPage.map((n) => ({ ...n, isRead: true }));
    renderNotifBadges();
    renderNotifDropdown();

    try {
      const { ok, data } = await apiFetch("/api/notifications/mark-all-read", {
        method: "POST"
      });
      if (!ok) {
        state.notifUnreadCount = prevCount;
        state.notifDropdownItems = prevDropdown;
        state.notifPageItems = prevPage;
        renderNotifBadges();
        renderNotifDropdown();
        showToast(data.error || "Unable to mark notifications as read.", "error");
        return;
      }
      if (isNotificationsPageVisible()) {
        await loadNotificationsPage();
      }
      showToast("All notifications marked as read.", "success");
    } finally {
      state.notifMarkAllInFlight = false;
    }
  }

  function renderNotifTypeIcon(type) {
    let cls = "";
    let path = '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>';
    if (type === "new_qr_complaint") {
      cls = "qr";
      path = '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM17 17h4v4h-4z"/>';
    } else if (type === "status_updated" || type === "resolver_assigned") {
      cls = "resolved";
      path = '<polyline points="20 6 9 17 4 12"/>';
    } else if (type === "admin_remark") {
      cls = "remark";
      path = '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>';
    } else if (type === "team_assigned") {
      path = '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>';
    }
    return `<span class="notif-type-icon ${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">${path}</svg></span>`;
  }

  function formatRelativeTime(iso) {
    try {
      const ts = new Date(iso).getTime();
      const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
      if (diffSec < 45) return "Just now";
      const diffMin = Math.floor(diffSec / 60);
      if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? "" : "s"} ago`;
      const diffHr = Math.floor(diffMin / 60);
      if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? "" : "s"} ago`;
      const diffDays = Math.floor(diffHr / 24);
      if (diffDays === 1) return "Yesterday";
      if (diffDays < 7) return `${diffDays} days ago`;
      return formatDate(iso);
    } catch {
      return iso;
    }
  }
})();
