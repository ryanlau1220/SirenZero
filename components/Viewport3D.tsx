'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  CameraPreset,
  DisasterState,
  GeoEnvironment,
  RouteEvaluation,
} from '@/lib/geospatial/types';
import {
  buildGeospatialScene,
  stepEnvironmentAnimation,
  syncDisasterVisuals,
  type BuiltEnvironmentHandles,
} from '@/lib/three/sceneBuilder';

interface Viewport3DProps {
  environment: GeoEnvironment;
  disasterState: DisasterState;
  activeRoute: RouteEvaluation | null;
  cameraPreset: CameraPreset['id'];
  cameraTrigger: number;
  focusPoint: { x: number; z: number } | null;
  onSelectShelter: (shelterId: string) => void;
  onSelectHome: () => void;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export default function Viewport3D({
  environment,
  disasterState,
  activeRoute,
  cameraPreset,
  cameraTrigger,
  focusPoint,
  onSelectShelter,
  onSelectHome,
}: Viewport3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglLost, setWebglLost] = useState(false);

  // Stable refs so WebGLRenderer mounts ONCE and never resets on React HUD updates
  const envRef = useRef<GeoEnvironment>(environment);
  const disasterRef = useRef<DisasterState>(disasterState);
  const routeRef = useRef<RouteEvaluation | null>(activeRoute);
  const onSelectShelterRef = useRef(onSelectShelter);
  const onSelectHomeRef = useRef(onSelectHome);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const handlesRef = useRef<BuiltEnvironmentHandles | null>(null);
  const cameraGoalRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(-168, 114, 192),
    target: new THREE.Vector3(12, 0, -18),
  });

  useEffect(() => {
    disasterRef.current = disasterState;
    routeRef.current = activeRoute;
    if (handlesRef.current) {
      syncDisasterVisuals(handlesRef.current, disasterState, activeRoute);
    }
  }, [disasterState, activeRoute]);

  useEffect(() => {
    onSelectShelterRef.current = onSelectShelter;
    onSelectHomeRef.current = onSelectHome;
  }, [onSelectShelter, onSelectHome]);

  // Rebuild only the environment subtree when switching real-world locations
  useEffect(() => {
    envRef.current = environment;
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    if (!scene || !renderer) return;

    if (handlesRef.current) {
      scene.remove(handlesRef.current.root);
      handlesRef.current.dispose();
      handlesRef.current = null;
    }

    const built = buildGeospatialScene(
      environment,
      renderer.capabilities.getMaxAnisotropy()
    );
    syncDisasterVisuals(built, disasterRef.current, routeRef.current);
    scene.add(built.root);
    handlesRef.current = built;

    // Smoothly frame the newly reconstructed neighbourhood
    cameraGoalRef.current = {
      active: true,
      pos: new THREE.Vector3(-168, 114, 192),
      target: new THREE.Vector3(12, 0, -18),
    };
  }, [environment]);

  // Smooth camera preset choreography
  useEffect(() => {
    const env = envRef.current;
    if (cameraPreset === 'overview') {
      cameraGoalRef.current = {
        active: true,
        pos: new THREE.Vector3(-168, 114, 192),
        target: new THREE.Vector3(12, 0, -18),
      };
    } else if (cameraPreset === 'street') {
      cameraGoalRef.current = {
        active: true,
        pos: new THREE.Vector3(env.homePoint.x - 56, 38, env.homePoint.z + 78),
        target: new THREE.Vector3(env.homePoint.x + 12, 6, env.homePoint.z - 16),
      };
    } else if (cameraPreset === 'shelters') {
      const s =
        env.reliefCentres.find((r) => r.id === disasterRef.current.highlightedShelterId) ??
        env.reliefCentres[0];
      if (s) {
        cameraGoalRef.current = {
          active: true,
          pos: new THREE.Vector3(s.position.x - 105, 84, s.position.z + 115),
          target: new THREE.Vector3(s.position.x, 8, s.position.z),
        };
      }
    } else if (cameraPreset === 'floodzone') {
      const riverPt = env.waterways[0]?.points[2] ?? { x: 0, z: 120 };
      cameraGoalRef.current = {
        active: true,
        pos: new THREE.Vector3(riverPt.x - 95, 76, riverPt.z + 125),
        target: new THREE.Vector3(riverPt.x + 10, 2, riverPt.z - 25),
      };
    }
  }, [cameraPreset, cameraTrigger]);

  // Smoothly focus camera when user selects a specific shelter or coordinate
  useEffect(() => {
    if (!focusPoint) return;
    cameraGoalRef.current = {
      active: true,
      pos: new THREE.Vector3(focusPoint.x - 95, 78, focusPoint.z + 105),
      target: new THREE.Vector3(focusPoint.x, 6, focusPoint.z),
    };
  }, [focusPoint]);

  // Mount WebGLRenderer once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf6f9fc);
    scene.fog = new THREE.FogExp2(0xf6f9fc, 0.00145);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(40, width / height, 2, 1800);
    camera.position.set(-168, 114, 192);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: isSoftwareGl,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D neighbourhood geospatial viewport');

    // Mandatory Studio RoomEnvironment on every device
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.45;
    pmrem.dispose();

    // Balanced daylight warm/cool 3-point architectural lighting rig
    const hemiLight = new THREE.HemisphereLight(0xf0f7ff, 0xd8e0ea, 0.92);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff6e9, 1.45);
    keyLight.position.set(160, 240, 130);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 40;
    keyLight.shadow.camera.far = 700;
    const d = 290;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.04;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.45);
    rimLight.position.set(-180, 120, -160);
    scene.add(rimLight);

    // OrbitControls tuned for smooth architectural map inspection
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(12, 0, -18);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.14;
    controls.minPolarAngle = 0.2;
    controls.minDistance = 42;
    controls.maxDistance = 480;
    controls.panSpeed = 0.85;
    controls.update();

    const cancelScriptedCamera = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', cancelScriptedCamera);

    // Build initial neighbourhood environment
    const built = buildGeospatialScene(
      envRef.current,
      renderer.capabilities.getMaxAnisotropy()
    );
    syncDisasterVisuals(built, disasterRef.current, routeRef.current);
    scene.add(built.root);
    handlesRef.current = built;

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting for clicking green Relief Centres or Home Pin
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const handles = handlesRef.current;
      if (!handles) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(handles.interactables, false);
      if (hits.length > 0) {
        const data = hits[0].object.userData;
        if (data?.interactType === 'shelter' && data.shelterId) {
          onSelectShelterRef.current(String(data.shelterId));
        } else if (data?.interactType === 'home') {
          onSelectHomeRef.current();
        }
      }
    };

    let lastHoverCheck = 0;
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 90) return;
      lastHoverCheck = now;
      const handles = handlesRef.current;
      if (!handles) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(handles.interactables, false);
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    // Keyboard WASD / Arrow camera pan on window
    const keysPressed = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        keysPressed.add(e.code);
        cameraGoalRef.current.active = false;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.delete(e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // WebGL context safety
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // Responsive ResizeObserver (re-renders immediately so setSize never leaves a blank frame)
    const resizeObserver = new ResizeObserver(() => {
      if (disposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    });
    resizeObserver.observe(container);

    // Animation loop paced properly for both GPU and software WebGL (afterDraw)
    let disposed = false;
    let frameId = 0;
    let rafId = 0;
    let prevTime = performance.now();
    let elapsed = 0;
    const _forward = new THREE.Vector3();
    const _right = new THREE.Vector3();
    const _panDelta = new THREE.Vector3();

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const startedAt = performance.now();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED && performance.now() - startedAt < 250) {
          frameId = window.setTimeout(poll, 8);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(() => {
            if (!disposed) {
              rafId = requestAnimationFrame(cb);
            }
          }, 80);
        }
      };
      frameId = window.setTimeout(poll, 8);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const delta = Math.min(0.1, (now - prevTime) / 1000);
      prevTime = now;
      elapsed += delta;

      // Keyboard panning
      if (keysPressed.size > 0) {
        camera.getWorldDirection(_forward);
        _forward.y = 0;
        _forward.normalize();
        _right.crossVectors(_forward, camera.up).normalize();
        _panDelta.set(0, 0, 0);
        const panSpeed = 95 * delta;
        if (keysPressed.has('KeyW') || keysPressed.has('ArrowUp')) {
          _panDelta.addScaledVector(_forward, panSpeed);
        }
        if (keysPressed.has('KeyS') || keysPressed.has('ArrowDown')) {
          _panDelta.addScaledVector(_forward, -panSpeed);
        }
        if (keysPressed.has('KeyD') || keysPressed.has('ArrowRight')) {
          _panDelta.addScaledVector(_right, panSpeed);
        }
        if (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft')) {
          _panDelta.addScaledVector(_right, -panSpeed);
        }
        camera.position.add(_panDelta);
        controls.target.add(_panDelta);
      }

      // Smooth exponential camera preset glide
      const goal = cameraGoalRef.current;
      if (goal.active) {
        const alpha = 1 - Math.exp(-5.2 * delta);
        camera.position.lerp(goal.pos, alpha);
        controls.target.lerp(goal.target, alpha);
        if (
          camera.position.distanceTo(goal.pos) < 0.7 &&
          controls.target.distanceTo(goal.target) < 0.7
        ) {
          goal.active = false;
        }
      }

      controls.update();

      if (handlesRef.current) {
        stepEnvironmentAnimation(handlesRef.current, disasterRef.current, delta, elapsed);
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    }

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', cancelScriptedCamera);
      controls.dispose();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      if (handlesRef.current) {
        handlesRef.current.dispose();
        handlesRef.current = null;
      }
      envRT.dispose();
      renderer.dispose();
      sceneRef.current = null;
      rendererRef.current = null;
    };
  }, []);

  return (
    <div className="relative w-full h-full bg-[#F6F9FC]" data-testid="viewport-3d">
      <div ref={mountRef} className="w-full h-full" />
      {webglLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#F8FAFC] text-slate-800 p-6">
          <div className="max-w-md text-center space-y-2">
            <h2 className="text-lg font-semibold">3D Viewport Suspended</h2>
            <p className="text-sm text-slate-600">
              WebGL rendering context was interrupted. Reload the page to restore the interactive neighbourhood view.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
