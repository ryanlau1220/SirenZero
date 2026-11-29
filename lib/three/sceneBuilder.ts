import * as THREE from 'three';
import { isRoadFlooded } from '@/lib/geospatial/routing';
import type {
  BuildingFeature,
  DisasterState,
  GeoEnvironment,
  Point2D,
  ReliefCentre,
  RoadFeature,
  RouteEvaluation,
  WaterwayFeature,
} from '@/lib/geospatial/types';

export interface VehicleAgent {
  group: THREE.Group;
  road: RoadFeature;
  segmentIndex: number;
  t: number; // 0..1 along current segment
  direction: 1 | -1;
  baseSpeed: number; // m/s
  currentSpeed: number;
  laneOffset: number;
  position: THREE.Vector3;
  heading: number;
}

export interface PedestrianAgent {
  group: THREE.Group;
  road: RoadFeature;
  segmentIndex: number;
  t: number;
  direction: 1 | -1;
  speed: number;
  sideOffset: number;
  phase: number;
}

export interface BuiltEnvironmentHandles {
  root: THREE.Group;
  interactables: THREE.Object3D[];
  reliefMeshes: Map<string, THREE.Mesh>;
  vehicles: VehicleAgent[];
  pedestrians: PedestrianAgent[];
  floodMesh: THREE.Mesh;
  floodUniforms: { uTime: { value: number } };
  blockageGroup: THREE.Group;
  routeGroup: THREE.Group;
  rainLines: THREE.LineSegments;
  rainPositions: Float32Array;
  dispose: () => void;
}

/**
 * Generates a crisp architectural off-white ground grid texture reminiscent of civic CAD models.
 */
export function createParcelGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FAFBFD';
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural parcel subdivisions
  ctx.strokeStyle = '#E5EAF0';
  ctx.lineWidth = 1.5;
  const step = size / 8;
  for (let i = 0; i <= 8; i++) {
    const pos = i * step;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }

  // Major block line
  ctx.strokeStyle = '#CFD8E3';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  // Subtle topographic hatch marks in one corner
  ctx.strokeStyle = '#EDF1F6';
  ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(12 + i * 10, 12);
    ctx.lineTo(24 + i * 10, 28);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

/**
 * Generates the iconic crisp white square civic evacuation sign with emerald running-person figure
 * matching the reference geospatial visualization.
 */
export function createEvacuationSignTexture(highlighted: boolean): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  // Drop shadow card base
  ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.beginPath();
  ctx.roundRect(22, 26, size - 44, size - 44, 18);
  ctx.fill();

  // Crisp white civic plaque
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(18, 18, size - 36, size - 36, 16);
  ctx.fill();

  // Crisp border (stronger emerald when highlighted)
  ctx.strokeStyle = highlighted ? '#059669' : '#CBD5E1';
  ctx.lineWidth = highlighted ? 10 : 5;
  ctx.stroke();

  // Green ground oval platform beneath running person (matches reference sign!)
  ctx.fillStyle = '#059669';
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.72, 64, 24, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.72, 46, 14, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#059669';
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.72, 28, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Stylized running evacuation figure in civic green
  ctx.fillStyle = '#059669';
  ctx.strokeStyle = '#059669';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Head
  ctx.beginPath();
  ctx.arc(146, 70, 15, 0, Math.PI * 2);
  ctx.fill();

  // Torso
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(136, 92);
  ctx.lineTo(116, 134);
  ctx.stroke();

  // Forward arm
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(132, 98);
  ctx.lineTo(164, 108);
  ctx.lineTo(176, 92);
  ctx.stroke();

  // Back arm
  ctx.beginPath();
  ctx.moveTo(132, 98);
  ctx.lineTo(100, 104);
  ctx.lineTo(86, 120);
  ctx.stroke();

  // Front leg
  ctx.lineWidth = 15;
  ctx.beginPath();
  ctx.moveTo(116, 134);
  ctx.lineTo(148, 150);
  ctx.lineTo(156, 178);
  ctx.stroke();

  // Back leg
  ctx.beginPath();
  ctx.moveTo(116, 134);
  ctx.lineTo(94, 160);
  ctx.lineTo(74, 172);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a subtle radial soft contact shadow disc texture.
 */
