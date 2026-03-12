const DB_NAME = "orion-check-in";
const STORE_NAME = "patients";
const DB_VERSION = 1;
const LAST_ACTIVE_DATE_KEY = "orion-last-active-date";

let dbPromise;

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function isoToMs(value) {
  return value ? new Date(value).getTime() : 0;
}

export function getDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function openDatabase() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  return dbPromise;
}

async function clearPatientsRaw() {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, "readwrite");
  transaction.objectStore(STORE_NAME).clear();
  await transactionDone(transaction);
}

async function getPatientRecord(id) {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, "readonly");
  const patient = await requestToPromise(transaction.objectStore(STORE_NAME).get(id));
  await transactionDone(transaction);
  return patient ?? null;
}

function closeOpenWaitSession(patient, endedAt) {
  const sessions = Array.isArray(patient.waitSessions) ? [...patient.waitSessions] : [];
  const openIndex = sessions.findIndex((session) => !session.endedAt);

  if (openIndex >= 0) {
    sessions[openIndex] = {
      ...sessions[openIndex],
      endedAt,
    };
  }

  return sessions;
}

function startWaitSession(patient, startedAt) {
  const sessions = Array.isArray(patient.waitSessions) ? [...patient.waitSessions] : [];
  sessions.push({ startedAt, endedAt: null });
  return sessions;
}

export async function initializeStorage() {
  await openDatabase();
  const today = getDateKey();
  const lastActiveDate = localStorage.getItem(LAST_ACTIVE_DATE_KEY);

  if (lastActiveDate !== today) {
    await clearPatientsRaw();
    localStorage.setItem(LAST_ACTIVE_DATE_KEY, today);
    return Boolean(lastActiveDate);
  }

  return false;
}

export async function getAllPatients() {
  await initializeStorage();
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, "readonly");
  const patients = await requestToPromise(transaction.objectStore(STORE_NAME).getAll());
  await transactionDone(transaction);
  return patients;
}

export async function getPatientById(id) {
  await initializeStorage();
  return getPatientRecord(id);
}

export async function clearPatients() {
  await clearPatientsRaw();
  localStorage.setItem(LAST_ACTIVE_DATE_KEY, getDateKey());
}

export async function createPatient({
  id = crypto.randomUUID(),
  firstName,
  lastName,
  checkInMethod,
}) {
  await initializeStorage();
  const patients = await getAllPatients();
  const waitingPatients = patients.filter((patient) => patient.status === "waiting");
  const now = new Date().toISOString();

  const patient = {
    id,
    firstName,
    lastName,
    status: "waiting",
    checkInTime: now,
    statusChangedAt: now,
    checkInMethod,
    queuePosition: waitingPatients.length + 1,
    queueEnteredAt: now,
    waitSessions: [{ startedAt: now, endedAt: null }],
  };

  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, "readwrite");
  transaction.objectStore(STORE_NAME).put(patient);
  await transactionDone(transaction);
  return patient;
}

export async function updatePatientStatus(id, nextStatus) {
  await initializeStorage();
  const patients = await getAllPatients();
  const patient = patients.find((entry) => entry.id === id);

  if (!patient || patient.status === nextStatus) {
    return patient ?? null;
  }

  const now = new Date().toISOString();
  const waitingPatients = patients.filter(
    (entry) => entry.status === "waiting" && entry.id !== id,
  );

  const updatedPatient = {
    ...patient,
    status: nextStatus,
    statusChangedAt: now,
  };

  if (patient.status === "waiting" && nextStatus !== "waiting") {
    updatedPatient.waitSessions = closeOpenWaitSession(patient, now);
  } else if (patient.status !== "waiting" && nextStatus === "waiting") {
    updatedPatient.waitSessions = startWaitSession(patient, now);
    updatedPatient.queueEnteredAt = now;
    updatedPatient.queuePosition = waitingPatients.length + 1;
  }

  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, "readwrite");
  transaction.objectStore(STORE_NAME).put(updatedPatient);
  await transactionDone(transaction);
  return updatedPatient;
}

export function getStatusCounts(patients) {
  return patients.reduce(
    (counts, patient) => {
      counts[patient.status] += 1;
      return counts;
    },
    {
      waiting: 0,
      in_progress: 0,
      complete: 0,
      no_show: 0,
    },
  );
}

export function getWaitingQueue(patients) {
  return [...patients]
    .filter((patient) => patient.status === "waiting")
    .sort((left, right) => {
      const leftTime = isoToMs(left.queueEnteredAt || left.checkInTime);
      const rightTime = isoToMs(right.queueEnteredAt || right.checkInTime);
      return leftTime - rightTime;
    });
}

export function getCurrentQueuePosition(patient, patients) {
  if (!patient) {
    return null;
  }

  const queue = getWaitingQueue(patients);
  const index = queue.findIndex((entry) => entry.id === patient.id);
  return index >= 0 ? index + 1 : patient.queuePosition;
}

export function sortPatientsByStatus(patients) {
  return {
    waiting: [...patients]
      .filter((patient) => patient.status === "waiting")
      .sort(
        (left, right) =>
          isoToMs(left.queueEnteredAt || left.checkInTime) -
          isoToMs(right.queueEnteredAt || right.checkInTime),
      ),
    in_progress: [...patients]
      .filter((patient) => patient.status === "in_progress")
      .sort((left, right) => isoToMs(left.statusChangedAt) - isoToMs(right.statusChangedAt)),
    complete: [...patients]
      .filter((patient) => patient.status === "complete")
      .sort((left, right) => isoToMs(right.statusChangedAt) - isoToMs(left.statusChangedAt)),
    no_show: [...patients]
      .filter((patient) => patient.status === "no_show")
      .sort((left, right) => isoToMs(right.statusChangedAt) - isoToMs(left.statusChangedAt)),
  };
}

export function getElapsedMinutes(startTime, now = Date.now()) {
  if (!startTime) {
    return 0;
  }

  const elapsed = Math.max(0, now - isoToMs(startTime));
  return Math.floor(elapsed / 60000);
}

export function getEstimatedWait(patients) {
  const closedSessions = patients.flatMap((patient) =>
    (patient.waitSessions || [])
      .filter((session) => session.startedAt && session.endedAt)
      .map((session) => ({
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        duration: Math.max(0, isoToMs(session.endedAt) - isoToMs(session.startedAt)),
      })),
  );

  if (closedSessions.length < 2) {
    return {
      hasEstimate: false,
      label: "a few minutes",
      minutes: null,
    };
  }

  const weighted = closedSessions
    .sort((left, right) => isoToMs(left.endedAt) - isoToMs(right.endedAt))
    .reduce(
      (accumulator, session, index) => {
        const weight = index + 1;
        accumulator.totalWeight += weight;
        accumulator.weightedDuration += session.duration * weight;
        return accumulator;
      },
      { totalWeight: 0, weightedDuration: 0 },
    );

  const averageMs = weighted.weightedDuration / weighted.totalWeight;
  const minutes = Math.max(1, Math.round(averageMs / 60000));

  return {
    hasEstimate: true,
    label: `${minutes} min`,
    minutes,
  };
}
