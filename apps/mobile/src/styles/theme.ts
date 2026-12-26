
export const theme = {
  colors: {
    primary: '#14253A',
    primaryDark: '#653415',
    attention: '#f70d0d',
    secondary: '#6C757D',
    background: '#F8F9FA',
    surface: '#FFFFFF',
    text: '#212529',
    textLight: '#5E6872',
    danger: '#DC3545',
    success: '#18794E',
    border: '#DEE2E6',
    brand: '#14253A',
    subtle: '#EDF1F5',

    map: {
      background: '#F2F2F2',
      surface: '#FFFFFF',
      input: '#EFEFEF',
      border: '#D4D4D4',
      text: '#161616',
      textLight: '#525252',
      action: '#161616',
      actionText: '#FFFFFF',
      dangerSurface: '#FEE2E2',
      dangerText: '#B91C1C',
      success: '#18794E',
      warning: '#92400E',
      route: '#175CD3',
      routeCasing: '#113D8A',
      futureRoute: '#737373',
      overlay: 'rgba(0,0,0,0.45)',
    },

    marker: {
      origem: '#28A745',
      destino: '#DC3545',
      passageiro: '#007BFF',
      endereco: '#007BFF',
      van: '#7952B3',
    },
  },

  layout: { contentMaxWidth: 600, formMaxWidth: 440 },

  spacing: {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
    xl: 32,
    xxl: 48,
  },

  borderRadius: {
    sm: 4,
    md: 8,
    lg: 12,
    pill: 9999,
  },

  typography: {
    size: {
      small: 12,
      regular: 16,
      large: 20,
      title: 24,
    },
    weight: {
      regular: '400' as const,
      bold: '700' as const,
    },
  },
};

export type ThemeMode = 'light' | 'dark';
const lightColors = theme.colors;
const darkColors: typeof lightColors = {
  ...lightColors,
  map: {
    background: '#090909',
    surface: '#161616',
    input: '#252525',
    border: '#363636',
    text: '#F5F5F5',
    textLight: '#B5B5B5',
    action: '#FFFFFF',
    actionText: '#111111',
    dangerSurface: '#30191C',
    dangerText: '#FCA5A5',
    success: '#69D69B',
    warning: '#FBBF24',
    route: '#438BFF',
    routeCasing: '#075985',
    futureRoute: '#A3A3A3',
    overlay: 'rgba(0,0,0,0.65)',
  },
  primary: '#F5F5F5',
  primaryDark: '#D4D4D4',
  secondary: '#A3A3A3',

  background: '#090909',
  surface: '#161616',

  text: '#F5F5F5',
  textLight: '#B5B5B5',

  danger: '#FF8C94',
  success: '#69D69B',

  border: '#363636',
  subtle: '#252525',

  brand: '#F5F5F5',
};
export type ThemePalette = 'blue' | 'violet' | 'green' | 'terracotta' | 'graphite';
export const palettes: Record<ThemePalette, { label:string; light:string; dark:string; swatch:string }> = {
  blue:{label:'Azul original',light:'#14253A',dark:'#D4E4FF',swatch:'#14253A'},
  violet:{label:'Violeta',light:'#563494',dark:'#DFCCFF',swatch:'#6544AD'},
  green:{label:'Verde',light:'#1C6049',dark:'#A6E8C5',swatch:'#267154'},
  terracotta:{label:'Terracota',light:'#8A3E28',dark:'#FFCDBA',swatch:'#A04D32'},
  graphite:{label:'Grafite',light:'#414D5B',dark:'#D5DFEA',swatch:'#55616E'},
};
let currentMode: ThemeMode = 'light';
let currentPalette: ThemePalette = 'blue';
const listeners = new Set<() => void>();
const schemes = new Map<string, typeof lightColors>();
function colorsFor(mode: ThemeMode, palette: ThemePalette) {
  const key=mode+':'+palette;let colors=schemes.get(key);
  if(!colors){const base=mode==='dark'?darkColors:lightColors;const accent=palettes[palette][mode];colors={...base,primary:accent,primaryDark:accent,brand:accent};schemes.set(key,colors);}
  return colors;
}
Object.defineProperty(theme, 'colors', { get: () => colorsFor(currentMode,currentPalette) });
export function getThemeMode() { return currentMode; }
export function getThemeKey() { return currentMode+':'+currentPalette; }
export function subscribeTheme(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function applyTheme(mode: ThemeMode, palette: ThemePalette = 'blue') {
  if (currentMode === mode && currentPalette === palette) return;
  currentMode = mode;currentPalette=palette;
  listeners.forEach(listener => listener());
}
