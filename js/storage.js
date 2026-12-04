const SETTINGS_KEY = 'promptlens_settings_v1';
const HISTORY_KEY = 'promptlens_history_v1';
const MAX_HISTORY = 40;

export const DEFAULT_SETTINGS = {
  provider: 'gemini', // 'gemini' | 'freemodel' | 'custom'
  apiKey: '',
  customBaseUrl: 'https://freemodel.in/v1',
  model: 'gemini-3.5-flash-lite',
  defaultPreset: 'auto',
  uploadMode: 'auto', // 'auto' (native full video) | 'fast' (keyframe data-saver)
  outputLanguage: 'english', // 'english' | 'hinglish_notes'
};

const DEPRECATED_MODELS = new Set(['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash']);

export function detectProviderFromKey(key) {
  const k = (key || '').trim();
  if (k.startsWith('fm_')) return 'freemodel';
  if (k.startsWith('AIza')) return 'gemini';
  return null;
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const merged = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    const detected = detectProviderFromKey(merged.apiKey);
    if (detected && merged.provider !== 'custom') {
      merged.provider = detected;
    }
    if (
      merged.provider === 'gemini' &&
      (DEPRECATED_MODELS.has(merged.model) ||
        /^gemini-(1\.5|2\.0|2\.5)-flash/i.test(merged.model || ''))
    ) {
      merged.model = DEFAULT_SETTINGS.model;
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
      } catch {
        // ignore storage errors
      }
    }
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial) {
  const next = { ...loadSettings(), ...partial };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('Could not save settings:', err);
  }
  return next;
}

export function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveHistoryItem(entry) {
  const list = loadHistory();
  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    ...entry,
  };
  const updated = [item, ...list].slice(0, MAX_HISTORY);

  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // If quota exceeded due to thumbnails, trim thumbnails on older items and retry
    const slim = updated.map((it, idx) => (idx > 6 ? { ...it, thumbnail: null } : it));
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(slim));
    } catch {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(slim.slice(0, 15)));
    }
  }
  return item;
}

export function deleteHistoryItem(id) {
  const updated = loadHistory().filter((item) => item.id !== id);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  return updated;
}

export function clearAllHistory() {
  localStorage.removeItem(HISTORY_KEY);
  return [];
}
