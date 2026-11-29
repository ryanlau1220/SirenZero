import {
  classifyRoad,
  estimateElevationFromWaterwayDistance,
  FLAT_DEFAULT_ELEVATION_M,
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
  TerrainInfo,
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

/**
 * Public building types offered as simulated shelter placeholders. Only explicit OSM tags count;
 * names are never matched, and no building is promoted or invented to fill a quota.
 */
const CANDIDATE_AMENITIES: Record<string, string> = {
  school: 'School',
  college: 'College',
  community_centre: 'Community centre',
  townhall: 'Town hall',
  place_of_worship: 'Place of worship',
};
const CANDIDATE_BUILDINGS: Record<string, string> = {
  school: 'School',
  college: 'College',
  mosque: 'Place of worship',
  church: 'Place of worship',
  temple: 'Place of worship',
};
export const CANDIDATE_SHELTER_NOTE = 'candidate public building, not a designated PPS';
export const MAX_SHELTER_CANDIDATES = 6;
export function isReliefCentreCandidate(tags: Record<string, string> | undefined): {
  isRelief: boolean;
  shelterType: string;
} {
  if (!tags) return { isRelief: false, shelterType: '' };
  const label =
    CANDIDATE_AMENITIES[tags.amenity?.toLowerCase() ?? ''] ??
    CANDIDATE_BUILDINGS[tags.building?.toLowerCase() ?? ''];
  if (!label) return { isRelief: false, shelterType: '' };
  return { isRelief: true, shelterType: `${label} (${CANDIDATE_SHELTER_NOTE})` };
}
function pointInPolygon(p: Point2D, polygon: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if ((a.z > p.z) !== (b.z > p.z) && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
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
): { points: Point2D[]; nodeKeys?: string[] } {
  if (way.geometry && way.geometry.length > 0) {
    const points = way.geometry.map((pt) => latLonToLocalXZ({ lat: pt.lat, lon: pt.lon }, origin));
    // `out geom` lists geometry in the same order as `nodes`, so node IDs identify junctions.
    const nodeKeys =
      way.nodes && way.nodes.length === way.geometry.length ? way.nodes.map((id) => `osm-${id}`) : undefined;
    return { points, nodeKeys };
  }
  const points: Point2D[] = [];
  const nodeKeys: string[] = [];
  for (const nid of way.nodes ?? []) {
    const n = nodeMap.get(nid);
    if (!n) continue;
    points.push(latLonToLocalXZ(n, origin));
    nodeKeys.push(`osm-${nid}`);
  }
  return { points, nodeKeys: points.length > 0 ? nodeKeys : undefined };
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
  const poiReliefNodes: Array<{ name?: string; pos: Point2D; shelterType: string }> = [];

  for (const el of raw.elements) {
    if (el.type === 'node' && 'lat' in el && 'lon' in el) {
      nodeMap.set(el.id, { lat: el.lat, lon: el.lon });
      const reliefCheck = isReliefCentreCandidate(el.tags);
      if (reliefCheck.isRelief) {
        poiReliefNodes.push({
          name: el.tags?.name,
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
    const { points: pts, nodeKeys } = resolveWayPoints(way, nodeMap, meta.center);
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
          // Unnamed roads stay unnamed so a scenario cannot target them by an invented name.
          name: tags.name?.trim() ?? '',
          roadClass: classified.roadClass,
          width: classified.width,
          points: pts,
          nodeKeys,
          elevation: FLAT_DEFAULT_ELEVATION_M, // estimated below
        });
      }
      continue;
    }

    // 3. Buildings
    if (tags.building) {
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
        groundElevation: FLAT_DEFAULT_ELEVATION_M, // estimated below
        shelterType: reliefCheck.isRelief ? reliefCheck.shelterType : undefined,
      });
    }
  }

  // Elevation is an estimate, not measured terrain: it rises with distance from the nearest mapped
  // waterway. With no waterways mapped, everything gets the same default rather than an invented slope.
  const terrain: TerrainInfo = {
    source: 'estimated',
    method: waterways.length > 0 ? 'waterway-distance' : 'flat-default',
  };
  const computeElevation = (pt: Point2D): number => {
    if (waterways.length === 0) return FLAT_DEFAULT_ELEVATION_M;
    let minD = Infinity;
    for (const w of waterways) {
      const d = distancePointToPolyline(pt, w.points);
      if (d < minD) minD = d;
    }
    return estimateElevationFromWaterwayDistance(minD);
  };
  for (const r of rawRoads) {
    const mid = r.points[Math.floor(r.points.length / 2)];
    r.elevation = computeElevation(mid);
  }
  for (const b of rawBuildings) {
    b.groundElevation = computeElevation(b.centroid);
  }
  // A mapped amenity point marks the building it lies inside. Nothing is matched by proximity.
  for (const poi of poiReliefNodes) {
    const host = rawBuildings.find((b) => b.kind !== 'relief_centre' && pointInPolygon(poi.pos, b.footprint));
    if (!host) continue;
    host.kind = 'relief_centre';
    host.name = host.name || poi.name;
    host.shelterType = poi.shelterType;
  }
  const byDistanceFromCentre = (a: BuildingFeature, b: BuildingFeature) =>
    distance2D(a.centroid, { x: 0, z: 0 }) - distance2D(b.centroid, { x: 0, z: 0 });
  const reliefBuildings = rawBuildings
    .filter((b) => b.kind === 'relief_centre')
    .sort(byDistanceFromCentre)
    .slice(0, MAX_SHELTER_CANDIDATES);
  const reliefIds = new Set(reliefBuildings.map((b) => b.id));
  // Candidates beyond the limit are drawn as ordinary civic buildings.
  for (const b of rawBuildings) {
    if (b.kind === 'relief_centre' && !reliefIds.has(b.id)) {
      b.kind = 'civic';
      b.shelterType = undefined;
    }
  }
  // Limit building count for responsive 3D geometry while keeping every shelter candidate.
  const nonReliefBuildings = rawBuildings
    .filter((b) => !reliefIds.has(b.id))
    .sort(byDistanceFromCentre)
    .slice(0, 320);
  const finalBuildings = [...reliefBuildings, ...nonReliefBuildings];
  const reliefCentres: ReliefCentre[] = reliefBuildings.map((b, idx) => ({
    id: `shelter-${idx + 1}`,
    buildingId: b.id,
    name: b.name?.trim() || `Unnamed ${(b.shelterType ?? 'public building').split(' (')[0].toLowerCase()}`,
    shelterType: b.shelterType ?? `Public building (${CANDIDATE_SHELTER_NOTE})`,
    position: b.centroid,
    elevation: b.groundElevation,
  }));
  // Keep the roads nearest the centre so trimming drops outer roads, not random ones.
  const roads = [...rawRoads]
    .sort(
      (a, b) =>
        distancePointToPolyline({ x: 0, z: 0 }, a.points) - distancePointToPolyline({ x: 0, z: 0 }, b.points)
    )
    .slice(0, 220);
  // Pick a realistic home location in a low-to-mid lying residential area near a road
  let homePoint: Point2D = { x: -30, z: 45 };
  let homeLabel = 'Residential Home Point';
  const residentialRoads = roads.filter((r) => r.roadClass === 'residential' || r.roadClass === 'secondary');
  if (residentialRoads.length > 0) {
    const sorted = [...residentialRoads].sort((a, b) => a.elevation - b.elevation);
    const chosen = sorted[Math.min(2, sorted.length - 1)];
    const pt = chosen.points[Math.floor(chosen.points.length / 2)];
    homePoint = { x: pt.x, z: pt.z };
    homeLabel = chosen.name ? `Home near ${chosen.name}` : 'Your neighbourhood starting point';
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
    summary: `Reconstructed ${finalBuildings.length} buildings, ${roads.length} road segments and ${waterways.length} waterways from OpenStreetMap, with ${reliefCentres.length} mapped public buildings as simulated shelters. Elevation is estimated.`,
    homePoint,
    homeLabel,
    buildings: finalBuildings,
    roads,
    waterways: waterways.slice(0, 40),
    reliefCentres,
    terrain,
    terrainBounds: {
      minX: -half,
      maxX: half,
      minZ: -half,
      maxZ: half,
    },
  };
}
