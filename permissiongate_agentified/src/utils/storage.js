const STORAGE_KEY = "permissiongate.manual.v1";

export function createId(prefix = "id") {
  const randomPart = globalThis.crypto && typeof globalThis.crypto.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${randomPart}`;
}

export function loadStore() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) return { workflows: [], exportedPolicies: [] };

  let data;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Saved PermissionGate data is not valid JSON: ${error.message}`);
  }

  if (!data || !Array.isArray(data.workflows) || !Array.isArray(data.exportedPolicies)) {
    throw new Error("Saved PermissionGate data has an unsupported format. Export any needed policies before clearing browser storage.");
  }
  return data;
}

export function saveStore(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (error) {
    throw new Error(`Could not save PermissionGate data in this browser: ${error.message}`);
  }
}
