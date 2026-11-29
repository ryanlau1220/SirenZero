import {
  classifyRoad,
  distance2D,
  distancePointToPolyline,
  estimateBuildingHeight,
  latLonToLocalXZ,
  polygonArea,
  polygonCentroid,
} from './projection';
import type {
  BuildingFeature,
  BuildingKind,
  GeoEnvironment,
  LatLon,
  Point2D,
  ReliefCentre,
  RoadFeature,
  WaterwayFeature,
} from './types';

export interface OverpassNode {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

export interface OverpassWay {
  type: 'way';
  id: number;
  nodes?: number[];
  geometry?: Array<{ lat: number; lon: number }>;
  tags?: Record<string, string>;
}

export interface OverpassResponse {
  elements: Array<OverpassNode | OverpassWay | { type: string; id: number; tags?: Record<string, string> }>;
}

const RELIEF_AMENITIES = new Set([
  'school',
  'community_centre',
  'social_facility',
  'shelter',
  'townhall',
  'place_of_worship',
  'college',
  'public_building',
]);

const RELIEF_KEYWORDS = [
  'dewan',
  'sekolah',
  'sk ',
  'smk ',
  'sjk',
  'masjid',
  'balai raya',
  'community',
  'civic',
  'hall',
  'school',
  'shelter',
  'relief',
  'centre',
  'center',
  'stadium',
];

export function isReliefCentreCandidate(tags: Record<string, string> | undefined): {
  isRelief: boolean;
  shelterType: string;
} {
  if (!tags) return { isRelief: false, shelterType: '' };
  const amenity = tags.amenity?.toLowerCase() ?? '';
  const building = tags.building?.toLowerCase() ?? '';
  const name = (tags.name ?? '').toLowerCase();

  if (tags.emergency === 'assembly_point' || tags.social_facility === 'shelter') {
    return { isRelief: true, shelterType: 'Designated Relief Shelter' };
  }
  if (amenity === 'school' || building === 'school' || name.includes('sekolah') || name.includes('school')) {
    return { isRelief: true, shelterType: 'School Evacuation Centre (PPS)' };
  }
  if (
    amenity === 'community_centre' ||
    amenity === 'townhall' ||
    building === 'civic' ||
    building === 'public' ||
    name.includes('dewan') ||
    name.includes('balai raya') ||
    name.includes('hall')
  ) {
    return { isRelief: true, shelterType: 'Community Hall (PPS)' };
  }
  if (amenity === 'place_of_worship' || building === 'mosque' || name.includes('masjid')) {
    return { isRelief: true, shelterType: 'Higher-Ground Refuge Hall' };
  }
  if (RELIEF_AMENITIES.has(amenity)) {
    return { isRelief: true, shelterType: 'Public Relief Facility' };
  }
  if (RELIEF_KEYWORDS.some((kw) => name.includes(kw))) {
    return { isRelief: true, shelterType: 'Public Relief Facility' };
  }
  return { isRelief: false, shelterType: '' };
}

function classifyBuildingKind(tags: Record<string, string> | undefined, isRelief: boolean): BuildingKind {
  if (isRelief) return 'relief_centre';
  const b = tags?.building?.toLowerCase() ?? '';
  if (b === 'commercial' || b === 'retail' || b === 'office' || b === 'industrial') {
    return 'commercial';
  }
  if (b === 'civic' || b === 'public' || b === 'government' || b === 'hospital') {
    return 'civic';
  }
  return 'residential';
}

function resolveWayPoints(
  way: OverpassWay,
  nodeMap: Map<number, LatLon>,
  origin: LatLon
): Point2D[] {
  const coords: LatLon[] = [];
  if (way.geometry && way.geometry.length > 0) {
    for (const pt of way.geometry) {
      coords.push({ lat: pt.lat, lon: pt.lon });
    }
  } else if (way.nodes && way.nodes.length > 0) {
    for (const nid of way.nodes) {
      const n = nodeMap.get(nid);
      if (n) coords.push(n);
    }
  }
  return coords.map((c) => latLonToLocalXZ(c, origin));
}

function dedupeClosingPoint(pts: Point2D[]): Point2D[] {
  if (pts.length < 2) return pts;
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (distance2D(first, last) < 0.25) {
    return pts.slice(0, -1);
  }
  return pts;
}

/**
 * Pure parser transforming raw Overpass API JSON into a structured SirenZero 3D GeoEnvironment.
 */
export function parseOverpassToEnvironment(
  raw: OverpassResponse,
  meta: {
    id: string;
    name: string;
    region: string;
    country: string;
    center: LatLon;
    radiusMeters: number;
  }
): GeoEnvironment {
  const nodeMap = new Map<number, LatLon>();
  const poiReliefNodes: Array<{ id: string; name: string; pos: Point2D; shelterType: string }> = [];

  for (const el of raw.elements) {
    if (el.type === 'node' && 'lat' in el && 'lon' in el) {
      nodeMap.set(el.id, { lat: el.lat, lon: el.lon });
      const reliefCheck = isReliefCentreCandidate(el.tags);
      if (reliefCheck.isRelief && el.tags?.name) {
        poiReliefNodes.push({
          id: `poi-${el.id}`,
          name: el.tags.name,
          pos: latLonToLocalXZ({ lat: el.lat, lon: el.lon }, meta.center),
          shelterType: reliefCheck.shelterType,
        });
      }
    }
  }

  const waterways: WaterwayFeature[] = [];
  const rawRoads: RoadFeature[] = [];
  const rawBuildings: BuildingFeature[] = [];

  for (const el of raw.elements) {
    if (el.type !== 'way') continue;
    const way = el as OverpassWay;
    const tags = way.tags ?? {};
    const pts = resolveWayPoints(way, nodeMap, meta.center);
    if (pts.length < 2) continue;

    // 1. Waterways (rivers, canals, streams, drains)
    if (tags.waterway || tags.natural === 'water') {
      const wType = tags.waterway ?? 'water';
      const width =
        wType === 'river' ? 18 : wType === 'canal' ? 10 : wType === 'stream' ? 6 : 4;
      waterways.push({
        id: `water-${way.id}`,
        name: tags.name || (wType === 'river' ? 'Local River' : 'Drainage Canal'),
        width,
        points: pts,
        isPolygon: tags.natural === 'water' && pts.length >= 4,
      });
      continue;
    }

    // 2. Roads
    if (tags.highway) {
      const classified = classifyRoad(tags.highway);
      if (classified) {
        rawRoads.push({
          id: `road-${way.id}`,
          name: tags.name || `Road ${way.id % 1000}`,
          roadClass: classified.roadClass,
          width: classified.width,
          points: pts,
          elevation: 1.2, // refined below using waterway proximity
        });
      }
      continue;
    }

    // 3. Buildings
    if (tags.building || isReliefCentreCandidate(tags).isRelief) {
      const footprint = dedupeClosingPoint(pts);
      if (footprint.length < 3) continue;
      const area = polygonArea(footprint);
      if (area < 18) continue;

      const centroid = polygonCentroid(footprint);
      const reliefCheck = isReliefCentreCandidate(tags);
      const kind = classifyBuildingKind(tags, reliefCheck.isRelief);
      const height = estimateBuildingHeight(tags, area);

      rawBuildings.push({
        id: `bldg-${way.id}`,
        name: tags.name,
        kind,
        footprint,
        centroid,
        height,
        groundElevation: 1.2,
        shelterType: reliefCheck.isRelief ? reliefCheck.shelterType : undefined,
        capacity: reliefCheck.isRelief ? Math.max(120, Math.min(900, Math.round(area * 0.45))) : undefined,
      });
    }
  }

  // Compute realistic micro-topography elevation based on proximity to waterways
  // (low-lying riverbanks 0.25m - 0.8m, gentle rise away from river up to 3.4m)
  const computeElevation = (pt: Point2D): number => {
    if (waterways.length === 0) {
      // Gentle natural slope from SE low point to NW high ground
      const radial = Math.max(0, (pt.x * -0.004 + pt.z * -0.004 + 1.4));
      return Number(Math.max(0.25, Math.min(3.4, radial)).toFixed(2));
    }
    let minD = Infinity;
    for (const w of waterways) {
      const d = distancePointToPolyline(pt, w.points);
      if (d < minD) minD = d;
    }
    const base = 0.2 + Math.min(3.1, (minD / 210) * 2.6);
    const wave = Math.sin(pt.x * 0.015) * 0.18 + Math.cos(pt.z * 0.015) * 0.14;
    return Number(Math.max(0.2, base + wave).toFixed(2));
  };

  for (const r of rawRoads) {
    const mid = r.points[Math.floor(r.points.length / 2)];
    r.elevation = computeElevation(mid);
  }

  for (const b of rawBuildings) {
    b.groundElevation = computeElevation(b.centroid);
  }

  // Limit building count cleanly for responsive 3D geometry while preserving all relief centres
  const reliefBuildings = rawBuildings.filter((b) => b.kind === 'relief_centre');
  const nonReliefBuildings = rawBuildings
    .filter((b) => b.kind !== 'relief_centre')
    .sort((a, b) => distance2D(a.centroid, { x: 0, z: 0 }) - distance2D(b.centroid, { x: 0, z: 0 }))
    .slice(0, 320);

  // If OSM had POI nodes for schools/halls not tagged on buildings, match nearest large building
  const promotedIds = new Set<string>(reliefBuildings.map((b) => b.id));
  for (const poi of poiReliefNodes) {
    if (reliefBuildings.length >= 5) break;
    let best: BuildingFeature | null = null;
    let bestD = 75;
    for (const b of nonReliefBuildings) {
      if (promotedIds.has(b.id)) continue;
      const d = distance2D(b.centroid, poi.pos);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best) {
      best.kind = 'relief_centre';
      best.name = poi.name;
      best.shelterType = poi.shelterType;
      best.capacity = Math.max(180, Math.round(polygonArea(best.footprint) * 0.5));
      best.groundElevation = Math.max(best.groundElevation, 2.2);
      promotedIds.add(best.id);
      reliefBuildings.push(best);
    }
  }

  // Ensure at least 2 higher-ground relief centres exist in reconstructed scenes
  if (reliefBuildings.length < 2 && nonReliefBuildings.length >= 6) {
    const candidates = [...nonReliefBuildings]
      .filter((b) => !promotedIds.has(b.id))
      .sort((a, b) => polygonArea(b.footprint) + b.groundElevation * 120 - (polygonArea(a.footprint) + a.groundElevation * 120));

    const labels = ['Higher-Ground Community Hall (PPS)', 'District School Evacuation Centre (PPS)'];
    for (const cand of candidates) {
      if (reliefBuildings.length >= 2) break;
      const tooClose = reliefBuildings.some((r) => distance2D(r.centroid, cand.centroid) < 90);
      if (tooClose) continue;
      cand.kind = 'relief_centre';
      cand.name = cand.name || labels[reliefBuildings.length] || `Relief Centre ${reliefBuildings.length + 1}`;
      cand.shelterType = 'Designated Community Shelter (PPS)';
      cand.capacity = Math.max(220, Math.min(750, Math.round(polygonArea(cand.footprint) * 0.55)));
      cand.groundElevation = Math.max(cand.groundElevation, 2.35);
      promotedIds.add(cand.id);
      reliefBuildings.push(cand);
    }
  }

  const finalBuildings = [
    ...reliefBuildings,
    ...nonReliefBuildings.filter((b) => !promotedIds.has(b.id)),
  ];

  const reliefCentres: ReliefCentre[] = reliefBuildings.slice(0, 6).map((b, idx) => ({
    id: `pps-${idx + 1}`,
    buildingId: b.id,
    name: b.name || `Relief Centre ${idx + 1}`,
    shelterType: b.shelterType || 'Community Relief Centre (PPS)',
    capacity: b.capacity || 300,
    position: b.centroid,
    elevation: Math.max(2.1, b.groundElevation),
  }));

  // Pick a realistic home location in a low-to-mid lying residential area near a road
  let homePoint: Point2D = { x: -30, z: 45 };
  let homeLabel = 'Residential Home Point';
  const residentialRoads = rawRoads.filter((r) => r.roadClass === 'residential' || r.roadClass === 'secondary');
  if (residentialRoads.length > 0) {
    const sorted = [...residentialRoads].sort((a, b) => a.elevation - b.elevation);
    const chosen = sorted[Math.min(2, sorted.length - 1)];
    const pt = chosen.points[Math.floor(chosen.points.length / 2)];
    homePoint = { x: pt.x, z: pt.z };
    homeLabel = chosen.name ? `Home near ${chosen.name}` : 'Your Neighbourhood Starting Point';
  }

  const half = Math.max(260, meta.radiusMeters);

  return {
    id: meta.id,
    name: meta.name,
    region: meta.region,
    country: meta.country,
    center: meta.center,
    radiusMeters: meta.radiusMeters,
    source: 'osm-live',
    summary: `Reconstructed ${finalBuildings.length} buildings, ${rawRoads.length} road segments, ${waterways.length} waterways, and ${reliefCentres.length} relief centres from OpenStreetMap.`,
    homePoint,
    homeLabel,
    buildings: finalBuildings,
    roads: rawRoads.slice(0, 220),
    waterways: waterways.slice(0, 40),
    reliefCentres,
    terrainBounds: {
      minX: -half,
      maxX: half,
      minZ: -half,
      maxZ: half,
    },
  };
}