function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.42)');
  grad.addColorStop(0.65, 'rgba(15, 23, 42, 0.16)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Creates a ribbon mesh along a 2D polyline at elevation `y`.
 */
function createPolylineRibbon(
  points: Point2D[],
  width: number,
  y: number
): THREE.BufferGeometry | null {
  if (points.length < 2) return null;
  const hw = width * 0.5;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const curr = points[i];
    const next = points[Math.min(points.length - 1, i + 1)];

    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;

    // Perpendicular vector in XZ
    const nx = -dz;
    const nz = dx;

    positions.push(curr.x + nx * hw, y, curr.z + nz * hw);
    positions.push(curr.x - nx * hw, y, curr.z - nz * hw);
    normals.push(0, 1, 0, 0, 1, 0);

    if (i < points.length - 1) {
      const base = i * 2;
      // CCW winding in XZ plane so face normal points +Y upward
      indices.push(base, base + 2, base + 1);
      indices.push(base + 1, base + 2, base + 3);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setIndex(indices);
  return geom;
}

/**
 * Builds an extruded 3D building mesh from a 2D footprint with bevels and crisp architectural finish.
 */
function buildExtrudedBuildingMesh(
  b: BuildingFeature,
  material: THREE.Material,
  edgeMaterial: THREE.LineBasicMaterial
): THREE.Mesh | null {
  if (b.footprint.length < 3) return null;
  const shape = new THREE.Shape();
  // Note: ExtrudeGeometry extrudes along +Z, then we rotateX(-PI/2) so shape (x, y) maps to (x, -z)
  shape.moveTo(b.footprint[0].x, -b.footprint[0].z);
  for (let i = 1; i < b.footprint.length; i++) {
    shape.lineTo(b.footprint[i].x, -b.footprint[i].z);
  }
  shape.closePath();

  const extrudeGeom = new THREE.ExtrudeGeometry(shape, {
    depth: b.height,
    bevelEnabled: true,
    bevelThickness: 0.22,
    bevelSize: 0.16,
    bevelSegments: 1,
    curveSegments: 1,
  });
  extrudeGeom.rotateX(-Math.PI / 2);

  const mesh = new THREE.Mesh(extrudeGeom, material);
  mesh.position.y = 0;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  // Crisp subtle architectural edge lines for visual clarity matching architectural models
  const edges = new THREE.EdgesGeometry(extrudeGeom, 28);
  const line = new THREE.LineSegments(edges, edgeMaterial);
  mesh.add(line);

  return mesh;
}

/**
 * Builds a composite 6-part 3D magenta vehicle (chassis + cabin + tinted windows + 4 wheels + headlights + contact shadow)
 * pivoted at bottom-center so it sits flush on road height.
 */
function createCompositeVehicle(
  sharedGeoms: {
    chassis: THREE.BoxGeometry;
    cabin: THREE.BoxGeometry;
    glass: THREE.BoxGeometry;
    wheel: THREE.CylinderGeometry;
    headlight: THREE.BoxGeometry;
    shadow: THREE.CircleGeometry;
  },
  sharedMats: {
    body: THREE.MeshStandardMaterial;
    cabin: THREE.MeshStandardMaterial;
    glass: THREE.MeshStandardMaterial;
    wheel: THREE.MeshStandardMaterial;
    headlight: THREE.MeshStandardMaterial;
    shadow: THREE.MeshBasicMaterial;
  }
): THREE.Group {
  const group = new THREE.Group();

  // Contact shadow disc
  const shadow = new THREE.Mesh(sharedGeoms.shadow, sharedMats.shadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  // Primary hull / chassis (magenta)
  const chassis = new THREE.Mesh(sharedGeoms.chassis, sharedMats.body);
  chassis.position.y = 0.72;
  chassis.castShadow = true;
  group.add(chassis);

  // Secondary cabin roof
  const cabin = new THREE.Mesh(sharedGeoms.cabin, sharedMats.cabin);
  cabin.position.set(0, 1.4, -0.2);
  cabin.castShadow = true;
  group.add(cabin);

  // Accent windshield & rear glass strip
  const glass = new THREE.Mesh(sharedGeoms.glass, sharedMats.glass);
  glass.position.set(0, 1.38, -0.18);
  group.add(glass);

  // 4 wheels
  const wheelOffsets: Array<[number, number]> = [
    [-1.08, 1.3],
    [1.08, 1.3],
    [-1.08, -1.3],
    [1.08, -1.3],
  ];
  for (const [wx, wz] of wheelOffsets) {
    const wheel = new THREE.Mesh(sharedGeoms.wheel, sharedMats.wheel);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.36, wz);
    group.add(wheel);
  }

  // Headlights on front (+Z local forward)
  const hlLeft = new THREE.Mesh(sharedGeoms.headlight, sharedMats.headlight);
  hlLeft.position.set(-0.68, 0.75, 2.25);
  const hlRight = new THREE.Mesh(sharedGeoms.headlight, sharedMats.headlight);
  hlRight.position.set(0.68, 0.75, 2.25);
  group.add(hlLeft, hlRight);

  return group;
}

/**
 * Builds a composite 3-part green stylized pedestrian figure matching the reference image.
 */
function createCompositePedestrian(
  bodyGeom: THREE.CylinderGeometry,
  headGeom: THREE.SphereGeometry,
  shadowGeom: THREE.CircleGeometry,
  bodyMat: THREE.MeshStandardMaterial,
  headMat: THREE.MeshStandardMaterial,
  shadowMat: THREE.MeshBasicMaterial
): THREE.Group {
  const group = new THREE.Group();

  const shadow = new THREE.Mesh(shadowGeom, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  const body = new THREE.Mesh(bodyGeom, bodyMat);
  body.position.y = 1.45;
  group.add(body);

  const head = new THREE.Mesh(headGeom, headMat);
  head.position.y = 2.95;
  group.add(head);

  return group;
}

/**
 * Builds a composite 3D road blockage barricade with striped barrier + 2 hazard cones.
 */
function createRoadBlockageMesh(): THREE.Group {
  const group = new THREE.Group();

  const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.1 });
  const amberMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.15 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75, metalness: 0.2 });

  // Barrier legs
  const legGeom = new THREE.BoxGeometry(0.45, 2.2, 0.45);
  const leftLeg = new THREE.Mesh(legGeom, darkMat);
  leftLeg.position.set(-3.2, 1.1, 0);
  const rightLeg = new THREE.Mesh(legGeom, darkMat);
  rightLeg.position.set(3.2, 1.1, 0);
  group.add(leftLeg, rightLeg);

  // Crossbar board
  const board = new THREE.Mesh(new THREE.BoxGeometry(7.6, 1.1, 0.45), redMat);
  board.position.set(0, 2.1, 0);
  board.castShadow = true;
  group.add(board);

  // Amber warning stripe & beacon top
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.14, 0.5), amberMat);
  stripe.position.set(0, 2.1, 0);
  group.add(stripe);

  // Two flanking hazard cones
  const coneGeom = new THREE.ConeGeometry(0.75, 2.0, 10);
  const coneLeft = new THREE.Mesh(coneGeom, amberMat);
  coneLeft.position.set(-4.6, 1.0, 1.2);
  const coneRight = new THREE.Mesh(coneGeom, amberMat);
  coneRight.position.set(4.6, 1.0, -1.2);
  group.add(coneLeft, coneRight);

  return group;
}

