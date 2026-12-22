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
            renderCardBackCanvas({ theme: data.theme, passId: data.passId }),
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

        // CR-80 proportions matching the 840x1320 canvas
        const cardW = 2.05;
        const cardH = (cardW * 1320) / 840;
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
          const damping = 0.985;
          const gravity = -0.0072;
          const breezeX = Math.sin(time * 0.95) * 0.00024;
          const breezeZ = Math.cos(time * 0.72) * 0.00018;

          const integrate = (chain: VerletNode[]) => {
            for (const n of chain) {
              if (n.pinned) continue;
              const vx = (n.x - n.ox) * damping;
              const vy = (n.y - n.oy) * damping;
              const vz = (n.z - n.oz) * damping;
              n.ox = n.x;
              n.oy = n.y;
              n.oz = n.z;
              n.x += vx + breezeX;
              n.y += vy + gravity;
              n.z += vz + breezeZ;
            }
          };

          integrate(leftChain);
          integrate(rightChain);

          const endL = leftChain[SEGMENT_COUNT];
          const endR = rightChain[SEGMENT_COUNT];

          endL.y += gravity * 0.9;
          endR.y += gravity * 0.9;

          if (dragging) {
            endL.x += (dragTarget.x - endL.x) * 0.38;
            endL.y += (dragTarget.y - endL.y) * 0.38;
            endL.z += (dragTarget.z - endL.z) * 0.38;
            endR.x = endL.x;
            endR.y = endL.y;
            endR.z = endL.z;
          }

          for (let iter = 0; iter < 10; iter++) {
            for (let i = 0; i < SEGMENT_COUNT; i++) {
              constrainSegment(leftChain[i], leftChain[i + 1], segLen);
              constrainSegment(rightChain[i], rightChain[i + 1], segLen);
            }
            const midX = (endL.x + endR.x) * 0.5;
            const midY = (endL.y + endR.y) * 0.5;
            const midZ = (endL.z + endR.z) * 0.5;
            endL.x = midX;
            endL.y = midY;
            endL.z = midZ;
            endR.x = midX;
            endR.y = midY;
            endR.z = midZ;
          }

          cardPivot.position.set(endL.x, endL.y, endL.z);

          const vx = endL.x - endL.ox;
          const vz = endL.z - endL.oz;
          const tangentX =
            endL.x -
            (leftChain[SEGMENT_COUNT - 1].x + rightChain[SEGMENT_COUNT - 1].x) *
              0.5;
          const targetRoll = THREE.MathUtils.clamp(
            -tangentX * 1.9 - vx * 2.2,
            -0.55,
            0.55
          );
          const targetPitch = THREE.MathUtils.clamp(vz * 2.5, -0.35, 0.35);

          cardRoll += (targetRoll - cardRoll) * 0.14;
          cardPitch += (targetPitch - cardPitch) * 0.14;

          const yawError = flipTarget - cardYaw;
          cardYawVel += yawError * 0.045 + vx * 0.25;
          cardYawVel *= 0.91;
          cardYaw += cardYawVel * 0.22;

          cardPivot.rotation.set(cardPitch, cardYaw, cardRoll);

          updateRibbon(leftRibbonGeo, leftChain, -1);
          updateRibbon(rightRibbonGeo, rightChain, 1);
        };

        triggerImpulse();

        const setPointerNdc = (e: PointerEvent) => {
          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        };

        const onPointerDown = (e: PointerEvent) => {
          setPointerNdc(e);
          raycaster.setFromCamera(pointerNdc, camera);
          if (raycaster.intersectObjects([cardMesh, collar, hook], false).length > 0) {
            dragging = true;
            lastDragX = e.clientX;
            renderer.domElement.setPointerCapture(e.pointerId);
            raycaster.ray.intersectPlane(dragPlane, intersectPoint);
            dragTarget.set(
              THREE.MathUtils.clamp(intersectPoint.x, -2.5, 2.5),
              THREE.MathUtils.clamp(intersectPoint.y + cardH * 0.45, -1.2, 2.3),
              0
            );
            renderer.domElement.style.cursor = "grabbing";
          }
        };

        const onPointerMove = (e: PointerEvent) => {
          setPointerNdc(e);
          if (dragging) {
            const dx = e.clientX - lastDragX;
            lastDragX = e.clientX;
            cardYawVel += dx * 0.015;

            raycaster.setFromCamera(pointerNdc, camera);
            if (raycaster.ray.intersectPlane(dragPlane, intersectPoint)) {
              dragTarget.set(
                THREE.MathUtils.clamp(intersectPoint.x, -2.6, 2.6),
                THREE.MathUtils.clamp(intersectPoint.y + cardH * 0.42, -1.25, 2.35),
                Math.sin(dx * 0.03) * 0.25
              );
            }
          } else {
            raycaster.setFromCamera(pointerNdc, camera);
            const hits = raycaster.intersectObjects([cardMesh, collar, hook], false);
            renderer.domElement.style.cursor = hits.length > 0 ? "grab" : "default";
          }
        };

        const onPointerUp = (e: PointerEvent) => {
          if (!dragging) return;
          dragging = false;
          try {
            renderer.domElement.releasePointerCapture(e.pointerId);
          } catch {
            // Pointer capture may already be released
          }
          renderer.domElement.style.cursor = "grab";
        };

        const onResize = () => {
          if (!mount) return;
          const w = Math.max(320, mount.clientWidth);
          const h = Math.max(380, mount.clientHeight);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        };

        renderer.domElement.addEventListener("pointerdown", onPointerDown);
        renderer.domElement.addEventListener("pointermove", onPointerMove);
        renderer.domElement.addEventListener("pointerup", onPointerUp);
        renderer.domElement.addEventListener("pointercancel", onPointerUp);
        window.addEventListener("resize", onResize);

        const animate = (ms: number) => {
          if (cancelled) return;
          stepPhysics(ms * 0.001);
          renderer.render(scene, camera);
          rafId = window.requestAnimationFrame(animate);
        };

        setLoading(false);
        rafId = window.requestAnimationFrame(animate);

        cleanupFns = [
          () => renderer.domElement.removeEventListener("pointerdown", onPointerDown),
          () => renderer.domElement.removeEventListener("pointermove", onPointerMove),
          () => renderer.domElement.removeEventListener("pointerup", onPointerUp),
          () => renderer.domElement.removeEventListener("pointercancel", onPointerUp),
          () => window.removeEventListener("resize", onResize),
          () => {
            frontTex.dispose();
            backTex.dispose();
            strapTexL.dispose();
            strapTexR.dispose();
            cardGeo.dispose();
            collarGeo.dispose();
            ringGeo.dispose();
            hookGeo.dispose();
            leftRibbonGeo.dispose();
            rightRibbonGeo.dispose();
            edgeMat.dispose();
            frontMat.dispose();
            backMat.dispose();
            metalMat.dispose();
            strapMatL.dispose();
            strapMatR.dispose();
            renderer.dispose();
            if (mount.contains(renderer.domElement)) {
              mount.removeChild(renderer.domElement);
            }
          },
        ];
      } catch {
        if (!cancelled) {
          setWebglError(true);
          setLoading(false);
        }
      }
    };

    void start();

    return () => {
      cancelled = true;
      actionsRef.current = null;
      if (rafId) window.cancelAnimationFrame(rafId);
      for (const fn of cleanupFns) fn();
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

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#060709]/92 p-4 backdrop-blur-xl sm:p-6"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="3D Preview"
        onClick={(e) => e.stopPropagation()}
        style={{ animation: "modalIn 180ms ease-out" }}
        className="relative flex h-[min(86vh,780px)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/[0.11] bg-[#090a0d] shadow-[0_40px_100px_rgba(0,0,0,0.85)]"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div>
            <p className="text-sm font-semibold tracking-[-0.015em] text-[#fafafa]">
              3D Preview
            </p>
            <p className="font-mono text-[11px] text-[#71717a]">
              Drag the card to swing · {brand.lanyardText} lanyard
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.04] text-[#a1a1aa] transition-colors hover:border-white/[0.25] hover:text-white"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        <div className="relative flex-1 overflow-hidden bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(255,255,255,0.07),transparent_70%),#07080b]">
          <div ref={containerRef} className="h-full w-full touch-none" />

          {loading && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-xs text-[#a1a1aa]">
              <RefreshCw
                aria-hidden="true"
                className="h-5 w-5 animate-spin text-[#fafafa]"
              />
              <span className="font-mono">Loading 3D view...</span>
            </div>
          )}

          {webglError && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-[#a1a1aa]">
              WebGL is unavailable in this browser. You can still download the
              PNG card below.
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0b0c10] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading || webglError}
              onClick={() => actionsRef.current?.impulse()}
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3.5 text-xs font-medium text-[#fafafa] transition-colors hover:border-white/[0.25] hover:bg-white/[0.1] disabled:opacity-50"
            >
              <RotateCw aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Swing</span>
            </button>

            <button
              type="button"
              disabled={loading || webglError}
              onClick={() => actionsRef.current?.flip()}
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3.5 text-xs font-medium text-[#fafafa] transition-colors hover:border-white/[0.25] hover:bg-white/[0.1] disabled:opacity-50"
            >
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{isFlipped ? "Show Front" : "Flip Card"}</span>
            </button>
          </div>

          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownload()}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#fafafa] px-4 text-xs font-semibold text-[#08090a] transition-colors hover:bg-white disabled:opacity-60"
          >
            {downloading ? (
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            <span>Download PNG</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default LanyardModal;
