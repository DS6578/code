import {
  createPatient,
  getAllPatients,
  getCurrentQueuePosition,
  getElapsedMinutes,
  getEstimatedWait,
  getStatusCounts,
  initializeStorage,
  sortPatientsByStatus,
  updatePatientStatus,
} from "./store.js";

const FILTERS = ["all", "waiting", "in_progress", "complete", "no_show"];
const FILTER_LABELS = {
  all: "All",
  waiting: "Waiting",
  in_progress: "In Progress",
  complete: "Complete",
  no_show: "No Show",
};

const STATUS_BADGES = {
  waiting: { label: "Waiting", icon: "●", className: "status-waiting" },
  in_progress: {
    label: "In Progress",
    icon: "●",
    className: "status-inprogress",
  },
  complete: { label: "Complete", icon: "✓", className: "status-complete" },
  no_show: { label: "No Show", icon: "—", className: "status-noshow" },
};

const app = document.getElementById("app");
const announcer = document.getElementById("sr-announcer");
const channel =
  "BroadcastChannel" in window ? new BroadcastChannel("orion-queue") : null;

const state = {
  route: parseRoute(),
  patients: [],
  filter: "all",
  form: {
    firstName: "",
    lastName: "",
  },
  invalidUntil: {
    firstName: 0,
    lastName: 0,
  },
  submitLockedUntil: 0,
  confirmationEndsAt: 0,
  openMenuId: null,
  toast: null,
  queueScrollTop: 0,
  viewportHeight: window.innerHeight,
  recentPatientIds: new Set(),
  recentIdTimers: new Map(),
  secretTapTimes: [],
  initialized: false,
  scrollFrame: 0,
};

function parseRoute() {
  const rawHash = window.location.hash.replace(/^#/, "") || "";
  const hash = rawHash.startsWith("/") ? rawHash : rawHash ? `/${rawHash}` : "";
  const pathname = window.location.pathname || "/";
  const fallbackPath = pathname === "/" ? "/" : pathname;
  const candidate = hash || fallbackPath;

  if (candidate === "/" || candidate === "") {
    return { name: "checkin" };
  }

  if (candidate === "/dashboard") {
    return { name: "dashboard" };
  }

  const confirmationMatch = candidate.match(/^\/confirmation\/([^/]+)$/);
  if (confirmationMatch) {
    return {
      name: "confirmation",
      patientId: decodeURIComponent(confirmationMatch[1]),
    };
  }

  return { name: "checkin" };
}

function getHashPath(route = state.route) {
  if (route.name === "dashboard") {
    return "/dashboard";
  }

  if (route.name === "confirmation") {
    return `/confirmation/${route.patientId}`;
  }

  return "/";
}

function navigate(path) {
  const nextHash = `#${path}`;
  if (window.location.hash === nextHash) {
    state.route = parseRoute();
    if (state.route.name === "confirmation") {
      state.confirmationEndsAt = Date.now() + 8000;
    }
    render();
    return;
  }

  window.location.hash = path;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeName(value) {
  return value.trim().replace(/\s+/g, " ");
}

function formatName(value) {
  return normalizeName(value)
    .split(" ")
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1).toLowerCase())
    .join(" ");
}

