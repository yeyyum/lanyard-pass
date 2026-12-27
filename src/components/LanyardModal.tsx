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
        renderer.toneMappingExposure = 1.25;

        mount.innerHTML = "";
        mount.appendChild(renderer.domElement);

        const scene = new THREE.Scene();

        const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 50);
        camera.position.set(0, -0.35, 9.6);

        scene.add(new THREE.AmbientLight(0xffffff, 0.85));

        const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
        keyLight.position.set(3.5, 6.0, 7.0);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0x90c2ff, 1.1);
        rimLight.position.set(-5.0, 3.5, -4.0);
        scene.add(rimLight);

        const fillLight = new THREE.DirectionalLight(0xf4f4f6, 0.65);
        fillLight.position.set(-3.0, -3.5, 4.5);
        scene.add(fillLight);

        const underLight = new THREE.DirectionalLight(0xffffff, 0.35);
        underLight.position.set(0, -6.0, 2.0);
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
          roughness: 0.35,
          metalness: 0.15,
        });
        const frontMat = new THREE.MeshStandardMaterial({
          map: frontTex,
          roughness: 0.38,
          metalness: 0.06,
        });
        const backMat = new THREE.MeshStandardMaterial({
          map: backTex,
          roughness: 0.4,
          metalness: 0.06,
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
          color: 0xc5ccd6,
          metalness: 0.95,
          roughness: 0.16,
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
          roughness: 0.75,
          metalness: 0.08,
          side: THREE.DoubleSide,
        });
        const strapMatR = new THREE.MeshStandardMaterial({
          map: strapTexR,
          roughness: 0.75,
          metalness: 0.08,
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
        const leftChain = createChain(-0.88, topY, -0.06, -0.12, claspRestY, 0);
        const rightChain = createChain(0.88, topY, 0.06, 0.12, claspRestY, 0);
        const segLen = Math.hypot(0.76, claspRestY - topY, 0.06) / SEGMENT_COUNT;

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
          const wind = Math.sin(time * 0.0015) * 0.0008;

          const updateChainPhysics = (chain: VerletNode[]) => {
            for (let i = 1; i <= SEGMENT_COUNT; i++) {
              const node = chain[i];
              const vx = node.x - node.ox;
              const vy = node.y - node.oy;
              const vz = node.z - node.oz;

              node.ox = node.x;
              node.oy = node.y;
              node.oz = node.z;

              node.x += vx * AIR_DAMPING + wind;
              node.y += vy * AIR_DAMPING - 0.0042; // gravity
              node.z += vz * AIR_DAMPING;
            }
          };

          updateChainPhysics(leftChain);
          updateChainPhysics(rightChain);

          // Pin attachment points to neck anchor
          leftChain[0].x = -0.88; leftChain[0].y = topY; leftChain[0].z = -0.06;
          rightChain[0].x = 0.88; rightChain[0].y = topY; rightChain[0].z = 0.06;

          // Merge bottom ends smoothly into card clasp attachment
          const endL = leftChain[SEGMENT_COUNT];
          const endR = rightChain[SEGMENT_COUNT];
          if (!dragging) {
            const targetX = cardPivot.position.x;
            const targetY = cardPivot.position.y + 0.14;
            const targetZ = cardPivot.position.z;
            endL.x += (targetX - 0.12 - endL.x) * 0.25;
            endL.y += (targetY - endL.y) * 0.25;
            endL.z += (targetZ - endL.z) * 0.25;
            endR.x += (targetX + 0.12 - endR.x) * 0.25;
            endR.y += (targetY - endR.y) * 0.25;
            endR.z += (targetZ - endR.z) * 0.25;
          }

          // Relaxation passes
          for (let iter = 0; iter < 4; iter++) {
            for (let i = 0; i < SEGMENT_COUNT; i++) {
              constns(leftChain[i], leftChain[i + 1], segLen);
              constns(rightChain[i], rightChain[i + 1], segLen);
            }

            // Mutual repulsion between left and right ribbons to prevent clipping/tangling
            for (let i = 1; i < SEGMENT_COUNT; i++) {
              const nl = leftChain[i];
              const nr = rightChain[i];
              const dx = nr.x - nl.x;
              const dy = nr.y - nl.y;
              const dz = nr.z - nl.z;
              const dist = Math.hypot(dx, dy, dz);
              const minSep = 0.22;
              if (dist < minSep && dist > 0.0001) {
                const push = (minSep - dist) / dist * 0.5;
                nl.x -= dx * push;
                nl.y -= dy * push;
                nl.z -= dz * push;
                nr.x += dx * push;
                nr.y += dy * push;
                nr.z += dz * push;
              }
            }
          }
        };

        const constns = constrainSegment;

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
          }
        };

        const onPointerMove = (e: PointerEvent) => {
          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

          if (dragging) {
            const dx = e.clientX - lastDragX;
            lastDragX = e.clientX;
            cardYawVel += dx * 0.012;

            raycaster.setFromCamera(pointerNdc, camera);
            if (raycaster.ray.intersectPlane(dragPlane, intersectPoint)) {
              dragTarget.copy(intersectPoint);
            }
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
          renderer.dispose();
        });

        let lastTime = performance.now();

        const animate = (time: number) => {
          if (cancelled) return;
          rafId = requestAnimationFrame(animate);

          const delta = Math.min(0.033, (time - lastTime) * 0.001);
          lastTime = time;

          stepPhysics(time);

          updateRibbon(leftRibbonGeo, leftChain, -1);
          updateRibbon(rightRibbonGeo, rightChain, 1);

          // Position card pivot at bottom anchor of chains
          const claspL = leftChain[SEGMENT_COUNT];
          const claspR = rightChain[SEGMENT_COUNT];
          const avgX = (claspL.x + claspR.x) * 0.5;
          const avgY = (claspL.y + claspR.y) * 0.5 - 0.14;
          const avgZ = (claspL.z + claspR.z) * 0.5;

          cardPivot.position.set(avgX, avgY, avgZ);

          cardYawVel *= 0.92;
          cardYaw += cardYawVel * delta;
          cardYaw *= 0.95; // rest center

          const currentFlip = cardPivot.rotation.y;
          const diffFlip = flipTarget - currentFlip;
          cardPivot.rotation.y += diffFlip * 10 * delta;
          cardPivot.rotation.y += cardYaw;

          const targetRoll = (claspR.x - claspL.x) * 0.35;
          cardRoll += (targetRoll - cardRoll) * 15 * delta;
          cardPivot.rotation.z = cardRoll;

          const targetPitch = (avgY - claspRestY) * 0.2;
          cardPitch += (targetPitch - cardPitch) * 15 * delta;
          cardPivot.rotation.x = cardPitch;

          renderer.render(scene, camera);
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
  }, [open, data]);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadCardPng(data);
    } finally {
      setDownloading(false);
    }
  };

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-xl bg-zinc-950/90 border border-zinc-800/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/50">
          <div>
            <h3 className="text-sm font-medium text-zinc-200">
              {brand.name} Lanyard Pass
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              interactive 3d pass with verlet physics
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => actionsRef.current?.impulse()}
              className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 rounded-lg transition"
              title="swing card"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => actionsRef.current?.flip()}
              className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 rounded-lg transition"
              title="flip card"
            >
              {isFlipped ? (
                <RotateCcw className="w-4 h-4" />
              ) : (
                <RotateCw className="w-4 h-4" />
              )}
            </button>
            <button
              onClick={onClose}
              className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 rounded-lg transition"
              title="close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Viewport */}
        <div
          ref={containerRef}
          className="relative w-full h-[480px] sm:h-[540px] flex items-center justify-center cursor-grab active:cursor-grabbing select-none"
        >
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm z-10">
              <div className="flex flex-col items-center gap-3">
                <div className="w-6 h-6 border-2 border-zinc-500 border-t-zinc-200 rounded-full animate-spin" />
                <span className="text-xs text-zinc-400">
                  loading 3d physics...
                </span>
              </div>
            </div>
          )}

          {webglError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-zinc-950 z-10">
              <p className="text-sm text-red-400 mb-2">
                webgl failed to initialize.
              </p>
              <p className="text-xs text-zinc-400 mb-4">
                try enabling hardware acceleration in your browser.
              </p>
              <button
                onClick={onClose}
                className="px-4 py-2 bg-zinc-800 text-zinc-200 text-xs rounded-lg hover:bg-zinc-700 transition"
              >
                close modal
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-zinc-800/80 bg-zinc-900/50">
          <span className="text-xs text-zinc-400">
            drag card to swing, click icons above to interact
          </span>
          <button
            onClick={handleDownload}
            disabled={downloading}
            className="flex items-center gap-2 px-4 py-2 bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium rounded-xl transition disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {downloading ? "rendering..." : "download png"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
