import type { Point2D, RoadFeature } from './types';

const EPS = 1e-6;

/** Junction key for a point without an explicit node ID. Only exactly equal coordinates match. */
export function coordinateKey(p: Point2D): string {
  return `xy:${p.x.toFixed(3)},${p.z.toFixed(3)}`;
}

function segmentIntersection(a1: Point2D, a2: Point2D, b1: Point2D, b2: Point2D): { ta: number; tb: number } | null {
  const rx = a2.x - a1.x;
  const rz = a2.z - a1.z;
  const sx = b2.x - b1.x;
  const sz = b2.z - b1.z;
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < EPS) return null; // parallel or collinear: not treated as a junction
  const qx = b1.x - a1.x;
  const qz = b1.z - a1.z;
  const ta = (qx * sz - qz * sx) / denom;
  const tb = (qx * rz - qz * rx) / denom;
  if (ta < -EPS || ta > 1 + EPS || tb < -EPS || tb > 1 + EPS) return null;
  return { ta, tb };
}

/**
 * For hand-drawn roads that are meant to be at-grade streets: inserts a shared junction point
 * wherever two roads cross or touch, and assigns `nodeKeys`. Do not use this for OSM data, where
 * crossings without a shared node are often bridges or tunnels.
 */
export function withJunctionKeys<T extends Omit<RoadFeature, 'elevation'>>(roads: T[]): T[] {
  // insertions[road][segment] = points to add inside that segment, with their parameter t
  const insertions = roads.map((r) => r.points.map(() => [] as Array<{ t: number; point: Point2D }>));

  for (let i = 0; i < roads.length; i++) {
    for (let j = i + 1; j < roads.length; j++) {
      const a = roads[i].points;
      const b = roads[j].points;
      for (let si = 0; si < a.length - 1; si++) {
        for (let sj = 0; sj < b.length - 1; sj++) {
          const hit = segmentIntersection(a[si], a[si + 1], b[sj], b[sj + 1]);
          if (!hit) continue;
          const ta = Math.min(1, Math.max(0, hit.ta));
          const tb = Math.min(1, Math.max(0, hit.tb));
          // Snap to an existing vertex when the crossing lands on one, so keys match exactly.
          let point: Point2D;
          if (ta < EPS) point = a[si];
          else if (ta > 1 - EPS) point = a[si + 1];
          else if (tb < EPS) point = b[sj];
          else if (tb > 1 - EPS) point = b[sj + 1];
          else point = { x: a[si].x + ta * (a[si + 1].x - a[si].x), z: a[si].z + ta * (a[si + 1].z - a[si].z) };
          if (ta > EPS && ta < 1 - EPS) insertions[i][si].push({ t: ta, point });
          if (tb > EPS && tb < 1 - EPS) insertions[j][sj].push({ t: tb, point });
        }
      }
    }
  }

  return roads.map((road, ri) => {
    const points: Point2D[] = [];
    road.points.forEach((p, si) => {
      points.push(p);
      if (si < road.points.length - 1) {
        for (const ins of insertions[ri][si].sort((x, y) => x.t - y.t)) points.push(ins.point);
      }
    });
    return { ...road, points, nodeKeys: points.map(coordinateKey) };
  });
}