function truncate(value, maxLength = 24) {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength - 1)}…`;
}

function formatClockTime(date = new Date()) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatDateLabel(date = new Date()) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(date);
}

function formatShortTime(isoTime) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(isoTime));
}

function getCheckInUrl() {
  const current = new URL(window.location.href);
  current.hash = "#/";
  return current.toString();
}

function getQrUrl() {
  const checkInUrl = encodeURIComponent(getCheckInUrl());
  return `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${checkInUrl}`;
}

function showToast(message) {
  state.toast = { id: crypto.randomUUID(), message };
  render();
  window.clearTimeout(showToast.timeoutId);
  showToast.timeoutId = window.setTimeout(() => {
    state.toast = null;
    render();
  }, 3200);
}

function announce(message) {
  announcer.textContent = "";
  window.setTimeout(() => {
    announcer.textContent = message;
  }, 30);
}

async function playChime() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    return;
  }

  try {
    playChime.context ||= new AudioContextClass();
    const context = playChime.context;

    if (context.state === "suspended") {
      await context.resume();
    }

    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(440, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.02);
    gain.gain.setValueAtTime(0.18, now + 0.1);
    gain.gain.linearRampToValueAtTime(0.0001, now + 0.15);

    oscillator.connect(gain);
    gain.connect(context.destination);

    oscillator.start(now);
    oscillator.stop(now + 0.16);
  } catch (error) {
    console.error("Unable to play notification chime", error);
  }
}

function vibrateIfAvailable() {
  if (navigator.vibrate) {
    navigator.vibrate(100);
  }
}

function restoreQueueScroll() {
  const queue = app.querySelector("[data-role='queue-scroll']");
  if (queue) {
    queue.scrollTop = state.queueScrollTop;
  }
}

function refreshCheckInForm() {
  if (state.route.name !== "checkin") {
    return false;
  }

  const firstNameInput = app.querySelector("#first-name");
  const lastNameInput = app.querySelector("#last-name");
  const submitButton = app.querySelector(".checkin-submit");

  if (!firstNameInput || !lastNameInput || !submitButton) {
    return false;
  }

  const firstNameInvalid = Date.now() < state.invalidUntil.firstName;
  const lastNameInvalid = Date.now() < state.invalidUntil.lastName;
  const disabled =
    Date.now() < state.submitLockedUntil ||
    !normalizeName(state.form.firstName) ||
    !normalizeName(state.form.lastName);

  firstNameInput.value = state.form.firstName;
  lastNameInput.value = state.form.lastName;
  firstNameInput.className = `text-input ${firstNameInvalid ? "input-invalid shake" : ""}`.trim();
  lastNameInput.className = `text-input ${lastNameInvalid ? "input-invalid shake" : ""}`.trim();
  submitButton.disabled = disabled;
  return true;
}

function updateClockDisplay() {
  const now = new Date();
  const timeNode = app.querySelector("[data-role='clock-time']");
  const dateNode = app.querySelector("[data-role='clock-date']");

  if (timeNode) {
    timeNode.textContent = formatClockTime(now);
  }

  if (dateNode) {
    dateNode.textContent = formatDateLabel(now);
  }
}

function updateConfirmationCountdown() {
  if (state.route.name !== "confirmation" || !state.confirmationEndsAt) {
    return;
  }

  const remainingMs = state.confirmationEndsAt - Date.now();
  if (remainingMs <= 0) {
    navigate("/");
    return;
  }

  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const progress = remainingMs / 8000;
  const circumference = 87.96;
  const offset = circumference * (1 - progress);

  const textNode = app.querySelector("[data-role='countdown-seconds']");
  const ringNode = app.querySelector("[data-role='countdown-ring']");

  if (textNode) {
    textNode.textContent = String(remainingSeconds);
  }

  if (ringNode) {
    ringNode.style.strokeDashoffset = `${offset}`;
  }
}

function addRecentPatient(id) {
  state.recentPatientIds.add(id);
  const existingTimer = state.recentIdTimers.get(id);
  if (existingTimer) {
    window.clearTimeout(existingTimer);
  }

  const timeoutId = window.setTimeout(() => {
    state.recentPatientIds.delete(id);
    state.recentIdTimers.delete(id);
    if (state.route.name === "dashboard") {
      render();
    }
  }, 1400);

  state.recentIdTimers.set(id, timeoutId);
}

function postMessage(type, payload = {}) {
  if (channel) {
    channel.postMessage({ type, payload, sentAt: Date.now() });
  }
}

async function syncPatients({ silent = false } = {}) {
  const didReset = await initializeStorage();
  if (didReset && state.initialized) {
    showToast("Queue reset for the new day.");
    postMessage("reset");
  }

  const nextPatients = await getAllPatients();
  const previousWaitingIds = new Set(
    state.patients
      .filter((patient) => patient.status === "waiting")
      .map((patient) => patient.id),
  );

  const newWaitingPatients = state.initialized
    ? nextPatients.filter(
        (patient) =>
          patient.status === "waiting" && !previousWaitingIds.has(patient.id),
      )
    : [];

  state.patients = nextPatients;
  state.initialized = true;

  if (!silent && newWaitingPatients.length > 0) {
    newWaitingPatients.forEach((patient) => addRecentPatient(patient.id));

    if (state.route.name === "dashboard") {
      playChime();
      vibrateIfAvailable();
      announce(
        newWaitingPatients.length === 1
          ? `New patient checked in: ${newWaitingPatients[0].firstName} ${newWaitingPatients[0].lastName}.`
          : `${newWaitingPatients.length} new patients checked in.`,
      );
    }
  }

  if (
    state.route.name === "confirmation" &&
    !state.patients.some((patient) => patient.id === state.route.patientId)
  ) {
    navigate("/");
    return;
  }

  if (state.route.name === "checkin" && !state.toast) {
    if (refreshCheckInForm()) {
      return;
    }
  }

  render();
}

function getFilteredCounts() {
  const counts = getStatusCounts(state.patients);
  return {
    all: state.patients.length,
    ...counts,
  };
}

function getQueueItems() {
  const grouped = sortPatientsByStatus(state.patients);

  if (state.filter !== "all") {
    return grouped[state.filter].map((patient) => ({
      type: "patient",
      key: patient.id,
      patient,
    }));
  }

  return ["waiting", "in_progress", "complete", "no_show"].flatMap((status) => {
    const patients = grouped[status];
    if (!patients.length) {
      return [];
    }

    return [
      {
        type: "header",
        key: `header-${status}`,
        label: FILTER_LABELS[status],
      },
      ...patients.map((patient) => ({
        type: "patient",
        key: patient.id,
        patient,
      })),
    ];
  });
}

function getQueueViewportHeight() {
  return window.innerWidth < 768
    ? Math.max(260, state.viewportHeight - 212)
    : Math.max(320, state.viewportHeight - 156);
}

function getItemHeight(item) {
  if (item.type === "header") {
    return 28;
  }

  return window.innerWidth < 768 ? 182 : 102;
}

function getVisibleQueueWindow(items) {
  const patientCount = items.filter((item) => item.type === "patient").length;
  if (patientCount <= 50) {
    return {
      virtualized: false,
      visibleItems: items,
      topPadding: 0,
      bottomPadding: 0,
    };
  }

  const viewportHeight = getQueueViewportHeight();
  const overscan = window.innerWidth < 768 ? 5 : 7;
  const heights = items.map((item) => getItemHeight(item));
  const buffer = overscan * 100;

  let startIndex = 0;
  let topPadding = 0;

  while (
    startIndex < items.length &&
    topPadding + heights[startIndex] < state.queueScrollTop - buffer
  ) {
    topPadding += heights[startIndex];
    startIndex += 1;
  }

  let endIndex = startIndex;
  let visibleHeight = 0;

  while (
    endIndex < items.length &&
    visibleHeight < viewportHeight + buffer * 2
  ) {
    visibleHeight += heights[endIndex];
    endIndex += 1;
  }

  const totalHeight = heights.reduce((sum, height) => sum + height, 0);
  const bottomPadding = Math.max(
    0,
    totalHeight - topPadding - visibleHeight,
  );

  return {
    virtualized: true,
    visibleItems: items.slice(startIndex, endIndex),
    topPadding,
    bottomPadding,
  };
}

function getWaitLine(patient) {
  const now = Date.now();

  if (patient.status === "waiting") {
    return `Waiting ${getElapsedMinutes(
      patient.queueEnteredAt || patient.checkInTime,
      now,
    )}m`;
  }

  if (patient.status === "in_progress") {
    return `In progress ${getElapsedMinutes(patient.statusChangedAt, now)}m`;
  }

  if (patient.status === "complete") {
    return `Completed ${getElapsedMinutes(patient.statusChangedAt, now)}m ago`;
  }

  return `Marked no show ${getElapsedMinutes(patient.statusChangedAt, now)}m ago`;
}

function getActionForPatient(patient) {
  if (patient.status === "waiting") {
    return {
      label: "Start Draw",
      nextStatus: "in_progress",
      className: "button-primary",
    };
  }

  if (patient.status === "in_progress") {
    return {
      label: "Complete",
      nextStatus: "complete",
      className: "button-success",
    };
  }

  if (patient.status === "no_show") {
    return {
      label: "Requeue",
      nextStatus: "waiting",
      className: "button-outline",
    };
  }

  return null;
}

function renderPatientCard(patient) {
  const badge = STATUS_BADGES[patient.status];
  const action = getActionForPatient(patient);
  const displayName = `${patient.firstName} ${patient.lastName}`;
  const queuePosition = getCurrentQueuePosition(patient, state.patients);
  const cardClasses = [
    "queue-card",
    state.recentPatientIds.has(patient.id) ? "queue-card-enter" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const menuItems =
    patient.status === "waiting"
      ? [
          {
            label: "Mark No Show",
            nextStatus: "no_show",
          },
        ]
      : patient.status === "in_progress"
        ? [
            {
              label: "Mark No Show",
              nextStatus: "no_show",
            },
            {
              label: "Move Back to Waiting",
              nextStatus: "waiting",
            },
          ]
        : [];

  return `
    <article class="${cardClasses}">
      <div class="queue-card-grid">
        <div class="queue-card-column queue-card-column-info">
          <div class="queue-card-name-row">
            <h3 class="queue-card-name" title="${escapeHtml(displayName)}">${escapeHtml(
              truncate(displayName),
            )}</h3>
            ${
              menuItems.length
                ? `
                  <div class="queue-overflow">
                    <button
                      type="button"
                      class="overflow-button"
                      data-action="toggle-menu"
                      data-patient-id="${patient.id}"
                      aria-label="Open patient options"
                      aria-expanded="${state.openMenuId === patient.id}"
                    >
                      ⋯
                    </button>
                    ${
                      state.openMenuId === patient.id
                        ? `
                          <div class="overflow-menu" role="menu">
                            ${menuItems
                              .map(
                                (item) => `
                                  <button
                                    type="button"
                                    class="overflow-menu-item"
                                    role="menuitem"
                                    data-action="set-status"
                                    data-patient-id="${patient.id}"
                                    data-next-status="${item.nextStatus}"
                                  >
                                    ${escapeHtml(item.label)}
                                  </button>
                                `,
                              )
                              .join("")}
                          </div>
                        `
                        : ""
                    }
                  </div>
                `
                : ""
            }
          </div>
          <div class="method-badge">${patient.checkInMethod === "mobile" ? "Mobile" : "Kiosk"}</div>
        </div>

        <div class="queue-card-column queue-card-column-timing">
          <div class="queue-card-meta queue-position-line">Queue #${queuePosition}</div>
          <div class="queue-card-meta queue-wait-line">${getWaitLine(patient)}</div>
          <div class="queue-card-time">Checked in ${formatShortTime(patient.checkInTime)}</div>
        </div>

        <div class="queue-card-column queue-card-column-status">
          <span class="status-badge ${badge.className}">
            <span aria-hidden="true">${badge.icon}</span>
            ${badge.label}
          </span>
          ${
            action
              ? `
                <button
                  type="button"
                  class="status-action ${action.className}"
                  data-action="set-status"
                  data-patient-id="${patient.id}"
                  data-next-status="${action.nextStatus}"
                >
                  ${action.label}
                </button>
              `
              : `<span class="status-action-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>
    </article>
  `;
}

