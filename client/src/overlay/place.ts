/**
 * Where the advice may sit without covering anything the player or the recognition needs.
 * The draft screen scales with the height (units of a screen 900 high): the team panel and the map
 * title are anchored to the left, the filter and search buttons to the right, brawlers start at 118.
 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const TITLE_END = 1150;
const FILTERS_FROM_RIGHT = 538;
const GRID_TOP = 117;

export function barPlace(screen: { w: number; h: number }): Box & { slim: boolean } {
  const u = screen.h / 900;
  const left = Math.ceil(TITLE_END * u);
  const right = Math.floor(screen.w - FILTERS_FROM_RIGHT * u);
  // 20:9 and longer screens have an empty gap between the map title and the filter buttons.
  if (right - left >= 112) return { x: left, y: 1, w: Math.min(right - left, 176), h: Math.floor((GRID_TOP - 5) * u) - 2, slim: false };
  // Shorter screens: the strip between the filter buttons and the first row of brawlers.
  const top = Math.ceil(66 * u);
  return { x: left, y: top, w: Math.min(330, screen.w - left - 8), h: Math.max(18, Math.floor(GRID_TOP * u) - top - 1), slim: true };
}

/** The list, opened on request: over the right half, clear of everything that is read. */
export function panelPlace(screen: { w: number; h: number }): Box {
  const w = Math.min(310, Math.round(screen.w * 0.4));
  const x = screen.w - w - 8;
  // On shorter screens it would reach the map title, so it starts below it.
  const y = x >= TITLE_END * (screen.h / 900) ? 8 : Math.ceil(GRID_TOP * (screen.h / 900));
  return { x, y, w, h: Math.min(330, screen.h - y - 8) };
}