/**
 * Builds the complete Three.js scene subtree for a GeoEnvironment.
 */
export function buildGeospatialScene(
  env: GeoEnvironment,
  maxAnisotropy: number
): BuiltEnvironmentHandles {
  const root = new THREE.Group();
  const interactables: THREE.Object3D[] = [];
  const reliefMeshes = new Map<string, THREE.Mesh>();
  const disposableGeoms: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTex: THREE.Texture[] = [];

  // 1. Extended Architectural White Ground Plane (extends far to horizon fog)
  const parcelTex = createParcelGridTexture(maxAnisotropy);
  disposableTex.push(parcelTex);
  const groundGeom = new THREE.PlaneGeometry(2400, 2400, 1, 1);
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: parcelTex,
    roughness: 0.94,
    metalness: 0.0,
  });
  disposableGeoms.push(groundGeom);
  disposableMats.push(groundMat);

  const ground = new THREE.Mesh(groundGeom, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.receiveShadow = true;
  root.add(ground);

  // 2. Waterways / Rivers & Canals (crisp cobalt edge + bright sky-blue channel)
  const waterEdgeMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.55,
    metalness: 0.05,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const waterFillMat = new THREE.MeshStandardMaterial({
    color: 0x60a5fa,
    roughness: 0.25,
    metalness: 0.12,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  disposableMats.push(waterEdgeMat, waterFillMat);

  for (const w of env.waterways) {
    const outer = createPolylineRibbon(w.points, w.width + 2.0, 0.04);
    const inner = createPolylineRibbon(w.points, w.width, 0.065);
    if (outer) {
      disposableGeoms.push(outer);
      const mOuter = new THREE.Mesh(outer, waterEdgeMat);
      mOuter.receiveShadow = true;
      root.add(mOuter);
    }
    if (inner) {
      disposableGeoms.push(inner);
      const mInner = new THREE.Mesh(inner, waterFillMat);
      mInner.receiveShadow = true;
      root.add(mInner);
    }
  }

  // 3. Road Network (light cool-grey paved strips + thin darker curb borders)
  const roadCurbMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.85,
    metalness: 0.0,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const roadSurfaceMat = new THREE.MeshStandardMaterial({
    color: 0xdbe2ea,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const primaryRoadSurfaceMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.84,
    metalness: 0.02,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  disposableMats.push(roadCurbMat, roadSurfaceMat, primaryRoadSurfaceMat);

  for (const r of env.roads) {
    const curb = createPolylineRibbon(r.points, r.width + 1.4, 0.085);
    const deck = createPolylineRibbon(
      r.points,
      r.width,
      r.roadClass === 'primary' ? 0.12 : 0.105
    );
    if (curb) {
      disposableGeoms.push(curb);
      const mCurb = new THREE.Mesh(curb, roadCurbMat);
      mCurb.receiveShadow = true;
      root.add(mCurb);
    }
    if (deck) {
      disposableGeoms.push(deck);
      const mDeck = new THREE.Mesh(
        deck,
        r.roadClass === 'primary' ? primaryRoadSurfaceMat : roadSurfaceMat
      );
      mDeck.receiveShadow = true;
      root.add(mDeck);
    }
  }

  // 4. Neutral Architectural Buildings & Vivid Green Relief Centres
  const resBldgMat = new THREE.MeshStandardMaterial({
    color: 0x8d97a3,
    roughness: 0.78,
    metalness: 0.06,
  });
  const commBldgMat = new THREE.MeshStandardMaterial({
    color: 0x7b8694,
    roughness: 0.7,
    metalness: 0.1,
  });
  const civicBldgMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b0,
    roughness: 0.72,
    metalness: 0.08,
  });
  const neutralEdgeMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.35,
  });
  const reliefEdgeMat = new THREE.LineBasicMaterial({
    color: 0x065f46,
    transparent: true,
    opacity: 0.55,
  });
  disposableMats.push(resBldgMat, commBldgMat, civicBldgMat, neutralEdgeMat, reliefEdgeMat);

  const signDefaultTex = createEvacuationSignTexture(false);
  const signHighlightTex = createEvacuationSignTexture(true);
  disposableTex.push(signDefaultTex, signHighlightTex);

  const reliefByBuildingId = new Map<string, ReliefCentre>();
  for (const s of env.reliefCentres) {
    reliefByBuildingId.set(s.buildingId, s);
  }

  for (const b of env.buildings) {
    if (b.kind === 'relief_centre') {
      const shelter = reliefByBuildingId.get(b.id);
      const mat = new THREE.MeshStandardMaterial({
        color: 0x059669,
        emissive: 0x047857,
        emissiveIntensity: 0.12,
        roughness: 0.55,
        metalness: 0.06,
      });
      disposableMats.push(mat);

      const mesh = buildExtrudedBuildingMesh(b, mat, reliefEdgeMat);
      if (mesh && shelter) {
        mesh.userData = {
          interactType: 'shelter',
          shelterId: shelter.id,
          shelterName: shelter.name,
        };
        root.add(mesh);
        interactables.push(mesh);
        reliefMeshes.set(shelter.id, mesh);

        // Floating crisp white civic evacuation sign above the green relief centre
        const spriteMat = new THREE.SpriteMaterial({
          map: signDefaultTex,
          transparent: true,
          depthTest: false,
        });
        disposableMats.push(spriteMat);
        const sprite = new THREE.Sprite(spriteMat);
        sprite.position.set(b.centroid.x, b.height + 16, b.centroid.z);
        sprite.scale.set(22, 22, 1);
        sprite.renderOrder = 20;
        sprite.userData = {
          interactType: 'shelter',
          shelterId: shelter.id,
          shelterName: shelter.name,
          signDefaultTex,
          signHighlightTex,
        };
        mesh.userData.signSprite = sprite;
        root.add(sprite);
        interactables.push(sprite);
      }
    } else {
      const mat =
        b.kind === 'commercial' ? commBldgMat : b.kind === 'civic' ? civicBldgMat : resBldgMat;
      const mesh = buildExtrudedBuildingMesh(b, mat, neutralEdgeMat);
      if (mesh) {
        root.add(mesh);
      }
    }
  }

  // 5. Home Pin Marker (distinct crisp dark-slate beacon at env.homePoint)
  const homeGroup = new THREE.Group();
  homeGroup.position.set(env.homePoint.x, 0.15, env.homePoint.z);

  const ringGeom = new THREE.RingGeometry(4.2, 6.2, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x0f172a,
    side: THREE.DoubleSide,
  });
  const homeRing = new THREE.Mesh(ringGeom, ringMat);
  homeRing.rotation.x = -Math.PI / 2;
  homeRing.position.y = 0.2;
  homeGroup.add(homeRing);

  const poleGeom = new THREE.CylinderGeometry(0.45, 0.45, 11, 12);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.4 });
  const pole = new THREE.Mesh(poleGeom, poleMat);
  pole.position.y = 5.5;
  homeGroup.add(pole);

  const capGeom = new THREE.SphereGeometry(2.6, 18, 18);
  const capMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    emissive: 0x1e293b,
    emissiveIntensity: 0.2,
    roughness: 0.25,
    metalness: 0.2,
  });
  const cap = new THREE.Mesh(capGeom, capMat);
  cap.position.y = 11.5;
  cap.userData = { interactType: 'home', label: env.homeLabel };
  homeGroup.add(cap);

  const innerDotGeom = new THREE.SphereGeometry(1.1, 12, 12);
  const innerDotMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const innerDot = new THREE.Mesh(innerDotGeom, innerDotMat);
  innerDot.position.set(0, 11.5, 1.8);
  homeGroup.add(innerDot);

  disposableGeoms.push(ringGeom, poleGeom, capGeom, innerDotGeom);
  disposableMats.push(ringMat, poleMat, capMat, innerDotMat);
  root.add(homeGroup);
  interactables.push(cap);

  // 6. Animated Composite Magenta Vehicles along the road network
  const contactTex = createContactShadowTexture();
  disposableTex.push(contactTex);

  const vehicleGeoms = {
    chassis: new THREE.BoxGeometry(2.2, 0.85, 4.4),
    cabin: new THREE.BoxGeometry(1.85, 0.75, 2.35),
    glass: new THREE.BoxGeometry(1.9, 0.45, 2.45),
    wheel: new THREE.CylinderGeometry(0.36, 0.36, 0.3, 10),
    headlight: new THREE.BoxGeometry(0.4, 0.22, 0.14),
    shadow: new THREE.CircleGeometry(2.8, 16),
  };
  const vehicleMats = {
    body: new THREE.MeshStandardMaterial({ color: 0xd946ef, roughness: 0.32, metalness: 0.2 }),
    cabin: new THREE.MeshStandardMaterial({ color: 0xc026d3, roughness: 0.4, metalness: 0.15 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.12, metalness: 0.55 }),
    wheel: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.05 }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfef08a,
      emissiveIntensity: 0.6,
      roughness: 0.2,
    }),
    shadow: new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
    }),
  };
  disposableGeoms.push(...Object.values(vehicleGeoms));
  disposableMats.push(...Object.values(vehicleMats));

  const drivableRoads = env.roads.filter((r) => r.roadClass !== 'footway' && r.points.length >= 2);
  const vehicles: VehicleAgent[] = [];
  const totalVehicles = Math.min(34, Math.max(14, drivableRoads.length * 4));

  for (let i = 0; i < totalVehicles; i++) {
    if (drivableRoads.length === 0) break;
    // Concentrate more cars on primary arterial corridors (realistic evacuation traffic)
    const road = drivableRoads[i % drivableRoads.length];
    const segCount = road.points.length - 1;
    const segmentIndex = i % segCount;
    const t = ((i * 0.31) % 0.9) + 0.05;
    const direction: 1 | -1 = i % 2 === 0 ? 1 : -1;
    const group = createCompositeVehicle(vehicleGeoms, vehicleMats);
    root.add(group);

    vehicles.push({
      group,
      road,
      segmentIndex,
      t,
      direction,
      baseSpeed: road.roadClass === 'primary' ? 14 : 10,
      currentSpeed: 10,
      laneOffset: direction === 1 ? 1.85 : -1.85,
      position: new THREE.Vector3(),
      heading: 0,
    });
  }

  // 7. Stylized Green Pedestrian Evacuees along roadsides
  const pedBodyGeom = new THREE.CylinderGeometry(0.45, 0.82, 2.5, 8);
  const pedHeadGeom = new THREE.SphereGeometry(0.58, 10, 10);
  const pedShadowGeom = new THREE.CircleGeometry(1.1, 12);
  const pedBodyMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.55, metalness: 0.05 });
  const pedHeadMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.45, metalness: 0.05 });
  disposableGeoms.push(pedBodyGeom, pedHeadGeom, pedShadowGeom);
  disposableMats.push(pedBodyMat, pedHeadMat);

  const pedestrians: PedestrianAgent[] = [];
  const totalPeds = Math.min(26, Math.max(10, drivableRoads.length * 3));
  for (let i = 0; i < totalPeds; i++) {
    if (drivableRoads.length === 0) break;
    const road = drivableRoads[(i * 2) % drivableRoads.length];
    const segCount = road.points.length - 1;
    const group = createCompositePedestrian(
      pedBodyGeom,
      pedHeadGeom,
      pedShadowGeom,
      pedBodyMat,
      pedHeadMat,
      vehicleMats.shadow
    );
    root.add(group);
    pedestrians.push({
      group,
      road,
      segmentIndex: i % segCount,
      t: (i * 0.23) % 0.95,
      direction: i % 2 === 0 ? 1 : -1,
      speed: 3.0 + (i % 3) * 0.45,
      sideOffset: (i % 2 === 0 ? 1 : -1) * (road.width * 0.5 + 1.5),
      phase: i * 1.1,
    });
  }

  // 8. Dynamic Rising Translucent Floodwater Surface (PBR MeshStandardMaterial + subtle wave shader)
  const floodUniforms = { uTime: { value: 0 } };
  const floodGeom = new THREE.PlaneGeometry(780, 780, 48, 48);
  floodGeom.rotateX(-Math.PI / 2);

  const floodMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0369a1,
    emissiveIntensity: 0.16,
    roughness: 0.18,
    metalness: 0.15,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  floodMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = floodUniforms.uTime;
    shader.vertexShader =
      `uniform float uTime;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.y += sin(position.x * 0.045 + uTime * 1.6) * 0.09
                        + cos(position.z * 0.04 + uTime * 1.3) * 0.09;`
      );
  };
  disposableGeoms.push(floodGeom);
  disposableMats.push(floodMat);

  const floodMesh = new THREE.Mesh(floodGeom, floodMat);
  floodMesh.position.y = -0.35;
  floodMesh.visible = false;
  floodMesh.renderOrder = 8;
  root.add(floodMesh);

  // 9. Dynamic Rain Curtain (LineSegments)
  const rainCount = 420;
  const rainPositions = new Float32Array(rainCount * 6);
  for (let i = 0; i < rainCount; i++) {
    const rx = (Math.random() - 0.5) * 460;
    const ry = 10 + Math.random() * 140;
    const rz = (Math.random() - 0.5) * 460;
    rainPositions[i * 6] = rx;
    rainPositions[i * 6 + 1] = ry;
    rainPositions[i * 6 + 2] = rz;
    rainPositions[i * 6 + 3] = rx - 1.2;
    rainPositions[i * 6 + 4] = ry - 8.5;
    rainPositions[i * 6 + 5] = rz;
  }
  const rainGeom = new THREE.BufferGeometry();
  rainGeom.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.28,
  });
  disposableGeoms.push(rainGeom);
  disposableMats.push(rainMat);
  const rainLines = new THREE.LineSegments(rainGeom, rainMat);
  rainLines.visible = false;
  rainLines.frustumCulled = false;
  root.add(rainLines);

  // 10. Dynamic Containers for Road Blockages & Evacuation Route Overlay
  const blockageGroup = new THREE.Group();
  const routeGroup = new THREE.Group();
  root.add(blockageGroup, routeGroup);

  const dispose = () => {
    disposableGeoms.forEach((g) => g.dispose());
    disposableMats.forEach((m) => m.dispose());
    disposableTex.forEach((t) => t.dispose());
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
        obj.geometry?.dispose();
      }
    });
  };

  return {
    root,
    interactables,
    reliefMeshes,
    vehicles,
    pedestrians,
    floodMesh,
    floodUniforms,
    blockageGroup,
    routeGroup,
    rainLines,
    rainPositions,
    dispose,
  };
}