function renderEmptyState() {
  if (state.filter === "all" && state.patients.length === 0) {
    return `
      <div class="empty-state">
        <div class="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <rect x="7" y="5" width="10" height="14" rx="2"></rect>
            <path d="M9 3h6"></path>
            <path d="M9 9h6"></path>
            <path d="M9 13h4"></path>
          </svg>
        </div>
        <p>No patients checked in yet today</p>
        <span>${formatClockTime(new Date())}</span>
      </div>
    `;
  }

  return `
    <div class="empty-state">
      <div class="empty-state-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <rect x="7" y="5" width="10" height="14" rx="2"></rect>
          <path d="M9 3h6"></path>
          <path d="M9 9h6"></path>
          <path d="M9 13h4"></path>
        </svg>
      </div>
      <p>No patients ${escapeHtml(FILTER_LABELS[state.filter].toLowerCase())}</p>
    </div>
  `;
}

function renderQueue() {
  const items = getQueueItems();
  if (!items.length) {
    return renderEmptyState();
  }

  const windowed = getVisibleQueueWindow(items);

  return `
    <div class="queue-list ${windowed.virtualized ? "queue-list-virtualized" : ""}">
      ${windowed.topPadding ? `<div style="height:${windowed.topPadding}px"></div>` : ""}
      ${windowed.visibleItems
        .map((item) =>
          item.type === "header"
            ? `<div class="queue-group-header">${escapeHtml(item.label)}</div>`
            : renderPatientCard(item.patient),
        )
        .join("")}
      ${windowed.bottomPadding ? `<div style="height:${windowed.bottomPadding}px"></div>` : ""}
    </div>
  `;
}

