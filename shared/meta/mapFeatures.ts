import { t } from '../i18n.ts';
/**
 * Map features measured from the 24 ranked map images (2026-11-30): every one of the 21×33 tiles
 * was classified as floor, bush, wall or water. Figures are percentages of tiles.
 * Wall figures run a little high because tall sprites overlap the tile above; compare maps with
 * each other rather than reading them as exact areas.
 */
export interface MapFeature {
  id: number;
  bush: number;
  wall: number;
  water: number;
  /** Average free line of sight up/down the map, in tiles (max 10). */
  sight: number;
  /** Bushes / walls in the left, centre and right lane around the middle of the map. */
  bushLanes: [number, number, number];
  wallLanes: [number, number, number];
  /** How built-up the very centre is (walls + bushes). */
  centre: number;
}

const RAW: Record<string, [number, number, number, number, number, [number, number, number], [number, number, number], number]> = {
  'Shooting Star': [15000005, 6, 17, 2, 5, [8, 9, 8], [16, 13, 18], 32],
  'Hard Rock Mine': [15000007, 18, 27, 0, 3.2, [36, 11, 37], [29, 32, 28], 14],
  'Gem Fort': [15000010, 22, 16, 0, 5.5, [45, 5, 44], [13, 12, 15], 19],
  Undermine: [15000011, 21, 21, 0, 4.4, [40, 8, 39], [19, 27, 20], 32],
  'Kaboom Canyon': [15000018, 16, 26, 4, 3.5, [12, 26, 11], [18, 19, 19], 81],
  'Safe Zone': [15000019, 12, 23, 5, 4.9, [6, 1, 6], [21, 14, 21], 19],
  Hideout: [15000022, 8, 16, 0, 5.5, [10, 13, 8], [8, 28, 8], 40],
  'Triple Dribble': [15000025, 3, 26, 0, 4.4, [3, 12, 3], [25, 43, 25], 60],
  'Sneaky Fields': [15000050, 16, 32, 0, 2.9, [23, 45, 24], [29, 37, 29], 79],
  'Hot Potato': [15000053, 17, 31, 0, 3.5, [18, 27, 18], [38, 27, 39], 83],
  'Bridge Too Far': [15000072, 12, 9, 17, 6.4, [13, 3, 13], [4, 13, 3], 24],
  'Layer Cake': [15000082, 18, 31, 6, 2.9, [15, 22, 18], [27, 26, 24], 68],
  'Dry Season': [15000083, 14, 26, 0, 2.8, [21, 8, 21], [25, 26, 25], 10],
  'Double Swoosh': [15000115, 24, 23, 0, 3.1, [43, 34, 45], [22, 26, 22], 49],
  'Pinball Dreams': [15000118, 13, 28, 0, 3.6, [19, 10, 18], [21, 33, 18], 29],
  'Center Stage': [15000132, 21, 27, 0, 4.2, [34, 20, 34], [18, 39, 18], 52],
  'Open Business': [15000292, 9, 21, 0, 4.2, [12, 16, 11], [27, 23, 27], 48],
  'Parallel Plays': [15000293, 19, 24, 3, 4.1, [26, 9, 24], [22, 24, 26], 17],
  'Ring of Fire': [15000300, 15, 27, 4, 2.8, [30, 24, 33], [24, 25, 23], 25],
  'Dueling Beetles': [15000306, 9, 19, 10, 5.4, [0, 39, 0], [25, 29, 23], 63],
  "Belle's Rock": [15000368, 6, 27, 0, 4.9, [0, 6, 0], [24, 33, 24], 44],
  'Flaring Phoenix': [15000440, 16, 34, 2, 3.1, [9, 29, 9], [29, 37, 29], 59],
  'Out in the Open': [15000548, 10, 21, 2, 4.6, [9, 22, 10], [16, 34, 17], 17],
  'New Horizons': [15000703, 5, 21, 4, 6.1, [5, 1, 5], [22, 1, 22], 3],
};

export function mapFeature(map: string | null): MapFeature | null {
  const r = map ? RAW[map] : undefined;
  if (!r) return null;
  const [id, bush, wall, water, sight, bushLanes, wallLanes, centre] = r;
  return { id, bush, wall, water, sight, bushLanes, wallLanes, centre };
}

/** 0 = hardly any bushes … 1 = very bushy. Used to blend "few bushes" and "many bushes" loadouts. */
export function bushiness(f: MapFeature): number {
  return Math.min(1, Math.max(0, (f.bush - 8) / 10));
}
export const isOpen = (f: MapFeature) => f.sight >= 4.8;
export const isClosed = (f: MapFeature) => f.sight <= 3.2;
export const isWatery = (f: MapFeature) => f.water >= 4;

const level = (v: number, lo: number, hi: number) => (v < lo ? 0 : v < hi ? 1 : 2);

/** Plain summary of the measured features, in the chosen language. */
export function describeMap(f: MapFeature): string[] {
  const out: string[] = [];
  const amount = [t('적음', 'few'), t('보통', 'average'), t('많음', 'many')][level(f.bush, 10.5, 15)];
  out.push(t(`부시 ${amount} (${f.bush}%)`, `Bushes: ${amount} (${f.bush}%)`));
  out.push(
    isOpen(f)
      ? t(`시야가 트인 맵 (평균 시야 ${f.sight}칸)`, `Open map (you see ${f.sight} tiles ahead on average)`)
      : isClosed(f)
        ? t(`벽이 많아 시야가 짧은 맵 (평균 ${f.sight}칸)`, `Many walls, short sight lines (${f.sight} tiles on average)`)
        : t(`시야 보통 (평균 ${f.sight}칸)`, `Average sight lines (${f.sight} tiles)`),
  );
  if (f.water >= 2) out.push(isWatery(f) ? t(`물 ${f.water}% — 물을 건너는 브롤러·관통 사격에 유리`, `Water ${f.water}%: good for brawlers that cross water and shots that pierce`) : t(`물 ${f.water}%`, `Water ${f.water}%`));
  const side = (f.bushLanes[0] + f.bushLanes[2]) / 2;
  if (side - f.bushLanes[1] >= 12)
    out.push(t(`양쪽 라인 부시 ${Math.round(side)}%, 중앙은 ${f.bushLanes[1]}%로 트임 — 사이드에서 매복 주의`, `Side lanes ${Math.round(side)}% bushes, the middle only ${f.bushLanes[1]}%: watch for ambushes on the sides`));
  else if (f.bushLanes[1] - side >= 12) out.push(t(`중앙 부시 ${f.bushLanes[1]}% — 중앙 시야 확보가 중요`, `Middle ${f.bushLanes[1]}% bushes: seeing into the middle matters`));
  const sideW = (f.wallLanes[0] + f.wallLanes[2]) / 2;
  if (f.wallLanes[1] - sideW >= 10) out.push(t('중앙에 벽이 몰려 있음 — 투척·벽 활용 가능', 'Walls gather in the middle: good for throwers and wall play'));
  else if (sideW - f.wallLanes[1] >= 10) out.push(t('양쪽에 벽, 중앙은 열림 — 중앙은 사거리 싸움', 'Walls on the sides, open middle: the middle is a range fight'));
  if (f.centre >= 60) out.push(t('한가운데가 벽·부시로 막혀 있어 근접 교전이 잦음', 'The centre is closed by walls and bushes: many close fights'));
  else if (f.centre <= 15) out.push(t('한가운데가 비어 있어 먼저 노출되는 쪽이 불리', 'The centre is empty: whoever shows first is at a loss'));
  return out;
}