/**
 * Updates blockage meshes, shelter highlight rings, and evacuation route corridor
 * whenever DisasterState or active route changes.
 */
export function syncDisasterVisuals(
  handles: BuiltEnvironmentHandles,
  disaster: DisasterState,
  activeRoute: RouteEvaluation | null
) {
  // 1. Rebuild road blockage barricades cleanly
  while (handles.blockageGroup.children.length > 0) {
    const child = handles.blockageGroup.children[0];
    handles.blockageGroup.remove(child);
  }
  for (const blk of disaster.blockages) {
    const barricade = createRoadBlockageMesh();
    barricade.position.set(blk.position.x, 0.14, blk.position.z);
    handles.blockageGroup.add(barricade);
  }

  // 2. Highlight active relief centre mesh & sign
  for (const [shelterId, mesh] of handles.reliefMeshes.entries()) {
    const isHighlighted = shelterId === disaster.highlightedShelterId;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.color.setHex(isHighlighted ? 0x10b981 : 0x059669);
    mat.emissiveIntensity = isHighlighted ? 0.34 : 0.1;

    const sprite = mesh.userData.signSprite as THREE.Sprite | undefined;
    if (sprite) {
      const smat = sprite.material as THREE.SpriteMaterial;
      smat.map = isHighlighted ? sprite.userData.signHighlightTex : sprite.userData.signDefaultTex;
      smat.needsUpdate = true;
      const scale = isHighlighted ? 26 : 21;
      sprite.scale.set(scale, scale, 1);
    }
  }

  // 3. Rebuild evacuation route corridor ribbon
  while (handles.routeGroup.children.length > 0) {
    const child = handles.routeGroup.children[0];
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    }
    handles.routeGroup.remove(child);
  }

  if (activeRoute && activeRoute.path.length >= 2) {
    const routeY = Math.max(0.45, disaster.floodDepth + 0.32);
    const routeGeom = createPolylineRibbon(activeRoute.path, 4.4, routeY);
    if (routeGeom) {
      const routeMat = new THREE.MeshBasicMaterial({
        color: activeRoute.compromised ? 0xd97706 : 0x059669,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      const routeMesh = new THREE.Mesh(routeGeom, routeMat);
      routeMesh.renderOrder = 14;
      handles.routeGroup.add(routeMesh);
    }
  }
}

/**
 * Advances animated magenta vehicles (with congestion queueing behind blockages/flooded roads),
 * green pedestrians, rising floodwater height, and rainfall.
 * Uses zero heap allocations in the hot loop.
 */
export function stepEnvironmentAnimation(
  handles: BuiltEnvironmentHandles,
  disaster: DisasterState,
  delta: number,
  elapsed: number
) {
  const dt = Math.min(delta, 0.08);
  handles.floodUniforms.uTime.value = elapsed;

  // Smoothly interpolate floodwater plane elevation
  const targetWaterY = disaster.floodDepth > 0.04 ? disaster.floodDepth * 1.15 : -0.45;
  const currentY = handles.floodMesh.position.y;
  const nextY = THREE.MathUtils.damp(currentY, targetWaterY, 4.2, dt);
  handles.floodMesh.position.y = nextY;
  handles.floodMesh.visible = nextY > 0.02;

  // Rain visibility & movement
  const showRain = disaster.rainIntensity > 0.1;
  handles.rainLines.visible = showRain;
  if (showRain) {
    const mat = handles.rainLines.material as THREE.LineBasicMaterial;
    mat.opacity = 0.12 + disaster.rainIntensity * 0.28;
    const arr = handles.rainPositions;
    const dropSpeed = 95 * dt * (0.6 + disaster.rainIntensity * 0.7);
    for (let i = 0; i < arr.length; i += 6) {
      arr[i + 1] -= dropSpeed;
      arr[i + 4] -= dropSpeed;
      if (arr[i + 4] < 0) {
        const ny = 120 + (i % 45);
        arr[i + 1] = ny;
        arr[i + 4] = ny - 8.5;
      }
    }
    handles.rainLines.geometry.attributes.position.needsUpdate = true;
  }

  // Update composite vehicles with realistic congestion slowdowns near blockages & flooded streets
  const blockedSet = new Set(disaster.blockedRoadIds);
  for (let i = 0; i < handles.vehicles.length; i++) {
    const v = handles.vehicles[i];
    const pts = v.road.points;
    if (pts.length < 2) continue;

    const a = pts[v.segmentIndex];
    const b = pts[v.segmentIndex + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segLen = Math.hypot(dx, dz) || 1;

    const roadBlocked = blockedSet.has(v.road.id);
    const roadFlooded = isRoadFlooded(v.road, disaster.floodDepth);

    // Compute desired speed (crawl/queue in congestion when blocked or flooded)
    let desiredSpeed = v.baseSpeed / Math.max(0.7, disaster.trafficDensity);
    if (roadBlocked) {
      desiredSpeed = 1.4;
    } else if (roadFlooded) {
      desiredSpeed = 2.6;
    }

    // Check spacing against vehicle ahead on same road to form realistic traffic queues
    for (let j = 0; j < handles.vehicles.length; j++) {
      if (i === j) continue;
      const other = handles.vehicles[j];
      if (other.road.id !== v.road.id || other.direction !== v.direction) continue;
      const distSq = v.position.distanceToSquared(other.position);
      if (distSq < 88) {
        desiredSpeed = Math.min(desiredSpeed, 1.1);
      }
    }

    v.currentSpeed = THREE.MathUtils.damp(v.currentSpeed, desiredSpeed, 4.5, dt);
    const stepT = (v.currentSpeed * dt) / segLen;
    v.t += stepT * v.direction;

    if (v.t > 1) {
      if (v.segmentIndex < pts.length - 2) {
        v.segmentIndex++;
        v.t -= 1;
      } else {
        v.direction = -1;
        v.t = 1;
        v.laneOffset = -1.85;
      }
    } else if (v.t < 0) {
      if (v.segmentIndex > 0) {
        v.segmentIndex--;
        v.t += 1;
      } else {
        v.direction = 1;
        v.t = 0;
        v.laneOffset = 1.85;
      }
    }

    const p0 = pts[v.segmentIndex];
    const p1 = pts[v.segmentIndex + 1];
    const dirX = (p1.x - p0.x) * v.direction;
    const dirZ = (p1.z - p0.z) * v.direction;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = -dirZ / len;
    const nz = dirX / len;

    const px = p0.x + (p1.x - p0.x) * v.t + nx * v.laneOffset;
    const pz = p0.z + (p1.z - p0.z) * v.t + nz * v.laneOffset;

    v.position.set(px, 0.14, pz);
    v.heading = Math.atan2(dirX, dirZ);

    v.group.position.copy(v.position);
    v.group.rotation.y = v.heading;
  }

  // Update pedestrian evacuees with subtle walking bob
  for (let i = 0; i < handles.pedestrians.length; i++) {
    const p = handles.pedestrians[i];
    const pts = p.road.points;
    if (pts.length < 2) continue;

    const a = pts[p.segmentIndex];
    const b = pts[p.segmentIndex + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z) || 1;

    p.t += ((p.speed * dt) / segLen) * p.direction;
    if (p.t > 1) {
      if (p.segmentIndex < pts.length - 2) {
        p.segmentIndex++;
        p.t -= 1;
      } else {
        p.direction = -1;
        p.t = 1;
      }
    } else if (p.t < 0) {
      if (p.segmentIndex > 0) {
        p.segmentIndex--;
        p.t += 1;
      } else {
        p.direction = 1;
        p.t = 0;
      }
    }

    const p0 = pts[p.segmentIndex];
    const p1 = pts[p.segmentIndex + 1];
    const dirX = p1.x - p0.x;
    const dirZ = p1.z - p0.z;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = -dirZ / len;
    const nz = dirX / len;

    const bob = Math.abs(Math.sin(elapsed * 7 + p.phase)) * 0.22;
    p.group.position.set(
      p0.x + dirX * p.t + nx * p.sideOffset,
      0.12 + bob,
      p0.z + dirZ * p.t + nz * p.sideOffset
    );
  }
}