function renderCheckInPage() {
  const firstNameInvalid = Date.now() < state.invalidUntil.firstName;
  const lastNameInvalid = Date.now() < state.invalidUntil.lastName;
  const isDisabled =
    Date.now() < state.submitLockedUntil ||
    !normalizeName(state.form.firstName) ||
    !normalizeName(state.form.lastName);

  return `
    <section class="checkin-page">
      <div class="checkin-left-panel">
        <img
          src="./assets/orion-logo.svg"
          alt="Orion Laboratories"
          class="orion-logo"
          width="140"
          height="40"
        />
        <div class="checkin-copy">
          <h1>Welcome to Orion Labs</h1>
          <p>Please take a moment to sign in and we'll be right with you.</p>
        </div>

        <form class="checkin-form" data-form="checkin">
          <div class="section-label">Patient Check-In</div>
          <div class="input-stack">
            <label class="sr-only" for="first-name">First Name</label>
            <input
              id="first-name"
              name="firstName"
              type="text"
              class="text-input ${firstNameInvalid ? "input-invalid shake" : ""}"
              placeholder="First Name"
              value="${escapeHtml(state.form.firstName)}"
              autocapitalize="words"
              autocomplete="given-name"
              maxlength="80"
            />
            <label class="sr-only" for="last-name">Last Name</label>
            <input
              id="last-name"
              name="lastName"
              type="text"
              class="text-input ${lastNameInvalid ? "input-invalid shake" : ""}"
              placeholder="Last Name"
              value="${escapeHtml(state.form.lastName)}"
              autocapitalize="words"
              autocomplete="family-name"
              maxlength="80"
            />
          </div>

          <button type="submit" class="checkin-submit" ${isDisabled ? "disabled" : ""}>
            Check In
          </button>
        </form>

        <button
          type="button"
          class="secret-dashboard-target"
          data-action="secret-dashboard"
          tabindex="-1"
          aria-hidden="true"
        ></button>
      </div>

      <aside class="checkin-right-panel" aria-label="Mobile check-in option">
        <div class="qr-panel-content">
          <p class="qr-heading">Scan to check in on your phone</p>
          <img
            src="${getQrUrl()}"
            alt="QR code that opens the mobile check-in page"
            class="qr-code"
            width="200"
            height="200"
            referrerpolicy="no-referrer"
          />
          <p class="qr-helper">Or use the form on the left</p>
        </div>
      </aside>
    </section>
  `;
}

