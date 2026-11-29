import { distancePointToPolyline, estimateElevationFromWaterwayDistance, polygonCentroid } from './projection';
import { withJunctionKeys } from './junctions';
import type {
  BuildingFeature,
  GeoEnvironment,
  Point2D,
  ReliefCentre,
  RoadFeature,
  WaterwayFeature,
} from './types';

function makeRectFootprint(
  cx: number,
  cz: number,
  w: number,
  d: number,
  angleRad = 0
): Point2D[] {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const corners: Point2D[] = [
    { x: -hw, z: -hd },
    { x: hw, z: -hd },
    { x: hw, z: hd },
    { x: -hw, z: hd },
  ];
  return corners.map((c) => ({
    x: Number((cx + c.x * cos - c.z * sin).toFixed(2)),
    z: Number((cz + c.x * sin + c.z * cos).toFixed(2)),
  }));
}

function makeLShapeFootprint(cx: number, cz: number, w: number, d: number, angleRad = 0): Point2D[] {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const raw: Point2D[] = [
    { x: -hw, z: -hd },
    { x: hw, z: -hd },
    { x: hw, z: 0 },
    { x: 0, z: 0 },
    { x: 0, z: hd },
    { x: -hw, z: hd },
  ];
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return raw.map((c) => ({
    x: Number((cx + c.x * cos - c.z * sin).toFixed(2)),
    z: Number((cz + c.x * sin + c.z * cos).toFixed(2)),
  }));
}

function makeDeterministicRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface PresetBlueprint {
  id: string;
  name: string;
  region: string;
  country: string;
  center: { lat: number; lon: number };
  summary: string;
  seed: number;
  homePoint: Point2D;
  homeLabel: string;
  waterways: WaterwayFeature[];
  roads: Omit<RoadFeature, 'elevation'>[];
  reliefSpecs: Array<{
    id: string;
    name: string;
    shelterType: string;
    cx: number;
    cz: number;
    w: number;
    d: number;
    height: number;
    angle?: number;
    lShape?: boolean;
  }>;
  urbanBlocks: Array<{
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    density: number;
    kind: 'residential' | 'commercial' | 'civic';
    minH: number;
    maxH: number;
  }>;
}

