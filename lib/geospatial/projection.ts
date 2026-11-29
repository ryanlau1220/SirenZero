import type { LatLon, Point2D, RoadClass } from './types';

const EARTH_RADIUS_M = 6378137;
const DEG_TO_RAD = Math.PI / 180;

/**
 * Projects WGS84 (lat, lon) onto a local metric tangent plane centered at `origin`.
 * +X points East, +Z points South (matching Three.js right-handed Y-up map orientation
 * where North is -Z and East is +X).
 */
export function latLonToLocalXZ(point: LatLon, origin: LatLon): Point2D {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  const x = (point.lon - origin.lon) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat;
  const z = -(point.lat - origin.lat) * DEG_TO_RAD * EARTH_RADIUS_M;
  return { x, z };
}

/**
 * Inverse projection from local meters (x, z) back to WGS84 (lat, lon).
 */
export function localXZToLatLon(point: Point2D, origin: LatLon): LatLon {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD) || 1;
  const lat = origin.lat - point.z / (DEG_TO_RAD * EARTH_RADIUS_M);
  const lon = origin.lon + point.x / (DEG_TO_RAD * EARTH_RADIUS_M * cosLat);
  return { lat, lon };
}

export function distance2D(a: Point2D, b: Point2D): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.hypot(dx, dz);
}

/**
 * Computes centroid of a 2D polygon footprint.
 */
export function polygonCentroid(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, z: 0 };
  let sumX = 0;
  let sumZ = 0;
  for (const p of points) {
    sumX += p.x;
    sumZ += p.z;
  }
  return { x: sumX / points.length, z: sumZ / points.length };
}

/**
 * Computes signed area in square meters (positive for CCW in XZ).
 */
export function polygonArea(points: Point2D[]): number {
  if (points.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    area += points[i].x * points[j].z - points[j].x * points[i].z;
  }
  return Math.abs(area) * 0.5;
}

/**
 * Estimates building height in meters from OpenStreetMap tags.
 */
export function estimateBuildingHeight(tags: Record<string, string> | undefined, footprintArea: number): number {
  if (tags) {
    if (tags.height) {
      const parsed = parseFloat(tags.height.replace(/[^\d.]/g, ''));
      if (Number.isFinite(parsed) && parsed > 2 && parsed < 220) {
        return parsed;
      }
    }
    if (tags['building:levels']) {
      const levels = parseFloat(tags['building:levels']);
      if (Number.isFinite(levels) && levels >= 1 && levels <= 60) {
        return Math.max(3.6, levels * 3.4);
      }
    }
    const bType = tags.building?.toLowerCase() ?? '';
    if (bType === 'school' || bType === 'public' || bType === 'civic' || bType === 'hospital') {
      return 11.5;
    }
    if (bType === 'apartments' || bType === 'commercial' || bType === 'office') {
      return 15;
    }
    if (bType === 'house' || bType === 'terrace' || bType === 'detached' || bType === 'residential') {
      return 6.5;
    }
  }
  if (footprintArea > 900) return 11;
  if (footprintArea > 350) return 8.5;
  return 5.8;
}

/**
 * Classifies OSM highway tags into clean road classes and standard widths (in meters).
 */
export function classifyRoad(highwayTag: string | undefined): { roadClass: RoadClass; width: number } | null {
  if (!highwayTag) return null;
  switch (highwayTag) {
    case 'motorway':
    case 'trunk':
    case 'primary':
    case 'primary_link':
      return { roadClass: 'primary', width: 11.5 };
    case 'secondary':
    case 'secondary_link':
    case 'tertiary':
    case 'tertiary_link':
      return { roadClass: 'secondary', width: 8.5 };
    case 'residential':
    case 'unclassified':
    case 'living_street':
    case 'service':
      return { roadClass: 'residential', width: 6.0 };
    case 'footway':
    case 'path':
    case 'pedestrian':
      return { roadClass: 'footway', width: 2.6 };
    default:
      return null;
  }
}

/**
 * Computes minimum distance from point p to a polyline.
 */
export function distancePointToPolyline(p: Point2D, line: Point2D[]): number {
  if (line.length === 0) return Infinity;
  if (line.length === 1) return distance2D(p, line[0]);
  let minDist = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    let t = 0;
    if (lenSq > 1e-6) {
      t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / lenSq));
    }
    const projX = a.x + t * abx;
    const projZ = a.z + t * abz;
    const d = Math.hypot(p.x - projX, p.z - projZ);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

/** Elevation used for every feature when no waterway is mapped to estimate from. */
export const FLAT_DEFAULT_ELEVATION_M = 1.2;
/**
 * Estimated ground elevation above the local river-bank datum: 0.2 m at the water's edge,
 * rising linearly to 3.3 m about 250 m away. This is a modelling assumption, not measured terrain.
 */
export function estimateElevationFromWaterwayDistance(distanceMeters: number): number {
  const rise = Math.min(3.1, (Math.max(0, distanceMeters) / 210) * 2.6);
  return Number((0.2 + rise).toFixed(2));
}
