const STORAGE_KEY = "menu_gen_schemes";
const CURRENT_KEY = "menu_gen_current";

function _readSchemes() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function _writeSchemes(schemes) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(schemes));
}

function _readCurrent() {
  try {
    const raw = localStorage.getItem(CURRENT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function _writeCurrent(data) {
  if (data) {
    localStorage.setItem(CURRENT_KEY, JSON.stringify(data));
  } else {
    localStorage.removeItem(CURRENT_KEY);
  }
}

export function saveScheme(name, state, plan, note) {
  const schemes = _readSchemes();
  const now = Date.now();
  const existing = schemes.findIndex((s) => s.name === name);
  const entry = {
    name,
    note: note || "",
    createdAt: existing >= 0 ? schemes[existing].createdAt : now,
    updatedAt: now,
    state: { ...state, plan: null },
    plan
  };
  if (existing >= 0) {
    schemes[existing] = entry;
  } else {
    schemes.push(entry);
  }
  _writeSchemes(schemes);
  _notifySync();
  return entry;
}

export function deleteScheme(name) {
  const schemes = _readSchemes();
  const filtered = schemes.filter((s) => s.name !== name);
  _writeSchemes(filtered);
  _notifySync();
}

export function listSchemes() {
  return _readSchemes().map((s) => ({
    name: s.name,
    note: s.note || "",
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    mode: s.state?.mode,
    mealType: s.state?.mealType,
    people: s.state?.people
  }));
}

export function loadScheme(name) {
  const schemes = _readSchemes();
  return schemes.find((s) => s.name === name) ?? null;
}

export function renameScheme(oldName, newName) {
  const schemes = _readSchemes();
  const entry = schemes.find((s) => s.name === oldName);
  if (!entry) return false;
  if (schemes.some((s) => s.name === newName)) return false;
  entry.name = newName;
  entry.updatedAt = Date.now();
  _writeSchemes(schemes);
  _notifySync();
  return true;
}

export function updateSchemeNote(name, note) {
  const schemes = _readSchemes();
  const entry = schemes.find((s) => s.name === name);
  if (!entry) return false;
  entry.note = note || "";
  entry.updatedAt = Date.now();
  _writeSchemes(schemes);
  _notifySync();
  return true;
}

export function saveCurrent(state, plan) {
  _writeCurrent({ state: { ...state, plan: null }, plan });
}

export function loadCurrent() {
  return _readCurrent();
}

export function clearCurrent() {
  _writeCurrent(null);
}

export function exportAllData() {
  return {
    version: 1,
    exportedAt: Date.now(),
    schemes: _readSchemes(),
    current: _readCurrent()
  };
}

export function importAllData(data) {
  if (!data || data.version !== 1) return false;
  const existing = _readSchemes();
  const incoming = data.schemes || [];
  const existingNames = new Set(existing.map((s) => s.name));
  for (const s of incoming) {
    if (existingNames.has(s.name)) {
      const idx = existing.findIndex((e) => e.name === s.name);
      if (s.updatedAt > existing[idx].updatedAt) {
        existing[idx] = s;
      }
    } else {
      existing.push(s);
    }
  }
  _writeSchemes(existing);
  if (data.current) _writeCurrent(data.current);
  _notifySync();
  return true;
}

export function planToShareUrl(plan, state) {
  try {
    const payload = { s: { m: state.mode, p: state.people, a: state.appetite, ar: state.avoidRepeatLevel, mt: state.mealType }, pl: plan };
    const json = JSON.stringify(payload);
    const encoded = btoa(unescape(encodeURIComponent(json)));
    const base = location.href.split("?")[0].split("#")[0];
    return `${base}#share=${encoded}`;
  } catch {
    return null;
  }
}

export function parseShareUrl() {
  try {
    const hash = location.hash;
    if (!hash.startsWith("#share=")) return null;
    const encoded = hash.slice(7);
    const json = decodeURIComponent(escape(atob(encoded)));
    const payload = JSON.parse(json);
    if (!payload.s || !payload.pl) return null;
    return {
      state: {
        mode: payload.s.m,
        people: payload.s.p,
        appetite: payload.s.a,
        avoidRepeatLevel: payload.s.ar,
        mealType: payload.s.mt
      },
      plan: payload.pl
    };
  } catch {
    return null;
  }
}

export function clearShareHash() {
  if (location.hash.startsWith("#share=")) {
    history.replaceState(null, "", location.pathname + location.search);
  }
}

const _listeners = [];

export function onSyncChange(fn) {
  _listeners.push(fn);
}

function _notifySync() {
  for (const fn of _listeners) {
    try { fn(); } catch { /* ignore */ }
  }
}

window.addEventListener("storage", (e) => {
  if (e.key === STORAGE_KEY || e.key === CURRENT_KEY) {
    for (const fn of _listeners) {
      try { fn(); } catch { /* ignore */ }
    }
  }
});
