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
            endL.x = dragTarget.x - 0.12;
            endL.y = dragTarget.y;
            endL.z = dragTarget.z;
            endR.x = dragTarget.x + 0.12;
            endR.y = dragTarget.y;
            endR.z = dragTarget.z;
          } else {
            const targetClaspY = claspRestY + Math.sin(time * 0.002) * 0.02;
            const targetClaspX = Math.sin(time * 0.001) * 0.03;
            endL.x += (targetClaspX - 0.12 - endL.x) * 0.1;
            endL.y += (targetClaspY - endL.y) * 0.1;
            endL.z += (0 - endL.z) * 0.1;
            endR.x += (targetClaspX + 0.12 - endR.x) * 0.1;
            endR.y += (targetClaspY - endR.y) * 0.1;
            endR.z += (0 - endR.z) * 0.1;
          }

          for (let iter = 0; iter < 4; iter++) {
            leftChain[0].x = -0.82;
            leftChain[0].y = topY;
            leftChain[0].z = -0.04;
            rightChain[0].x = 0.82;
            rightChain[0].y = topY;
            rightChain[0].z = 0.04;

            for (let i = 0; i < SEGMENT_COUNT; i++) {
              const nextL = Math.min(SEGMENT_COUNT, i + 1);
              const nextR = Math.min(SEGMENT_COUNT, i + 1);
              const nextLNode = leftChain[nextL] || leftChain[leftChain.length - 1];
              const nextRNode = rightChain[nextR] || rightChain[rightChain.length - 1];
              const currLNode = leftChain[i];
              const currRNode = rightChain[i];

              const l1 = Math.hypot(currLNode.x - nextLNode.x, currLNode.y - nextLNode.y, currLNode.z - nextLNode.z) || 0.0001;
              const l2 = Math.hypot(currRNode.x - nextRNode.x, currRNode.y - nextRNode.y, currRNode.z - nextRNode.z) || 0.0001;

              constrainSegment(currLNode, nextLNode, segLen);
              constrainSegment(currRNode, nextRNode, segLen);

              // Mutual repulsion between left and right chains to prevent self-intersection
              const dx = currRNode.x - currLNode.x;
              const dy = currRNode.y - currLNode.y;
              const dz = currRNode.z - currLNode.z;
              const dist = Math.hypot(dx, dy, dz);
              const minAllowedDist = 0.22;
              if (dist < minAllowedDist && dist > 0.0001) {
                const overlap = (minAllowedDist - dist) / dist * 0.35;
                if (!currLNode.pinned) {
                  currLNode.x -= dx * overlap;
                  currLNode.y -= dy * overlap;
                  currLNode.z -= dz * overlap;
                }
                if (!currRNode.pinned) {
                  currRNode.x += dx * overlap;
                  currRNode.y += dy * overlap;
                  currRNode.z += dz * overlap;
                }
              }
            }
          }

          const midClaspX = (endL.x + endR.x) * 0.5;
          const midClaspY = (endL.y + endR.y) * 0.5;
          const midClaspZ = (endL.z + endR.z) * 0.5;

          cardPivot.position.set(midClaspX, midClaspY - 0.14, midClaspZ);

          const desiredYaw = (endL.x - endR.x) * 0.85 + (dragging ? 0 : Math.sin(time * 0.0012) * 0.08);
          cardYawVel += (desiredYaw - cardYaw) * 0.12;
          cardYawVel *= 0.88;
          cardYaw += cardYawVel;

          const currentFlip = cardPivot.rotation.y;
          let diffFlip = flipTarget - currentFlip;
          cardPivot.rotation.y += diffFlip * 0.1;

          cardPivot.rotation.z += (cardYaw - cardPivot.rotation.z) * 0.1;
          cardPivot.rotation.x += (Math.sin(time * 0.002) * 0.04 - cardPivot.rotation.x) * 0.1;
        };

        const onPointerDown = (e: PointerEvent) => {
          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

          raycaster.setFromCamera(pointerNdc, camera);
          dragPlane.setFromNormalAndCoplanarPoint(
            camera.getWorldDirection(new THREE.Vector3()).negate(),
            cardPivot.position
          );

          if (raycaster.ray.intersectPlane(dragPlane, intersectPoint)) {
            dragging = true;
            lastDragX = e.clientX;
            dragTarget.copy(intersectPoint);
            renderer.domElement.setPointerCapture(e.pointerId);
          }
        };

        const onPointerMove = (e: PointerEvent) => {
          if (!dragging) return;
          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

          raycaster.setFromCamera(pointerNdc, camera);
          if (raycaster.ray.intersectPlane(dragPlane, intersectPoint)) {
            dragTarget.copy(intersectPoint);
          }

          const dx = e.clientX - lastDragX;
          cardYawVel += dx * 0.004;
          lastDragX = e.clientX;
        };

        const onPointerUp = (e: PointerEvent) => {
          if (dragging) {
            dragging = false;
            try {
              renderer.domElement.releasePointerCapture(e.pointerId);
            } catch {}
          }
        };

        const domEl = renderer.domElement;
        domEl.addEventListener("pointerdown", onPointerDown);
        domEl.addEventListener("pointermove", onPointerMove);
        domEl.addEventListener("pointerup", onPointerUp);
        domEl.addEventListener("pointercancel", onPointerUp);

        cleanupFns.push(() => {
          domEl.removeEventListener("pointerdown", onPointerDown);
          domEl.removeEventListener("pointermove", onPointerMove);
          domEl.removeEventListener("pointerup", onPointerUp);
          domEl.removeEventListener("pointercancel", onPointerUp);
          renderer.dispose();
          frontTex.dispose();
          backTex.dispose();
          strapTexL.dispose();
          strapTexR.dispose();
          cardGeo.dispose();
          leftRibbonGeo.dispose();
          rightRibbonGeo.dispose();
        });

        const animate = (time: number) => {
          if (cancelled) return;
          rafId = requestAnimationFrame(animate);
          stepPhysics(time);
          updateRibbon(leftRibbonGeo, leftChain, -1);
          updateRibbon(rightRibbonGeo, rightChain, 1);
          renderer.render(scene, camera);
        };

        rafId = requestAnimationFrame(animate);
        setLoading(false);
      } catch (err) {
        console.error("Failed to initialize Lanyard WebGL:", err);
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

  if (!open) return null;

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadCardPng(data);
    } catch (err) {
      console.error("Failed to download pass:", err);
    } finally {
      setDownloading(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div
        ref={containerRef}
        className="relative w-full max-w-lg h-[540px] sm:h-[600px] rounded-2xl overflow-hidden shadow-2xl bg-gradient-to-b from-zinc-900/90 to-black/95 border border-zinc-800/80 flex items-center justify-center select-none"
      >
        {loading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950/80 backdrop-blur-sm z-10 text-zinc-400">
            <RefreshCw className="w-6 h-6 animate-spin text-cyan-400" />
            <span className="text-xs font-mono uppercase tracking-wider">
              Preparing Lanyard Physics...
            </span>
          </div>
        )}

        {webglError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950 p-6 text-center z-10">
            <p className="text-sm text-zinc-300">
              WebGL context could not be initialized.
            </p>
            <button
              onClick={() => onClose()}
              className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg text-xs font-medium transition"
            >
              Close Window
            </button>
          </div>
        )}
      </div>

      <div className="absolute top-6 right-6 z-50 flex items-center gap-2">
        <button
          onClick={() => actionsRef.current?.impulse()}
          title="Give Nudge"
          className="p-2.5 rounded-xl bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700/60 backdrop-blur-md shadow-lg transition active:scale-95"
        >
          <RotateCw className="w-4 h-4" />
        </button>

        <button
          onClick={() => actionsRef.current?.flip()}
          title={isFlipped ? "Show Front" : "Show Back"}
          className="p-2.5 rounded-xl bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700/60 backdrop-blur-md shadow-lg transition active:scale-95 flex items-center gap-1.5 px-3 text-xs font-medium"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{isFlipped ? "Front" : "Back"}</span>
        </button>

        <button
          onClick={handleDownload}
          disabled={downloading}
          title="Download Card PNG"
          className="p-2.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 backdrop-blur-md shadow-lg transition active:scale-95 flex items-center gap-1.5 px-3 text-xs font-medium disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{downloading ? "Saving..." : "Save PNG"}</span>
        </button>

        <button
          onClick={onClose}
          title="Close Modal"
          className="p-2.5 rounded-xl bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700/60 backdrop-blur-md shadow-lg transition active:scale-95 ml-2"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>,
    document.body
  );
}