function buildCuratedEnvironment(bp: PresetBlueprint): GeoEnvironment {
  const rand = makeDeterministicRng(bp.seed);

  // Estimated from distance to the mapped waterways, the same model used for live data.
  const elevationAt = (pt: Point2D): number => {
    let minD = Infinity;
    for (const w of bp.waterways) {
      const d = distancePointToPolyline(pt, w.points);
      if (d < minD) minD = d;
    }
    return estimateElevationFromWaterwayDistance(minD);
  };

  // Curated roads are drawn as at-grade streets, so line crossings are junctions.
  const roads: RoadFeature[] = withJunctionKeys(bp.roads).map((r) => {
    const mid = r.points[Math.floor(r.points.length / 2)];
    return {
      ...r,
      elevation: elevationAt(mid),
    };
  });

  const buildings: BuildingFeature[] = [];
  const reliefCentres: ReliefCentre[] = [];

  // 1. Add simulated shelter placeholders (example public buildings, not designated PPS)
  for (const spec of bp.reliefSpecs) {
    const footprint = spec.lShape
      ? makeLShapeFootprint(spec.cx, spec.cz, spec.w, spec.d, spec.angle ?? 0)
      : makeRectFootprint(spec.cx, spec.cz, spec.w, spec.d, spec.angle ?? 0);
    const centroid = polygonCentroid(footprint);
    const elev = elevationAt(centroid);
    const buildingId = `bldg-${spec.id}`;
    buildings.push({
      id: buildingId,
      name: spec.name,
      kind: 'relief_centre',
      footprint,
      centroid,
      height: spec.height,
      groundElevation: elev,
      shelterType: spec.shelterType,
    });
    reliefCentres.push({
      id: spec.id,
      buildingId,
      name: spec.name,
      shelterType: spec.shelterType,
      position: centroid,
      elevation: elev,
    });
  }

  // Helper to ensure generated buildings never overlap roads, rivers, or relief centres
  const isClearSpot = (cx: number, cz: number, radius: number): boolean => {
    for (const r of roads) {
      if (distancePointToPolyline({ x: cx, z: cz }, r.points) < r.width * 0.5 + radius + 1.8) {
        return false;
      }
    }
    for (const w of bp.waterways) {
      if (distancePointToPolyline({ x: cx, z: cz }, w.points) < w.width * 0.5 + radius + 3.2) {
        return false;
      }
    }
    for (const b of buildings) {
      const dx = b.centroid.x - cx;
      const dz = b.centroid.z - cz;
      const minGap = b.kind === 'relief_centre' ? radius + 18 : radius + 6.8;
      if (Math.hypot(dx, dz) < minGap) {
        return false;
      }
    }
    return true;
  };

  // 2. Populate realistic urban blocks with varied architectural footprints
  let bIdx = 1;
  for (const block of bp.urbanBlocks) {
    const stepX = block.kind === 'commercial' ? 18 : 13.5;
    const stepZ = block.kind === 'commercial' ? 17 : 12.5;
    for (let x = block.minX + 5; x <= block.maxX - 5; x += stepX) {
      for (let z = block.minZ + 5; z <= block.maxZ - 5; z += stepZ) {
        if (rand() > block.density) continue;
        const jx = x + (rand() - 0.5) * 3.5;
        const jz = z + (rand() - 0.5) * 3.2;
        const w =
          block.kind === 'commercial'
            ? 11 + rand() * 11
            : block.kind === 'civic'
            ? 13 + rand() * 10
            : 6.5 + rand() * 6.5;
        const d =
          block.kind === 'commercial'
            ? 9 + rand() * 9
            : block.kind === 'civic'
            ? 10 + rand() * 8
            : 5.8 + rand() * 5.8;
        const radius = Math.hypot(w * 0.5, d * 0.5);
        if (!isClearSpot(jx, jz, radius)) continue;

        const angle = (rand() - 0.5) * 0.08;
        const useL = rand() > 0.74 && w > 9.5;
        const footprint = useL
          ? makeLShapeFootprint(jx, jz, w, d, angle)
          : makeRectFootprint(jx, jz, w, d, angle);
        const centroid = polygonCentroid(footprint);
        const height = Number((block.minH + rand() * (block.maxH - block.minH)).toFixed(1));

        buildings.push({
          id: `${bp.id}-b-${bIdx++}`,
          kind: block.kind,
          footprint,
          centroid,
          height,
          groundElevation: elevationAt(centroid),
        });
      }
    }
  }

  return {
    id: bp.id,
    name: bp.name,
    region: bp.region,
    country: bp.country,
    center: bp.center,
    radiusMeters: 280,
    source: 'curated-osm',
    summary: bp.summary,
    homePoint: bp.homePoint,
    homeLabel: bp.homeLabel,
    buildings,
    roads,
    waterways: bp.waterways,
    reliefCentres,
    terrain: { source: 'estimated', method: 'waterway-distance' },
    terrainBounds: {
      minX: -280,
      maxX: 280,
      minZ: -280,
      maxZ: 280,
    },
  };
}

