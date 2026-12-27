import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, RefreshCw, RotateCcw, RotateCw, X } from "lucide-react";
import { brand } from "../config";
import {
  downloadCardPng,
  renderCardBackCanvas,
  renderCardFrontCanvas,
  renderLanyardStrapCanvas,
  type CardData,
} from "../lib/cardRenderer";

export interface LanyardModalProps {
  open: boolean;
  onClose: () => void;
  data: CardData;
}

interface VerletNode {
  x: number;
  y: number;
  z: number;
  ox: number;
  oy: number;
  oz: number;
  pinned?: boolean;
}

const AIR_DAMPING = 0.985;
const TORSION_STIFFNESS = 0.05;

export function LanyardModal({ open, onClose, data }: LanyardModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<{
    impulse: () => void;
    flip: () => void;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [webglError, setWebglError] = useState(false);
  const [isFlipped, setIsFlipped] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const mount = containerRef.current;
    if (!mount) return;

    let cancelled = false;
    let rafId = 0;
    let cleanupFns: Array<() => void> = [];

    const start = async () => {
      setLoading(true);
      setWebglError(false);

      try {
        const THREE = await import("three");
        if (cancelled) return;

        const [frontCanvas, backCanvas, strapCanvas] = await Promise.all([
          renderCardFrontCanvas(data),
          renderCardBackCanvas({
            theme: data.theme,
            passId: data.passId,
            orientation: data.orientation,
          }),
          renderLanyardStrapCanvas(),
        ]);

        if (cancelled || !mount) return;

        const width = Math.max(320, mount.clientWidth);
        const height = Math.max(380, mount.clientHeight);

        const renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: "high-performance",
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;

        mount.innerHTML = "";
        mount.appendChild(renderer.domElement);

        const scene = new THREE.Scene();

        const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 50);
        camera.position.set(0, -0.35, 9.6);

        scene.add(new THREE.AmbientLight(0xffffff, 0.78));

        const keyLight = new THREE.DirectionalLight(0xffffff, 1.65);
        keyLight.position.set(3.8, 5.5, 6.2);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0x8ec5ff, 0.85);
        rimLight.position.set(-4.5, 2.2, -3.6);
        scene.add(rimLight);

        const fillLight = new THREE.DirectionalLight(0xe4e4e7, 0.5);
        fillLight.position.set(-2.5, -3.0, 4.0);
        scene.add(fillLight);

        const underLight = new THREE.DirectionalLight(0xa5f3fc, 0.35);
        underLight.position.set(0, -6.0, 3.0);
        scene.add(underLight);

        const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

        const frontTex = new THREE.CanvasTexture(frontCanvas);
        frontTex.colorSpace = THREE.SRGBColorSpace;
        frontTex.anisotropy = maxAniso;

        const backTex = new THREE.CanvasTexture(backCanvas);
        backTex.colorSpace = THREE.SRGBColorSpace;
        backTex.anisotropy = maxAniso;

        const strapTexL = new THREE.CanvasTexture(strapCanvas);
        strapTexL.colorSpace = THREE.SRGBColorSpace;
        strapTexL.wrapS = THREE.ClampToEdgeWrapping;
        strapTexL.wrapT = THREE.RepeatWrapping;
        strapTexL.repeat.set(1, 1.45);
        strapTexL.anisotropy = maxAniso;

        const strapTexR = strapTexL.clone();
        strapTexR.needsUpdate = true;

        const isHorizontal = data.orientation === "horizontal";
        const cardW = isHorizontal ? 3.15 : 2.05;
        const cardH = isHorizontal ? (cardW * 840) / 1320 : (cardW * 1320) / 840;
        const cardD = 0.026;

        const edgeMat = new THREE.MeshStandardMaterial({
          color: data.theme === "dark" ? 0x1c1e24 : 0xd4d4d8,
          roughness: 0.45,
          metalness: 0.08,
        });
        const frontMat = new THREE.MeshStandardMaterial({
          map: frontTex,
          roughness: 0.48,
          metalness: 0.04,
        });
        const backMat = new THREE.MeshStandardMaterial({
          map: backTex,
          roughness: 0.5,
          metalness: 0.04,
        });

        const cardGeo = new THREE.BoxGeometry(cardW, cardH, cardD);
        const cardMesh = new THREE.Mesh(cardGeo, [
          edgeMat,
          edgeMat,
          edgeMat,
          edgeMat,
          frontMat,
          backMat,
        ]);
        cardMesh.position.y = -(cardH / 2 + 0.14);

        const metalMat = new THREE.MeshStandardMaterial({
          color: 0xb8bec8,
          metalness: 0.9,
          roughness: 0.22,
        });

        const collarGeo = new THREE.BoxGeometry(0.32, 0.16, 0.09);
        const collar = new THREE.Mesh(collarGeo, metalMat);
        collar.position.set(0, 0.08, 0);

        const ringGeo = new THREE.TorusGeometry(0.085, 0.018, 12, 24);
        const ring = new THREE.Mesh(ringGeo, metalMat);
        ring.position.set(0, -0.04, 0);

        const hookGeo = new THREE.BoxGeometry(0.06, 0.2, 0.045);
        const hook = new THREE.Mesh(hookGeo, metalMat);
        hook.position.set(0, -0.14, 0);

        const cardPivot = new THREE.Group();
        cardPivot.add(cardMesh, collar, ring, hook);
        scene.add(cardPivot);

        const SEGMENT_COUNT = 10;
        const STRAP_W = 0.27;

        const buildRibbonGeo = () => {
          const positions = new Float32Array((SEGMENT_COUNT + 1) * 2 * 3);
          const uvs = new Float32Array((SEGMENT_COUNT + 1) * 2 * 2);
          const indices: number[] = [];

          for (let i = 0; i <= SEGMENT_COUNT; i++) {
            const v = i / SEGMENT_COUNT;
            uvs[i * 4] = 0;
            uvs[i * 4 + 1] = v;
            uvs[i * 4 + 2] = 1;
            uvs[i * 4 + 3] = v;

            if (i < SEGMENT_COUNT) {
              const a = i * 2;
              const b = a + 1;
              const c = a + 2;
              const d = a + 3;
              indices.push(a, c, b, b, c, d);
            }
          }

          const geo = new THREE.BufferGeometry();
          geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
          geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
          geo.setIndex(indices);
          return geo;
        };

        const strapMatL = new THREE.MeshStandardMaterial({
          map: strapTexL,
          roughness: 0.82,
          metalness: 0.05,
          side: THREE.DoubleSide,
        });
        const strapMatR = new THREE.MeshStandardMaterial({
          map: strapTexR,
          roughness: 0.82,
          metalness: 0.05,
          side: THREE.DoubleSide,
        });

        const leftRibbonGeo = buildRibbonGeo();
        const rightRibbonGeo = buildRibbonGeo();
        scene.add(
          new THREE.Mesh(leftRibbonGeo, strapMatL),
          new THREE.Mesh(rightRibbonGeo, strapMatR)
        );

        const createChain = (
          startX: number,
          startY: number,
          startZ: number,
          endX: number,
          endY: number,
          endZ: number
        ): VerletNode[] => {
          const arr: VerletNode[] = [];
          for (let i = 0; i <= SEGMENT_COUNT; i++) {
            const t = i / SEGMENT_COUNT;
            const x = startX + (endX - startX) * t;
            const y = startY + (endY - startY) * t;
            const z = startZ + (endZ - startZ) * t;
            arr.push({ x, y, z, ox: x, oy: y, oz: z, pinned: i === 0 });
          }
          return arr;
        };

        const topY = 3.05;
        const claspRestY = 0.88;
        const leftChain = createChain(-0.82, topY, -0.04, 0, claspRestY, 0);
        const rightChain = createChain(0.82, topY, 0.04, 0, claspRestY, 0);
        const segLen = Math.hypot(0.82, claspRestY - topY, 0.04) / SEGMENT_COUNT;

        let cardYaw = 0.14;
        let cardYawVel = 0;
        let flipTarget = 0;
        let cardRoll = 0;
        let cardPitch = 0;

        const raycaster = new THREE.Raycaster();
        const pointerNdc = new THREE.Vector2();
        const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
        const intersectPoint = new THREE.Vector3();
        let dragging = false;
        let lastDragX = 0;
        const dragTarget = new THREE.Vector3(0, claspRestY, 0);

        const triggerImpulse = () => {
          const endL = leftChain[SEGMENT_COUNT];
          const endR = rightChain[SEGMENT_COUNT];
          endL.ox -= 0.14;
          endR.ox -= 0.14;
          endL.oz -= 0.05;
          endR.oz -= 0.05;
          cardYawVel += 6.2;
        };

        const triggerFlip = () => {
          flipTarget = flipTarget === 0 ? Math.PI : 0;
          setIsFlipped(flipTarget !== 0);
        };

        actionsRef.current = { impulse: triggerImpulse, flip: triggerFlip };

        const updateRibbon = (
          geo: import("three").BufferGeometry,
          chain: VerletNode[],
          sideSign: number
        ) => {
          const posAttr = geo.getAttribute(
            "position"
          ) as import("three").BufferAttribute;
          const arr = posAttr.array as Float32Array;
          const dir = new THREE.Vector3();
          const view = new THREE.Vector3(0, 0, 1);
          const side = new THREE.Vector3();

          for (let i = 0; i <= SEGMENT_COUNT; i++) {
            const p = chain[i];
            const prev = chain[Math.max(0, i - 1)];
            const next = chain[Math.min(SEGMENT_COUNT, i + 1)];
            dir
              .set(next.x - prev.x, next.y - prev.y, next.z - prev.z)
              .normalize();
            side.crossVectors(dir, view).normalize();

            const twist = (i / SEGMENT_COUNT) * 0.25 * sideSign;
            const halfW = STRAP_W * 0.5 * (1 - (i / SEGMENT_COUNT) * 0.2);
            const sx = side.x * Math.cos(twist) * halfW;
            const sy = side.y * Math.cos(twist) * halfW;
            const sz = (side.z + Math.sin(twist) * 0.65) * halfW;

            const idx = i * 6;
            arr[idx] = p.x - sx;
            arr[idx + 1] = p.y - sy;
            arr[idx + 2] = p.z - sz;
            arr[idx + 3] = p.x + sx;
            arr[idx + 4] = p.y + sy;
            arr[idx + 5] = p.z + sz;
          }

          posAttr.needsUpdate = true;
          geo.computeVertexNormals();
        };

        const constrainSegment = (a: VerletNode, b: VerletNode, target: number) => {
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dy, dz) || 0.0001;
          const diff = (target - dist) / dist;

          if (a.pinned && !b.pinned) {
            b.x += dx * diff;
            b.y += dy * diff;
            b.z += dz * diff;
          } else if (!a.pinned && b.pinned) {
            a.x -= dx * diff;
            a.y -= dy * diff;
            a.z -= dz * diff;
          } else if (!a.pinned && !b.pinned) {
            a.x -= dx * diff * 0.5;
            a.y -= dy * diff * 0.5;
            a.z -= dz * diff * 0.5;
            b.x += dx * diff * 0.5;
            b.y += dy * diff * 0.5;
            b.z += dz * diff * 0.5;
          }
        };

        const stepPhysics = (time: number) => {
          const wind = Math.sin(time * 0.0015) * 0.00045;

          const updateChainNodes = (chain: VerletNode[]) => {
            for (let i = 0; i < chain.length; i++) {
              const p = chain[i];
              if (p.pinned) continue;
              const vx = (p.x - p.ox) * AIR_DAMPING;
              const vy = (p.y - p.oy) * AIR_DAMPING;
              const vz = (p.z - p.oz) * AIR_DAMPING;
              p.ox = p.x;
              p.oy = p.y;
              p.oz = p.z;
              p.x += vx + wind;
              p.y += -0.0038;
              p.z += vz;
            }
          };

          updateChainNodes(leftChain);
          updateChainNodes(rightChain);

          const endL = leftChain[SEGMENT_COUNT];
          const endR = rightChain[SEGMENT_COUNT];

          if (dragging) {
            endL.x = dragTarget.x - 0.42;
            endL.y = dragTarget.y;
            endL.z = dragTarget.z;
            endR.x = dragTarget.x + 0.42;
            endR.y = dragTarget.y;
            endR.z = dragTarget.z;
          } else {
            endL.x += (0 - 0.42 - endL.x) * 0.08;
            endL.y += (claspRestY - endL.y) * 0.08;
            endL.z += (0 - endL.z) * 0.08;

            endR.x += (0 + 0.42 - endR.x) * 0.08;
            endR.y += (claspRestY - endR.y) * 0.08;
            endR.z += (0 - endR.z) * 0.08;
          }

          for (let iter = 0; iter < 4; iter++) {
            for (let i = 0; i < SEGMENT_COUNT; i++) {
              constraignSegment(leftChain[i], leftChain[i + 1], segLen);
              constraignSegment(rightChain[i], rightChain[i + 1], segLen);
            }

            for (let i = 1; i <= SEGMENT_COUNT; i++) {
              const pL = leftChain[i];
              const pR = rightChain[i];
              const dx = pR.x - pL.x;
              const dy = pR.y - pL.y;
              const dz = pR.z - pL.z;
              const d = Math.hypot(dx, dy, dz);
              const minDist = 0.55 * (1 - (i / SEGMENT_COUNT) * 0.4);
              if (d < minDist && d > 0.0001) {
                const overlap = (minDist - d) / d * 0.5;
                pL.x -= dx * overlap;
                pL.y -= dy * overlap;
                pL.z -= dz * overlap;
                pR.x += dx * overlap;
                pR.y += dy * overlap;
                pR.z += dz * overlap;
              }
            }
          }

          leftChain[0].x = -0.82;
          leftChain[0].y = topY;
          leftChain[0].z = -0.04;
          rightChain[0].x = 0.82;
          rightChain[0].y = topY;
          rightChain[0].z = 0.04;
        };

        const onPointerDown = (e: PointerEvent) => {
          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, camera);

          const hits = raycaster.intersectObject(cardMesh);
          if (hits.length > 0) {
            dragging = true;
            lastDragX = e.clientX;
            renderer.domElement.setPointerCapture(e.pointerId);
            dragPlane.setFromNormalAndCoplanarPoint(
              camera.getWorldDirection(new THREE.Vector3()).negate(),
              cardPivot.position
            );
            if (raycaster.ray.intersectPlane(dragPlane, intersectPoint)) {
              dragTarget.copy(intersectPoint);
            }
          }
        };

        const onPointerMove = (e: PointerEvent) => {
          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, camera);

          if (dragging) {
            if (raycaster.ray.intersectPlane(dragPlane, intersectPoint)) {
              dragTarget.copy(intersectPoint);
            }
            const dx = e.clientX - lastDragX;
            cardYawVel += dx * 0.0035;
            lastDragX = e.clientX;
          }
        };

        const onPointerUp = (e: PointerEvent) => {
          if (dragging) {
            dragging = false;
            try {
              renderer.domElement.releasePointerCapture(e.pointerId);
            } catch {}
          }
        };

        const domElem = renderer.domElement;
        domElem.addEventListener("pointerdown", onPointerDown);
        domElem.addEventListener("pointermove", onPointerMove);
        domElem.addEventListener("pointerup", onPointerUp);
        domElem.addEventListener("pointercancel", onPointerUp);

        cleanupFns.push(() => {
          domElem.removeEventListener("pointerdown", onPointerDown);
          domElem.removeEventListener("pointermove", onPointerMove);
          domElem.removeEventListener("pointerup", onPointerUp);
          domElem.removeEventListener("pointercancel", onPointerUp);
        });

        let lastTime = performance.now();
        const animate = (time: number) => {
          rafId = requestAnimationFrame(animate);
          const dt = Math.min((time - lastTime) * 0.001, 0.05);
          lastTime = time;

          stepPhysics(time);
          updateRibbon(leftRibbonGeo, leftChain, 1);
          updateRibbon(rightRibbonGeo, rightChain, -1);

          const endL = leftChain[SEGMENT_COUNT];
          const endR = rightChain[SEGMENT_COUNT];
          const claspX = (endL.x + endR.x) * 0.5;
          const claspY = (endL.y + endR.y) * 0.5;
          const claspZ = (endL.z + endR.z) * 0.5;

          cardPivot.position.set(claspX, claspY - 0.14, claspZ);

          if (!dragging) {
            cardYawVel *= Math.pow(0.88, dt * 60);
            cardYaw += cardYawVel * dt;
            const restPull = -cardYaw * 3.5 * dt;
            cardYawVel += restPull;
          }

          const currentFlip = cardPivot.rotation.y;
          let diff = flipTarget - currentFlip;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          cardPivot.rotation.y += diff * Math.min(1, dt * 10);
          cardPivot.rotation.y += cardYaw * 0.25;

          const tiltX = (endR.y - endL.y) * 0.6;
          cardRoll += (tiltX - cardRoll) * Math.min(1, dt * 12);
          cardPivot.rotation.z = -cardRoll;

          const tiltZ = (endR.z - endL.z) * 0.4;
          cardPitch += (tiltZ - cardPitch) * Math.min(1, dt * 12);
          cardPivot.rotation.x = cardPitch;

          renderer.render(scene, camera);
        };

        rafId = requestAnimationFrame(animate);
        setLoading(false);

        cleanupFns.push(() => {
          cancelAnimationFrame(rafId);
          renderer.dispose();
          scene.clear();
        });
      } catch (err) {
        console.error("3D preview failed to load:", err);
        if (!cancelled) {
          setLoading(false);
          setWebglError(true);
        }
      }
    };

    start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      cleanupFns.forEach((fn) => fn());
    };
  }, [open, data]);

  const handleDownloadPng = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadCardPng(data);
    } finally {
      setDownloading(false);
    }
  };

  if (!open) return null;

  const modalRoot = document.getElementById("modal-root") || document.body;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="3D Lanyard Preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md sm:p-6"
      onClick={onClose}
    >
      <div
        className="relative flex h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              3D Lanyard Preview
            </h2>
            <p className="text-xs text-zinc-400">
              Interactive physics simulation with real-time card rotation
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 transition-colors hover:border-zinc-700 hover:bg-zinc-900 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative flex-1 bg-gradient-to-b from-zinc-900/60 to-zinc-950">
          <div ref={containerRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />

          {loading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950/85 backdrop-blur-sm">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-100" />
              <p className="text-xs font-medium text-zinc-400">
                Initializing WebGL physics...
              </p>
            </div>
          )}

          {webglError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950 p-6 text-center">
              <p className="text-sm font-medium text-rose-400">
                Unable to initialize WebGL 3D preview.
              </p>
              <p className="max-w-xs text-xs text-zinc-500">
                Please check your browser hardware acceleration settings or try again.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 bg-zinc-900/40 px-6 py-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => actionsRef.current?.impulse()}
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-800 px-3.5 text-xs font-medium text-zinc-100 transition-colors hover:border-zinc-500 hover:bg-zinc-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Sway</span>
            </button>
            <button
              type="button"
              onClick={() => actionsRef.current?.flip()}
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{isFlipped ? "Show Front" : "Show Back"}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleDownloadPng}
            disabled={downloading}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-zinc-50 bg-zinc-50 px-4 text-xs font-medium text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{downloading ? "Exporting..." : "Download 2x PNG"}</span>
          </button>
        </div>
      </div>
    </div>,
    modalRoot
  );
}
