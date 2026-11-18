// Autosave with a backup of the previous valid save. Unreadable data is
// preserved under a recovery key instead of being overwritten.
import { validateDocument } from "./layout.js";

export const STORAGE_KEY = "macropad-studio-layout";

export function restoreLayout(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return { document: null, warning: null };
  try {
    return { document: validateDocument(JSON.parse(raw)), warning: null };
  } catch {
    storage.setItem(`${STORAGE_KEY}-recovery`, raw);
    const backup = storage.getItem(`${STORAGE_KEY}-backup`);
    try {
      if (backup)
        return {
          document: validateDocument(JSON.parse(backup)),
          warning: "Restored your previous save. The unreadable one was kept for recovery.",
        };
    } catch {
      /* fall through */
    }
    return { document: null, warning: "Your saved layout couldn't be read. A recovery copy was kept." };
  }
}

export function saveLayout(storage, document) {
  const next = JSON.stringify(validateDocument(document));
  const current = storage.getItem(STORAGE_KEY);
  if (current && current !== next) {
    let valid = false;
    try {
      validateDocument(JSON.parse(current));
      valid = true;
    } catch {
      /* keep it as recovery */
    }
    storage.setItem(`${STORAGE_KEY}-${valid ? "backup" : "recovery"}`, current);
  }
  storage.setItem(STORAGE_KEY, next);
}