export const CURATED_LOCATIONS: GeoEnvironment[] = [
  buildCuratedEnvironment({
    id: 'taman-sri-muda',
    name: 'Taman Sri Muda',
    region: 'Shah Alam, Selangor',
    country: 'Malaysia',
    center: { lat: 3.0257, lon: 101.5391 },
    summary:
      'Low-lying Klang River floodplain neighbourhood in Shah Alam with canal drainage channels, arterial Persiaran Budiman, and nearby schools and a community hall used as simulated shelters.',
    seed: 20211218,
    homePoint: { x: -42, z: 68 },
    homeLabel: 'Terrace Home, Jalan Makmur 25/64',
    waterways: [
      {
        id: 'sg-klang',
        name: 'Sungai Klang',
        width: 22,
        points: [
          { x: -275, z: 165 },
          { x: -165, z: 142 },
          { x: -65, z: 150 },
          { x: 45, z: 172 },
          { x: 160, z: 158 },
          { x: 275, z: 120 },
        ],
      },
      {
        id: 'canal-sri-muda',
        name: 'Parit Monsoon Sri Muda',
        width: 7,
        points: [
          { x: -25, z: 156 },
          { x: -18, z: 60 },
          { x: -8, z: -45 },
          { x: 4, z: -155 },
          { x: 18, z: -260 },
        ],
      },
      {
        id: 'canal-east',
        name: 'Saliran Seksyen 25',
        width: 5.5,
        points: [
          { x: -240, z: 18 },
          { x: -110, z: 22 },
          { x: -12, z: 18 },
          { x: 120, z: 12 },
          { x: 255, z: 4 },
        ],
      },
    ],
    roads: [
      {
        id: 'persiaran-budiman',
        name: 'Persiaran Budiman',
        roadClass: 'primary',
        width: 12,
        points: [
          { x: 14, z: 260 },
          { x: 8, z: 120 },
          { x: 2, z: 0 },
          { x: -10, z: -120 },
          { x: -22, z: -260 },
        ],
      },
      {
        id: 'jalan-sri-muda',
        name: 'Jalan Sri Muda 25/1',
        roadClass: 'primary',
        width: 10.5,
        points: [
          { x: -260, z: -8 },
          { x: -120, z: 4 },
          { x: 2, z: 0 },
          { x: 130, z: -16 },
          { x: 260, z: -24 },
        ],
      },
      {
        id: 'jalan-makmur',
        name: 'Jalan Makmur 25/64',
        roadClass: 'secondary',
        width: 8,
        points: [
          { x: -245, z: 76 },
          { x: -115, z: 72 },
          { x: 6, z: 74 },
          { x: 135, z: 68 },
          { x: 245, z: 58 },
        ],
      },
      {
        id: 'jalan-setia',
        name: 'Jalan Setia 25/70',
        roadClass: 'secondary',
        width: 8,
        points: [
          { x: -240, z: -98 },
          { x: -115, z: -102 },
          { x: -8, z: -108 },
          { x: 118, z: -104 },
          { x: 245, z: -110 },
        ],
      },
      {
        id: 'jalan-aman-west',
        name: 'Jalan Aman 25/32',
        roadClass: 'residential',
        width: 6.5,
        points: [
          { x: -118, z: 135 },
          { x: -115, z: 72 },
          { x: -120, z: 4 },
          { x: -115, z: -102 },
          { x: -112, z: -210 },
        ],
      },
      {
        id: 'jalan-wawasan-east',
        name: 'Jalan Wawasan 25/18',
        roadClass: 'secondary',
        width: 8,
        points: [
          { x: 132, z: 135 },
          { x: 135, z: 68 },
          { x: 130, z: -16 },
          { x: 118, z: -104 },
          { x: 114, z: -215 },
        ],
      },
      {
        id: 'jalan-hilir',
        name: 'Jalan Hilir 25/48',
        roadClass: 'residential',
        width: 6,
        points: [
          { x: -190, z: 120 },
          { x: -188, z: 74 },
          { x: -186, z: -4 },
          { x: -184, z: -100 },
        ],
      },
      {
        id: 'jalan-bakti',
        name: 'Jalan Bakti 25/12',
        roadClass: 'residential',
        width: 6,
        points: [
          { x: 64, z: 128 },
          { x: 66, z: 70 },
          { x: 64, z: -8 },
          { x: 60, z: -106 },
        ],
      },
      {
        id: 'jalan-utara',
        name: 'Jalan Utara 25/5',
        roadClass: 'residential',
        width: 6.5,
        points: [
          { x: -190, z: -180 },
          { x: -112, z: -184 },
          { x: -16, z: -186 },
          { x: 114, z: -180 },
          { x: 215, z: -175 },
        ],
      },
    ],
    reliefSpecs: [
      {
        id: 'shelter-sk-sri-muda',
        name: 'SK Taman Sri Muda',
        shelterType: 'School (example public building, not a designated PPS)',
        cx: 175,
        cz: -60,
        w: 44,
        d: 30,
        height: 12.5,
        lShape: true,
      },
      {
        id: 'shelter-dewan-mbsa',
        name: 'Dewan MBSA Seksyen 25',
        shelterType: 'Community hall (example public building, not a designated PPS)',
        cx: 48,
        cz: -146,
        w: 38,
        d: 24,
        height: 11,
      },
      {
        id: 'shelter-smk-sri-muda',
        name: 'SMK Taman Sri Muda',
        shelterType: 'School (example public building, not a designated PPS)',
        cx: -154,
        cz: -146,
        w: 42,
        d: 28,
        height: 13.5,
        lShape: true,
      },
    ],
    urbanBlocks: [
      { minX: -240, maxX: -125, minZ: 15, maxZ: 125, density: 0.78, kind: 'residential', minH: 5.5, maxH: 8.5 },
      { minX: -108, maxX: -20, minZ: 15, maxZ: 130, density: 0.82, kind: 'residential', minH: 5.5, maxH: 9.0 },
      { minX: 20, maxX: 122, minZ: 10, maxZ: 130, density: 0.8, kind: 'commercial', minH: 7.5, maxH: 13.0 },
      { minX: 145, maxX: 245, minZ: 10, maxZ: 125, density: 0.72, kind: 'residential', minH: 5.8, maxH: 9.2 },
      { minX: -240, maxX: -125, minZ: -90, maxZ: -15, density: 0.76, kind: 'residential', minH: 6.0, maxH: 10.5 },
      { minX: -105, maxX: -20, minZ: -95, maxZ: -15, density: 0.8, kind: 'commercial', minH: 8.0, maxH: 14.5 },
      { minX: 18, maxX: 112, minZ: -95, maxZ: -20, density: 0.78, kind: 'residential', minH: 6.2, maxH: 11.5 },
      { minX: -100, maxX: -20, minZ: -230, maxZ: -115, density: 0.68, kind: 'residential', minH: 6.0, maxH: 9.8 },
      { minX: 125, maxX: 235, minZ: -230, maxZ: -118, density: 0.66, kind: 'civic', minH: 7.5, maxH: 12.0 },
    ],
  }),

  buildCuratedEnvironment({
    id: 'kampung-baru-kl',
    name: 'Kampung Baru',
    region: 'Kuala Lumpur',
    country: 'Malaysia',
    center: { lat: 3.1642, lon: 101.7036 },
    summary:
      'Historic urban neighbourhood beside Sungai Klang and Sungai Bonus in central Kuala Lumpur with tight residential lanes, arterial Jalan Raja Muda Abdul Aziz, and a mosque, hall and school used as simulated shelters.',
    seed: 20240307,
    homePoint: { x: 48, z: 54 },
    homeLabel: 'Heritage House, Jalan Raja Alang',
    waterways: [
      {
        id: 'sg-klang-kl',
        name: 'Sungai Klang',
        width: 24,
        points: [
          { x: -270, z: 140 },
          { x: -130, z: 126 },
          { x: 20, z: 138 },
          { x: 170, z: 118 },
          { x: 270, z: 92 },
        ],
      },
      {
        id: 'sg-bonus',
        name: 'Sungai Bonus',
        width: 9,
        points: [
          { x: 108, z: -260 },
          { x: 96, z: -110 },
          { x: 86, z: 20 },
          { x: 74, z: 130 },
        ],
      },
    ],
    roads: [
      {
        id: 'jln-raja-muda',
        name: 'Jalan Raja Muda Abdul Aziz',
        roadClass: 'primary',
        width: 12.5,
        points: [
          { x: -260, z: -78 },
          { x: -90, z: -72 },
          { x: 60, z: -64 },
          { x: 260, z: -56 },
        ],
      },
      {
        id: 'jln-raja-abdullah',
        name: 'Jalan Raja Abdullah',
        roadClass: 'primary',
        width: 11,
        points: [
          { x: -255, z: 48 },
          { x: -80, z: 42 },
          { x: 70, z: 38 },
          { x: 255, z: 24 },
        ],
      },
      {
        id: 'jln-raja-alang',
        name: 'Jalan Raja Alang',
        roadClass: 'secondary',
        width: 8.5,
        points: [
          { x: -26, z: 230 },
          { x: -24, z: 44 },
          { x: -18, z: -70 },
          { x: -12, z: -240 },
        ],
      },
      {
        id: 'jln-hassan-salleh',
        name: 'Jalan Hassan Salleh',
        roadClass: 'secondary',
        width: 7.5,
        points: [
          { x: -145, z: 120 },
          { x: -142, z: 46 },
          { x: -138, z: -74 },
          { x: -132, z: -210 },
        ],
      },
      {
        id: 'jln-syed-mahadi',
        name: 'Jalan Syed Mahadi',
        roadClass: 'residential',
        width: 6.5,
        points: [
          { x: 162, z: 112 },
          { x: 160, z: 32 },
          { x: 158, z: -60 },
          { x: 156, z: -200 },
        ],
      },
      {
        id: 'jln-raja-bot',
        name: 'Jalan Raja Bot',
        roadClass: 'residential',
        width: 6.5,
        points: [
          { x: -220, z: -158 },
          { x: -132, z: -162 },
          { x: -14, z: -160 },
          { x: 156, z: -154 },
        ],
      },
    ],
    reliefSpecs: [
      {
        id: 'shelter-masjid-jamek-kb',
        name: 'Masjid Jamek Kampung Baru',
        shelterType: 'Place of worship (example public building, not a designated PPS)',
        cx: -82,
        cz: -120,
        w: 44,
        d: 32,
        height: 15,
      },
      {
        id: 'shelter-dewan-sultan-sulaiman',
        name: 'Kelab Sultan Sulaiman Hall',
        shelterType: 'Community hall (example public building, not a designated PPS)',
        cx: 38,
        cz: -124,
        w: 38,
        d: 26,
        height: 11.5,
        lShape: true,
      },
      {
        id: 'shelter-sk-jalan-raja-muda',
        name: 'SK Jalan Raja Muda',
        shelterType: 'School (example public building, not a designated PPS)',
        cx: 205,
        cz: -115,
        w: 40,
        d: 28,
        height: 13,
      },
    ],
    urbanBlocks: [
      { minX: -240, maxX: -155, minZ: -60, maxZ: 110, density: 0.78, kind: 'residential', minH: 5.5, maxH: 10 },
      { minX: -130, maxX: -36, minZ: -55, maxZ: 110, density: 0.84, kind: 'residential', minH: 5.5, maxH: 12 },
      { minX: -12, maxX: 72, minZ: -50, maxZ: 112, density: 0.84, kind: 'commercial', minH: 7.5, maxH: 17 },
      { minX: 108, maxX: 235, minZ: -45, maxZ: 100, density: 0.74, kind: 'commercial', minH: 9, maxH: 22 },
      { minX: -230, maxX: -145, minZ: -220, maxZ: -90, density: 0.7, kind: 'residential', minH: 6, maxH: 12 },
      { minX: -120, maxX: 80, minZ: -235, maxZ: -170, density: 0.72, kind: 'civic', minH: 8, maxH: 18 },
    ],
  }),

  buildCuratedEnvironment({
    id: 'kota-bharu-kelantan',
    name: 'Kota Bharu Riverfront',
    region: 'Kelantan',
    country: 'Malaysia',
    center: { lat: 6.1318, lon: 102.2386 },
    summary:
      'Northeast monsoon riverfront town bordering Sungai Kelantan with river surge exposure along Jalan Sultanah Zainab, and inland schools and a hall used as simulated shelters.',
    seed: 20241129,
    homePoint: { x: -72, z: 32 },
    homeLabel: 'Townhouse, Jalan Post Office Lama',
    waterways: [
      {
        id: 'sg-kelantan',
        name: 'Sungai Kelantan',
        width: 34,
        points: [
          { x: -195, z: -265 },
          { x: -172, z: -110 },
          { x: -162, z: 25 },
          { x: -175, z: 160 },
          { x: -190, z: 265 },
        ],
      },
      {
        id: 'parit-kota',
        name: 'Parit Bandar Kota Bharu',
        width: 6.5,
        points: [
          { x: -162, z: 20 },
          { x: -40, z: 26 },
          { x: 90, z: 18 },
          { x: 245, z: 12 },
        ],
      },
    ],
    roads: [
      {
        id: 'jln-sultanah-zainab',
        name: 'Jalan Sultanah Zainab',
        roadClass: 'primary',
        width: 11.5,
        points: [
          { x: -112, z: -255 },
          { x: -106, z: -80 },
          { x: -98, z: 60 },
          { x: -102, z: 250 },
        ],
      },
      {
        id: 'jln-temenggong',
        name: 'Jalan Temenggong',
        roadClass: 'primary',
        width: 11,
        points: [
          { x: -104, z: -64 },
          { x: 18, z: -62 },
          { x: 145, z: -60 },
          { x: 255, z: -58 },
        ],
      },
      {
        id: 'jln-sultan-ibrahim',
        name: 'Jalan Sultan Ibrahim',
        roadClass: 'secondary',
        width: 9,
        points: [
          { x: -100, z: 86 },
          { x: 20, z: 84 },
          { x: 148, z: 82 },
          { x: 255, z: 78 },
        ],
      },
      {
        id: 'jln-mahmood',
        name: 'Jalan Mahmood',
        roadClass: 'secondary',
        width: 9,
        points: [
          { x: 22, z: -240 },
          { x: 18, z: -62 },
          { x: 20, z: 84 },
          { x: 24, z: 235 },
        ],
      },
      {
        id: 'jln-bayam',
        name: 'Jalan Bayam',
        roadClass: 'secondary',
        width: 8.5,
        points: [
          { x: 148, z: -240 },
          { x: 145, z: -60 },
          { x: 148, z: 82 },
          { x: 150, z: 235 },
        ],
      },
    ],
    reliefSpecs: [
      {
        id: 'shelter-sk-zainab',
        name: 'SK Zainab 1',
        shelterType: 'School (example public building, not a designated PPS)',
        cx: 196,
        cz: -120,
        w: 44,
        d: 28,
        height: 12.5,
        lShape: true,
      },
      {
        id: 'shelter-dewan-jubli-perak',
        name: 'Dewan Jubli Perak MPKB',
        shelterType: 'Community hall (example public building, not a designated PPS)',
        cx: 198,
        cz: 138,
        w: 40,
        d: 28,
        height: 11.5,
      },
      {
        id: 'shelter-smk-kota-bharu',
        name: 'SMK Kota Bharu',
        shelterType: 'School (example public building, not a designated PPS)',
        cx: 84,
        cz: -145,
        w: 38,
        d: 26,
        height: 12,
      },
    ],
    urbanBlocks: [
      { minX: -90, maxX: 8, minZ: -210, maxZ: -78, density: 0.78, kind: 'commercial', minH: 7, maxH: 13 },
      { minX: -90, maxX: 8, minZ: -48, maxZ: 70, density: 0.82, kind: 'commercial', minH: 6.5, maxH: 12.5 },
      { minX: -90, maxX: 10, minZ: 98, maxZ: 220, density: 0.76, kind: 'residential', minH: 5.5, maxH: 9 },
      { minX: 34, maxX: 134, minZ: -48, maxZ: 70, density: 0.8, kind: 'residential', minH: 6, maxH: 10.5 },
      { minX: 34, maxX: 134, minZ: 98, maxZ: 215, density: 0.74, kind: 'residential', minH: 5.5, maxH: 9.5 },
      { minX: 162, maxX: 245, minZ: -45, maxZ: 68, density: 0.72, kind: 'civic', minH: 7.5, maxH: 13 },
    ],
  }),
];

export function getPresetById(id: string): GeoEnvironment | undefined {
  return CURATED_LOCATIONS.find((loc) => loc.id === id);
}
