import { linear, type Vec3 } from './math.ts';

/**
 * The glaze colors, from the brand's palette (src/styles/tokens.css). Each chapter of a story names one set:
 * two glazes for the large tiles, three for the small ones.
 */
const GLAZES = {
  paper: '#FDFBF7',
  celadon300: '#A7CDBF',
  celadon500: '#699485',
  celadon600: '#4F7769',
  moss400: '#99AE8C',
  moss600: '#5F7552',
  ochre300: '#D7C09A',
  ochre400: '#C1A16C',
  oxide500: '#C46D62',
  pine500: '#6F887C',
  pine700: '#3D5047',
  sage400: '#A6B6AA',
  sage500: '#8B9B8F',
  slate300: '#B4C7CC',
  slate600: '#57727B',
  slate700: '#435960',
  terracotta300: '#EEB59E',
  terracotta400: '#DF9171',
  terracotta500: '#C86F4A',
} as const;
export type Glaze = keyof typeof GLAZES;

const SETS: Record<string, readonly [Glaze, Glaze, Glaze, Glaze, Glaze]> = {
  hero: ['pine700', 'celadon300', 'terracotta500', 'sage500', 'paper'],
  qr: ['celadon300', 'celadon600', 'paper', 'terracotta500', 'celadon500'],
  cards: ['pine700', 'pine500', 'ochre400', 'paper', 'celadon300'],
  tap: ['terracotta500', 'terracotta300', 'pine700', 'paper', 'oxide500'],
  transfer: ['moss600', 'sage400', 'paper', 'ochre400', 'moss400'],
  xb: ['slate600', 'slate300', 'paper', 'terracotta400', 'slate700'],
  cardless: ['ochre400', 'pine700', 'ochre300', 'paper', 'terracotta500'],
};
/** The broken tile in a step that shows a failure. */
export const FAILED: Glaze = 'oxide500';

/** The glazes for a feature. One without a set of its own gets the opening colors. */
export const glazeSet = (feature: string): readonly Glaze[] => SETS[feature] ?? SETS['hero']!;

const cache = new Map<Glaze, Vec3>();
export function glazeColor(glaze: Glaze): Vec3 {
  let color = cache.get(glaze);
  if (!color) cache.set(glaze, (color = linear(GLAZES[glaze])));
  return color;
}
