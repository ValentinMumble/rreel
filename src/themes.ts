/** Themes are color palettes. The choice lives in localStorage. */

export interface Palette {
  id: string;
  name: string;
  description: string;
  /** Background, accent and heart colors, for the picker. */
  swatch: [string, string, string];
}

export const PALETTES: Palette[] = [
  {id: 'velvet', name: 'Velvet', description: 'Cinema seats and gold', swatch: ['#120c0c', '#f2c14e', '#ff4f6d']},
  {id: 'noir', name: 'Noir', description: 'Black, white and silver', swatch: ['#0c0c0d', '#e2e2e2', '#ff5a5a']},
  {id: 'sepia', name: 'Sepia', description: 'Silent era browns', swatch: ['#1a140d', '#e8c27a', '#e0603f']},
  {
    id: 'technicolor',
    name: 'Technicolor',
    description: 'Deep blue, yellow and red',
    swatch: ['#0d0b1a', '#ffd23f', '#ff3b3b'],
  },
  {
    id: 'neon',
    name: 'Neon 80s',
    description: 'Midnight blue, cyan and magenta',
    swatch: ['#0b0820', '#2de2e6', '#ff3cac'],
  },
  {
    id: 'forest',
    name: 'Forest',
    description: 'Deep green, mint and coral',
    swatch: ['#0c1410', '#7ee0a1', '#ff6f61'],
  },
  {
    id: 'midnight',
    name: 'Midnight',
    description: 'Navy, electric blue and pink',
    swatch: ['#0a0f1c', '#5b9dff', '#ff5c8a'],
  },
];

export const DEFAULT_PALETTE = 'velvet';
const PALETTE_KEY = 'retroreel.palette';

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice just won't be remembered.
  }
}

export function storedTheme() {
  const palette = read(PALETTE_KEY);
  return {palette: PALETTES.some(option => option.id === palette) ? (palette as string) : DEFAULT_PALETTE};
}

export function applyTheme(theme: {palette: string}) {
  const root = document.documentElement;
  if (theme.palette === DEFAULT_PALETTE) delete root.dataset.palette;
  else root.dataset.palette = theme.palette;
  write(PALETTE_KEY, theme.palette);
}
