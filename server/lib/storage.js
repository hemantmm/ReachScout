import fs from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');

/**
 * Creates a lightweight JSON persistence store for search history, saved leads, and user settings.
 */
export function createStorage(dataDir = DEFAULT_DATA_DIR) {
  const storePath = path.join(dataDir, 'store.json');

  const defaultState = {
    history: [],
    savedLeads: [],
    settings: {
      githubToken: '',
      enableSmtpProbe: false,
      maxCrawlPages: 18
    },
    coldEmailProfile: {
      name: '',
      currentRole: '',
      targetRole: '',
      experience: '',
      skills: '',
      proof: '',
      portfolioUrl: '',
      githubUrl: '',
      location: ''
    }
  };

  let writeQueue = Promise.resolve();

  async function readState() {
    try {
      const raw = await fs.readFile(storePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        history: Array.isArray(parsed.history) ? parsed.history : [],
        savedLeads: Array.isArray(parsed.savedLeads) ? parsed.savedLeads : [],
        settings: { ...defaultState.settings, ...(parsed.settings || {}) },
        coldEmailProfile: { ...defaultState.coldEmailProfile, ...(parsed.coldEmailProfile || {}) }
      };
    } catch {
      return structuredClone(defaultState);
    }
  }

  async function updateState(mutator) {
    const task = writeQueue.then(async () => {
      await fs.mkdir(dataDir, { recursive: true });
      const state = await readState();
      const updated = (await mutator(state)) || state;
      await fs.writeFile(storePath, JSON.stringify(updated, null, 2), 'utf8');
      return updated;
    });
    writeQueue = task.catch(() => {});
    return task;
  }

  return {
    async getHistory() {
      const state = await readState();
      return state.history;
    },

    async saveSearchResult(entry) {
      return updateState((state) => {
        const filtered = state.history.filter((h) => h.company?.domain !== entry.company?.domain);
        state.history = [
          {
            id: entry.id || `${entry.company?.domain}-${Date.now()}`,
            searchedAt: new Date().toISOString(),
            ...entry
          },
          ...filtered
        ].slice(0, 25);
        return state;
      });
    },

    async deleteHistoryItem(id) {
      return updateState((state) => {
        state.history = state.history.filter((h) => h.id !== id);
        return state;
      });
    },

    async getSavedLeads() {
      const state = await readState();
      return state.savedLeads;
    },

    async addSavedLead(lead) {
      return updateState((state) => {
        const key = (lead.email || '').toLowerCase();
        if (!key) return state;
        const idx = state.savedLeads.findIndex((l) => l.email.toLowerCase() === key);
        const item = {
          ...lead,
          email: key,
          savedAt: new Date().toISOString()
        };
        if (idx >= 0) state.savedLeads[idx] = item;
        else state.savedLeads.unshift(item);
        return state;
      });
    },

    async removeSavedLead(email) {
      const target = (email || '').toLowerCase();
      return updateState((state) => {
        state.savedLeads = state.savedLeads.filter((l) => l.email.toLowerCase() !== target);
        return state;
      });
    },

    async getSettings() {
      const state = await readState();
      return state.settings;
    },

    async updateSettings(patch) {
      return updateState((state) => {
        state.settings = {
          ...state.settings,
          ...(typeof patch.githubToken === 'string' ? { githubToken: patch.githubToken.trim() } : {}),
          ...(typeof patch.enableSmtpProbe === 'boolean' ? { enableSmtpProbe: patch.enableSmtpProbe } : {}),
          ...(typeof patch.maxCrawlPages === 'number'
            ? { maxCrawlPages: Math.max(5, Math.min(35, patch.maxCrawlPages)) }
            : {})
        };
        return state;
      });
    },

    async getColdEmailProfile() {
      const state = await readState();
      return state.coldEmailProfile;
    },

    async updateColdEmailProfile(patch = {}) {
      const allowedKeys = [
        'name',
        'currentRole',
        'targetRole',
        'experience',
        'skills',
        'proof',
        'portfolioUrl',
        'githubUrl',
        'location'
      ];
      return updateState((state) => {
        const next = { ...state.coldEmailProfile };
        for (const key of allowedKeys) {
          if (typeof patch[key] === 'string') {
            next[key] = patch[key].trim().slice(0, 500);
          }
        }
        state.coldEmailProfile = next;
        return state;
      });
    }
  };
}
