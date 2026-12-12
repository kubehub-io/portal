import { create } from "zustand"

interface SetupPromptState {
  /**
   * Prompt instances dismissed during this page load, e.g. "cluster" or
   * "node:<cluster-name>". Kept in memory only (never persisted): a hard
   * reload recreates the store and the prompts may show again, while soft
   * navigation — including between the /dashboard and /(global) layouts,
   * which remount AppShell — leaves the store untouched.
   */
  dismissedKeys: string[]
  dismiss: (key: string) => void
}

export const useSetupPromptStore = create<SetupPromptState>((set, get) => ({
  dismissedKeys: [],

  dismiss: (key) => {
    if (get().dismissedKeys.includes(key)) return
    set({ dismissedKeys: [...get().dismissedKeys, key] })
  },
}))