function renderConfirmationPage() {
  const patient = state.patients.find(
    (entry) => entry.id === state.route.patientId,
  );

  if (!patient) {
    return `
      <section class="confirmation-screen">
        <div class="confirmation-card missing-state">
          <h1>Check-in not found</h1>
          <p>This check-in is no longer available.</p>
          <button type="button" class="text-link" data-action="go-home">Back to check-in</button>
        </div>
      </section>
    `;
  }

  const estimatedWait = getEstimatedWait(state.patients);
  const queuePosition = getCurrentQueuePosition(patient, state.patients);
  const remainingMs = Math.max(0, state.confirmationEndsAt - Date.now());
  const remainingSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
  const circumference = 87.96;
  const offset = circumference * (1 - remainingMs / 8000);

  return `
    <section class="confirmation-screen" data-action="confirmation-reset">
      <div class="confirmation-card" role="alert">
        <div class="success-icon" aria-hidden="true">
          <svg viewBox="0 0 64 64">
            <circle class="success-ring" cx="32" cy="32" r="28"></circle>
            <path class="success-check" d="M20 33.5 28 41l16-18"></path>
          </svg>
        </div>

        <h1>You're Checked In!</h1>
        <p class="confirmation-copy">
          Welcome, <strong>${escapeHtml(
            patient.firstName,
          )}</strong>. Please have a seat and a team member will call your name shortly.
        </p>

        <div class="queue-info-card">
          <div class="queue-info-row">
            <span>Your position:</span>
            <strong>#${queuePosition}</strong>
          </div>
          <div class="queue-info-row">
            <span>Estimated wait:</span>
            <strong>${escapeHtml(estimatedWait.label)}</strong>
          </div>
        </div>

        <div class="countdown-wrap">
          <div class="countdown-ring-wrap" aria-hidden="true">
            <svg viewBox="0 0 32 32" class="countdown-svg">
              <circle class="countdown-track" cx="16" cy="16" r="14"></circle>
              <circle
                class="countdown-progress"
                cx="16"
                cy="16"
                r="14"
                data-role="countdown-ring"
                style="stroke-dasharray:${circumference};stroke-dashoffset:${offset};"
              ></circle>
            </svg>
            <span class="countdown-text" data-role="countdown-seconds">${remainingSeconds}</span>
          </div>
        </div>

        <button type="button" class="text-link confirmation-mobile-link" data-action="go-home">
          Check in another patient
        </button>
      </div>
    </section>
  `;
}

