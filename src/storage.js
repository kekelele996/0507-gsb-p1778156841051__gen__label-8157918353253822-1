const STORAGE_VERSION = 1;
const DB_NAME = "menuGeneratorDB";
const DB_STORE = "plans";
const CHANNEL_NAME = "menuGeneratorSync";

class DataStorage {
  constructor() {
    this.db = null;
    this.channel = null;
    this.listeners = new Set();
    this.init();
  }

  async init() {
    this.migrateLocalStorage();
    await this.initIndexedDB();
    this.initBroadcastChannel();
  }

  migrateLocalStorage() {
    try {
      const version = localStorage.getItem("menuGeneratorVersion");
      if (!version) {
        const oldPlans = localStorage.getItem("menuPlans");
        if (oldPlans) {
          localStorage.setItem("menuGeneratorVersion", String(STORAGE_VERSION));
        }
      }
    } catch (e) {
      console.error("localStorage migration error:", e);
    }
  }

  initIndexedDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, STORAGE_VERSION);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        this.db = request.result;
        resolve(this.db);
      };
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          const store = db.createObjectStore(DB_STORE, { keyPath: "id" });
          store.createIndex("createdAt", "createdAt", { unique: false });
          store.createIndex("updatedAt", "updatedAt", { unique: false });
        }
      };
    });
  }

  initBroadcastChannel() {
    try {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (e) => {
        if (e.data && e.data.type) {
          this.notifyListeners(e.data);
        }
      };
    } catch (e) {
      console.warn("BroadcastChannel not available, cross-tab sync disabled:", e);
    }
  }

  broadcast(type, payload) {
    if (this.channel) {
      this.channel.postMessage({ type, payload, timestamp: Date.now() });
    }
  }

  addListener(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  notifyListeners(message) {
    this.listeners.forEach((cb) => {
      try {
        cb(message);
      } catch (e) {
        console.error("Listener error:", e);
      }
    });
  }

  async savePlan(plan) {
    const now = Date.now();
    let id = plan.id;
    if (!id) {
      if (typeof crypto !== "undefined" && crypto.randomUUID) {
        id = crypto.randomUUID();
      } else {
        id = `plan-${now}-${Math.random().toString(36).slice(2)}`;
      }
    }
    const planWithMeta = {
      ...plan,
      id,
      createdAt: plan.createdAt || now,
      updatedAt: now
    };

    await this.saveToIndexedDB(planWithMeta);
    this.broadcast("planSaved", { plan: planWithMeta });
    return planWithMeta;
  }

  saveToIndexedDB(plan) {
    return new Promise((resolve, reject) => {
      if (!this.db) return reject(new Error("DB not initialized"));
      const tx = this.db.transaction(DB_STORE, "readwrite");
      const store = tx.objectStore(DB_STORE);
      const request = store.put(plan);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async getPlan(id) {
    return new Promise((resolve, reject) => {
      if (!this.db) return reject(new Error("DB not initialized"));
      const tx = this.db.transaction(DB_STORE, "readonly");
      const store = tx.objectStore(DB_STORE);
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async getAllPlans() {
    return new Promise((resolve, reject) => {
      if (!this.db) return reject(new Error("DB not initialized"));
      const tx = this.db.transaction(DB_STORE, "readonly");
      const store = tx.objectStore(DB_STORE);
      const request = store.getAll();
      request.onsuccess = () => {
        const plans = request.result || [];
        plans.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(plans);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async deletePlan(id) {
    await new Promise((resolve, reject) => {
      if (!this.db) return reject(new Error("DB not initialized"));
      const tx = this.db.transaction(DB_STORE, "readwrite");
      const store = tx.objectStore(DB_STORE);
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
    this.broadcast("planDeleted", { id });
  }

  async exportAllPlans() {
    const plans = await this.getAllPlans();
    const data = {
      version: STORAGE_VERSION,
      exportedAt: Date.now(),
      plans
    };
    return JSON.stringify(data, null, 2);
  }

  async importPlans(jsonString) {
    const data = JSON.parse(jsonString);
    if (!data.plans || !Array.isArray(data.plans)) {
      throw new Error("Invalid import format");
    }
    let imported = 0;
    for (const plan of data.plans) {
      if (plan && plan.id) {
        await this.saveToIndexedDB(plan);
        imported++;
      }
    }
    this.broadcast("plansImported", { count: imported });
    return imported;
  }

  saveSettings(settings) {
    try {
      localStorage.setItem("menuGeneratorSettings", JSON.stringify(settings));
      this.broadcast("settingsChanged", { settings });
    } catch (e) {
      console.error("Failed to save settings:", e);
    }
  }

  loadSettings() {
    try {
      const raw = localStorage.getItem("menuGeneratorSettings");
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      console.error("Failed to load settings:", e);
      return null;
    }
  }
}

const storage = new DataStorage();
export { storage };
