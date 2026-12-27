import { create } from 'zustand';

type Theme = 'light' | 'dark';
const KEY = 'house-studio.theme';

function initialTheme(): Theme {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Storage can be blocked. Fall through to the system setting.
  }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const useTheme = create<{ theme: Theme; toggle: () => void }>((set, get) => ({
  theme: initialTheme(),
  toggle: () => {
    const theme = get().theme === 'dark' ? 'light' : 'dark';
    set({ theme });
    apply(theme);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // The theme still applies until the page is closed.
    }
  },
}));

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

/** Called before the first render, so the page never flashes the wrong theme. */
export const applyInitialTheme = () => {
  apply(useTheme.getState().theme);
};