function renderDashboardPage() {
  const counts = getFilteredCounts();
  const statusCounts = getStatusCounts(state.patients);

  return `
    <section class="dashboard-page">
      <header class="dashboard-topbar">
        <div class="dashboard-topbar-left">
          <button type="button" class="kiosk-return" data-action="return-kiosk">
            ← Kiosk Mode
          </button>
          <img
            src="./assets/orion-logo.svg"
            alt="Orion Laboratories"
            class="dashboard-logo"
            width="100"
            height="28"
          />
        </div>

        <div class="dashboard-clock">
          <div class="clock-time" data-role="clock-time">${formatClockTime(new Date())}</div>
          <div class="clock-date" data-role="clock-date">${formatDateLabel(new Date())}</div>
        </div>

        <div class="dashboard-kpis">
          <div class="kpi waiting-kpi">${statusCounts.waiting} Waiting</div>
          <div class="kpi progress-kpi">${statusCounts.in_progress} In Progress</div>
          <div class="kpi complete-kpi">${statusCounts.complete} Complete</div>
          <div class="kpi noshow-kpi">${statusCounts.no_show} No Show</div>
        </div>
      </header>

      <div class="dashboard-filterbar">
        ${FILTERS.map(
          (filter) => `
            <button
              type="button"
              class="filter-chip ${state.filter === filter ? "active" : ""}"
              data-action="set-filter"
              data-filter="${filter}"
            >
              ${FILTER_LABELS[filter]} (${counts[filter]})
            </button>
          `,
        ).join("")}
      </div>

      <div
        class="dashboard-queue"
        data-role="queue-scroll"
        aria-live="polite"
      >
        ${renderQueue()}
      </div>
    </section>
  `;
}

function renderApp() {
  if (state.route.name === "dashboard") {
    return renderDashboardPage();
  }

  if (state.route.name === "confirmation") {
    return renderConfirmationPage();
  }

  return renderCheckInPage();
}

function render() {
  document.body.dataset.route = state.route.name;
  app.innerHTML = `
    ${renderApp()}
    ${
      state.toast
        ? `
          <div class="toast" role="status">
            ${escapeHtml(state.toast.message)}
          </div>
        `
        : ""
    }
  `;

  restoreQueueScroll();
  updateClockDisplay();
  updateConfirmationCountdown();
}

function scheduleValidationReset() {
  window.clearTimeout(scheduleValidationReset.timeoutId);
  scheduleValidationReset.timeoutId = window.setTimeout(() => {
    state.invalidUntil.firstName = 0;
    state.invalidUntil.lastName = 0;
    render();
  }, 2050);
}

async function handleCheckInSubmit() {
  const firstName = formatName(state.form.firstName);
  const lastName = formatName(state.form.lastName);
  const now = Date.now();

  if (now < state.submitLockedUntil) {
    return;
  }

  const missingFirst = !firstName;
  const missingLast = !lastName;

  if (missingFirst || missingLast) {
    if (missingFirst) {
      state.invalidUntil.firstName = now + 2000;
    }
    if (missingLast) {
      state.invalidUntil.lastName = now + 2000;
    }

    scheduleValidationReset();
    render();
    return;
  }

  state.submitLockedUntil = now + 2000;
  refreshCheckInForm();
  window.setTimeout(() => {
    if (!refreshCheckInForm()) {
      render();
    }
  }, 2050);

  try {
    const patient = await createPatient({
      firstName,
      lastName,
      checkInMethod: window.innerWidth < 768 ? "mobile" : "kiosk",
    });

    state.form.firstName = "";
    state.form.lastName = "";
    await syncPatients({ silent: true });
    postMessage("checkin", { patientId: patient.id });
    state.confirmationEndsAt = Date.now() + 8000;
    navigate(`/confirmation/${patient.id}`);
  } catch (error) {
    console.error("Unable to check in patient", error);
    showToast("Unable to check in right now.");
    render();
  }
}

