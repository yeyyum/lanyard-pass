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
        const [THREE, frontCanvas, backCanvas, strapCanvas] = await Promise.all(
          [
            import("three"),
            renderCardFrontCanvas(data),
            renderCardBackCanvas({
              theme: data.theme,
              passId: data.passId,
              orientation: data.orientation,
            }),
            renderLanyardStrapCanvas(),
          ]
        );

        if (cancelled) return;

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
        renderer.toneMappingExposure = 1.1;

        mount.innerHTML = "";
        mount.appendChild(renderer.domElement);

        const scene = new THREE.Scene();

        const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 50);
        camera.position.set(0, -0.35, 9.6);

        scene.add(new THREE.AmbientLight(0xffffff, 0.72));

        const keyLight = new THREE.DirectionalLight(0xffffff, 1.55);
        keyLight.position.set(3.8, 5.5, 6.2);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0x8ec5ff, 0.75);
        rimLight.position.set(-4.5, 2.2, -3.6);
        scene.add(rimLight);

        const fillLight = new THREE.DirectionalLight(0xe4e4e7, 0.45);
        fillLight.position.set(-2.5, -3.0, 4.0);
        scene.add(fillLight);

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
          const wind = Math.sin(time * 0.0015) * 0.0012;

          for (const chain of [leftChain, rightChain]) {
            for (let i = 1; i <= SEGMENT_COUNT; i++) {
              const node = chain[i];
              if (node.pinned) continue;
              const vx = (node.x - node.ox) * AIR_DAMPING;
              const vy = (node.y - node.oy) * AIR_DAMPING;
              const vz = (node.z - node.oz) * AIR_DAMPING;
              node.ox = node.x;
              node.oy = node.y;
              node.oz = node.z;
              node.x += vx + wind;
              node.y += vy - 0.0032;
              node.z += vz;
            }
          }

          if (dragging) {
            const endL = leftChain[SEGMENT_COUNT];
            const endR = rightChain[SEGMENT_COUNT];
            endL.x = dragTarget.x - 0.12;
            endL.y = dragTarget.y;
            endL.z = dragTarget.z;
            endR.x = dragTarget.x + 0.12;
            endR.y = dragTarget.y;
            endR.z = dragTarget.z;
          }

          for (let iter = 0; iter < 4; iter++) {
            for (let i = 0; i < SEGMENT_COUNT; i++) {
              const nextIdx = Math.min(SEGMENT_COUNT, i + 1);
              const lA = leftChain[i];
              const lB = leftChain[nextIdx];
              const rA = rightChain[i];
              const rB = rightChain[nextIdx];
              const lDist = Math.hypot(lB.x - lA.x, lB.y - lA.y, lB.z - lA.z) || 0.0001;
              const rDist = Math.hypot(rB.x - rA.x, rB.y - rA.y, rB.z - rA.z) || 0.0001;
              const lDiff = (segLen - lDist) / lDist;
              const rDiff = (segLen - rDist) / rDist;

              if (!lA.pinned && !lB.pinned) {
                lA.x -= (lB.x - lA.x) * lDiff * 0.5;
                lA.y -= (lB.y - lA.y) * lDiff * 0.5;
                lA.z -= (lB.z - lA.z) * lDiff * 0.5;
                lB.x += (lB.x - lA.x) * lDiff * 0.5;
                lB.y += (lB.y - lA.y) * lDiff * 0.5;
                lB.z += (lB.z - lA.z) * lDiff * 0.5;
              } else if (lA.pinned && !lB.pinned) {
                lB.x += (lB.x - lA.x) * lDiff;
                lB.y += (lB.y - lA.y) * lDiff;
                lB.z += (lB.z - lA.z) * lDiff;
              }

              if (!rA.pinned && !rB.pinned) {
                rA.x -= (rB.x - rA.x) * rDiff * 0.5;
                rA.y -= (rB.y - rA.y) * rDiff * 0.5;
                rA.z -= (rB.z - rA.z) * rDiff * 0.5;
                rB.x += (rB.x - rA.x) * rDiff * 0.5;
                rB.y += (rB.y - rA.y) * rDiff * 0.5;
                rB.z += (rB.z - rA.x) * rDiff * 0.5;
              } else if (rA.pinned && !rB.pinned) {
                rB.x += (rB.x - rA.x) * rDiff;
                rB.y += (rB.y - rA.y) * rDiff;
                rB.z += (rB.z - rA.z) * rDiff;
              }

              const crossDx = rightChain[i].x - leftChain[i].x;
              const crossDz = rightChain[i].z - leftChain[i].z;
              const crossDist = Math.hypot(crossDx, crossDz) || 0.0001;
              const targetCrossW = 0.24;
              const crossDiff = (targetCrossW - crossDist) / crossDist * 0.35;
              if (!leftChain[i].pinned && !rightChain[i].pinned) {
                leftChain[i].x -= crossDx * crossDiff * 0.5;
                leftChain[i].z -= crossDz * crossDiff * 0.5;
                rightChain[i].x += crossDx * crossDiff * 0.5;
                rightChain[i].z += crossDz * crossDiff * 0.5;
              }
            }

            for (let i = 0; i < SEGMENT_COUNT; i++) {
              const nextIdx = Math.min(SEGMENT_COUNT, i + 1);
              constrainSegment(leftChain[i], leftChain[nextIdx], segLen);
              constrainSegment(rightChain[i], rightChain[nextIdx], segLen);
            }
          }
        };

        const onPointerDown = (e: PointerEvent) => {
          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, camera);
          const intersects = raycaster.intersectObject(cardMesh);
          if (intersects.length > 0) {
            dragging = true;
            lastDragX = e.clientX;
            renderer.domElement.setPointerCapture(e.pointerId);
          }
        };

        const onPointerMove = (e: PointerEvent) => {
          if (!dragging) return;
          const dx = e.clientX - lastDragX;
          lastDragX = e.clientX;
          cardYawVel += dx * 0.008;

          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, camera);
          if (raycaster.ray.intersectPlane(dragPlane, intersectPoint)) {
            dragTarget.copy(intersectPoint);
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

        renderer.domElement.addEventListener("pointerdown", onPointerDown);
        renderer.domElement.addEventListener("pointermove", onPointerMove);
        renderer.domElement.addEventListener("pointerup", onPointerUp);
        renderer.domElement.addEventListener("pointercancel", onPointerUp);

        cleanupFns.push(() => {
          renderer.domElement.removeEventListener("pointerdown", onPointerDown);
          renderer.domElement.removeEventListener("pointermove", onPointerMove);
          renderer.domElement.removeEventListener("pointerup", onPointerUp);
          renderer.domElement.removeEventListener("pointercancel", onPointerUp);
        });

        let lastTime = performance.now();
        const animate = (now: number) => {
          if (cancelled) return;
          const dt = Math.min((now - lastTime) / 1000, 0.1);
          lastTime = now;

          stepPhysics(now);
          updateRibbon(leftRibbonGeo, leftChain, -1);
          updateRibbon(rightRibbonGeo, rightChain, 1);

          const claspL = leftChain[SEGMENT_COUNT];
          const claspR = rightChain[SEGMENT_COUNT];
          const claspMidX = (claspL.x + claspR.x) * 0.5;
          const claspMidY = (claspL.y + claspR.y) * 0.5;
          const claspMidZ = (claspL.z + claspR.z) * 0.5;

          cardPivot.position.set(claspMidX, claspMidY - 0.14, claspMidZ);

          cardYawVel *= Math.pow(0.9, dt * 60);
          cardYaw += cardYawVel * dt;
          cardYaw *= 0.985;

          const currentFlip = cardPivot.rotation.y;
          const flipDiff = flipTarget - currentFlip;
          cardPivot.rotation.y += flipDiff * Math.min(1, dt * 10);
          cardPivot.rotation.y += cardYaw;

          const targetRoll = (claspR.x - claspL.x) * 0.15;
          cardRoll += (targetRoll - cardRoll) * Math.min(1, dt * 15);
          cardPivot.rotation.z = cardRoll;

          const targetPitch = (claspMidY - claspRestY) * 0.2;
          cardPitch += (targetPitch - cardPitch) * Math.min(1, dt * 15);
          cardPivot.rotation.x = cardPitch;

          renderer.render(scene, camera);
          rafId = requestAnimationFrame(animate);
        };

        rafId = requestAnimationFrame(animate);
        setLoading(false);
      } catch (err) {
        console.error(err);
        if (!cancelled) {
          setWebglError(true);
          setLoading(false);
        }
      }
    };

    start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      cleanupFns.forEach((fn) => fn());
    };
  }, [data]);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadCardPng(data);
    } finally {
      setDownloading(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-lg bg-[#12141a] border border-[#262a35] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#262a35]">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono uppercase tracking-wider text-zinc-400">
              {brand.name} Pass
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => actionsRef.current?.impulse()}
              title="Shake"
              className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-[#1c2029] rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => actionsRef.current?.flip()}
              title="Flip Card"
              className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-[#1c2029] rounded-lg transition-colors cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              onClick={handleDownload}
              disabled={downloading}
              title="Download PNG"
              className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-[#1c2029] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              title="Close"
              className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-[#1c2029] rounded-lg transition-colors cursor-pointer ml-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative w-full h-[460px] bg-[#0a0c10] flex items-center justify-center">
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#0a0c10]/80 z-10">
              <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
            </div>
          )}

          {webglError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#0a0c10] z-10">
              <p className="text-sm text-zinc-400 mb-3">
                WebGL initialization failed or is disabled in your browser.
              </p>
              <button
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors"
              >
                Reload Page
              </button>
            </div>
          )}

          <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
        </div>

        <div className="px-5 py-3 bg-[#0e1017] border-t border-[#262a35] flex items-center justify-between text-xs text-zinc-500">
          <span>drag to spin / click buttons to interact</span>
          <span className="font-mono text-zinc-400">{data.passId}</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
