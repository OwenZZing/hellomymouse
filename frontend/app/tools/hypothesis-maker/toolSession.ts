const recoveryFields = [
  "step", "sessionId", "jobId", "provider", "model", "labFileCount", "refFileCount",
  "paperCount", "locale", "language", "bgLevel", "createdAt",
];
const tabFields = ["profile", "assignedProject", "profInstructions", "projects", "scanWarnings"];

function pick(source: object, keys: string[]) {
  return Object.fromEntries(Object.entries(source).filter(([key]) => keys.includes(key)));
}

export function removeRecovery(key: string, sessionId?: string): boolean {
  let cleared = true;
  for (const area of ["sessionStorage", "localStorage"] as const) {
    try {
      const storage = window[area];
      const raw = storage.getItem(key);
      if (sessionId && raw) {
        try {
          if (JSON.parse(raw).sessionId !== sessionId) continue;
        } catch {}
      }
      storage.removeItem(key);
    } catch {
      cleared = false;
    }
  }
  return cleared;
}

export function recoveryEnabled(flowKey: string) {
  return window.localStorage.getItem(flowKey + "_disabled") !== "1";
}

export function setRecoveryEnabled(flowKey: string, pendingKey: string, enabled: boolean): boolean {
  let updated = true;
  try {
    if (enabled) window.localStorage.removeItem(flowKey + "_disabled");
    else window.localStorage.setItem(flowKey + "_disabled", "1");
  } catch {
    updated = false;
  }
  if (enabled) return updated;
  const cleared = removeRecovery(pendingKey);
  return removeRecovery(flowKey) && cleared && updated;
}

export function saveRecovery(key: string, data: { sessionId: string; createdAt: number; step?: string }, flowKey = key) {
  try {
    if (!recoveryEnabled(flowKey)) return true;
    window.localStorage.setItem(key, JSON.stringify(pick(data, recoveryFields)));
    if (data.step) {
      if (data.step === "done") {
        window.sessionStorage.removeItem(key);
      } else {
        window.sessionStorage.setItem(key, JSON.stringify({
          sessionId: data.sessionId, ...pick(data, tabFields),
        }));
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function readRecovery<T>(key: string, pending = false): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      window.sessionStorage.removeItem(key);
      return null;
    }
    const saved = JSON.parse(raw);
    if (!saved?.sessionId || !Number.isFinite(saved.createdAt) || Date.now() - saved.createdAt >= 24 * 3600 * 1000) {
      removeRecovery(key);
      return null;
    }
    const unfinished = saved.step === "study" || (saved.studyJobId && saved.studyJobId === saved.jobId);
    if (unfinished && pending) {
      removeRecovery(key);
      return null;
    }
    if (unfinished) {
      saved.step = "configure";
      saved.jobId = "";
    }
    let draft = pick(saved, tabFields);
    try {
      const tab = JSON.parse(window.sessionStorage.getItem(key) || "null");
      if (tab?.sessionId === saved.sessionId) draft = pick(tab, tabFields);
    } catch {}
    const minimal = pick(saved, recoveryFields);
    const result = { ...minimal, ...draft };
    if (Object.keys(saved).some(field => !recoveryFields.includes(field)) || unfinished) {
      if (!saveRecovery(key, { ...result, sessionId: saved.sessionId, createdAt: saved.createdAt })) {
        window.localStorage.removeItem(key);
      }
    }
    return result as T;
  } catch {
    return null;
  }
}

export async function deleteSession(apiUrl: string, sessionId: string) {
  if (!sessionId) return "deleted";
  try {
    const response = await fetch(`${apiUrl}/api/session/delete`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: sessionId }), cache: "no-store",
      signal: AbortSignal.timeout?.(15000),
    });
    if (response.status === 409) return "busy";
    if (response.ok && (await response.json()).ok === true) return "deleted";
  } catch {}
  return "failed";
}