async function handleStatusUpdate(patientId, nextStatus) {
  await updatePatientStatus(patientId, nextStatus);
  state.openMenuId = null;
  await syncPatients({ silent: true });
  postMessage("status-change", { patientId, nextStatus });
}

function handleAppClick(event) {
  if (!(event.target instanceof Element)) {
    return;
  }

  const hadOpenMenu = Boolean(state.openMenuId);
  const actionTarget = event.target.closest("[data-action]");

  if (!event.target.closest(".queue-overflow")) {
    state.openMenuId = null;
  }

  if (!actionTarget) {
    if (state.route.name === "confirmation") {
      navigate("/");
    } else if (hadOpenMenu) {
      render();
    }
    return;
  }

  const { action } = actionTarget.dataset;

  if (action === "secret-dashboard") {
    const now = Date.now();
    state.secretTapTimes = [...state.secretTapTimes, now].filter(
      (timestamp) => now - timestamp <= 1000,
    );

    if (state.secretTapTimes.length >= 3) {
      state.secretTapTimes = [];
      navigate("/dashboard");
    }
    return;
  }

  if (action === "go-home") {
    navigate("/");
    return;
  }

  if (action === "confirmation-reset") {
    navigate("/");
    return;
  }

  if (action === "return-kiosk") {
    const confirmed = window.confirm("Return to kiosk mode?");
    if (confirmed) {
      navigate("/");
    }
    return;
  }

  if (action === "set-filter") {
    state.filter = actionTarget.dataset.filter;
    state.queueScrollTop = 0;
    render();
    return;
  }

  if (action === "toggle-menu") {
    const patientId = actionTarget.dataset.patientId;
    state.openMenuId = state.openMenuId === patientId ? null : patientId;
    render();
    return;
  }

  if (action === "set-status") {
    const { patientId, nextStatus } = actionTarget.dataset;
    handleStatusUpdate(patientId, nextStatus);
    return;
  }
}

function handleInput(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) {
    return;
  }

  if (target.name === "firstName" || target.name === "lastName") {
    state.form[target.name] = target.value;
    if (normalizeName(target.value)) {
      state.invalidUntil[target.name] = 0;
    }
    refreshCheckInForm();
  }
}

function handleSubmit(event) {
  if (!(event.target instanceof HTMLFormElement)) {
    return;
  }

  if (event.target.dataset.form === "checkin") {
    event.preventDefault();
    handleCheckInSubmit();
  }
}

function handleHashChange() {
  state.route = parseRoute();
  state.openMenuId = null;
  state.queueScrollTop = 0;

  if (state.route.name === "confirmation") {
    state.confirmationEndsAt = Date.now() + 8000;
  } else {
    state.confirmationEndsAt = 0;
  }

  render();
}

function handleQueueScroll(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }

  if (target.dataset.role !== "queue-scroll") {
    return;
  }

  state.queueScrollTop = target.scrollTop;
  const queueItems = getQueueItems();
  const needsVirtualization =
    queueItems.filter((item) => item.type === "patient").length > 50;

  if (needsVirtualization) {
    if (state.scrollFrame) {
      return;
    }

    state.scrollFrame = window.requestAnimationFrame(() => {
      state.scrollFrame = 0;
      render();
    });
  }
}

function handleResize() {
  state.viewportHeight = window.innerHeight;
  render();
}

async function initializeApp() {
  if (!window.location.hash) {
    const route = parseRoute();
    window.location.replace(`${window.location.origin}${window.location.search}#${getHashPath(route)}`);
    return;
  }

  state.viewportHeight = window.innerHeight;
  state.route = parseRoute();

  await syncPatients({ silent: true });

  app.addEventListener("click", handleAppClick);
  app.addEventListener("input", handleInput);
  app.addEventListener("submit", handleSubmit);
  app.addEventListener("scroll", handleQueueScroll, true);

  window.addEventListener("hashchange", handleHashChange);
  window.addEventListener("resize", handleResize);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      syncPatients({ silent: true });
    }
  });

  if (channel) {
    channel.addEventListener("message", () => {
      syncPatients();
    });
  }

  window.setInterval(() => {
    updateClockDisplay();
    updateConfirmationCountdown();
  }, 1000);

  window.setInterval(() => {
    if (state.route.name === "dashboard") {
      render();
    }
  }, 30000);

  window.setInterval(() => {
    syncPatients();
  }, 3000);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch((error) => {
        console.error("Service worker registration failed", error);
      });
    });
  }
}

initializeApp();
