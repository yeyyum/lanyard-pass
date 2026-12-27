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
          const wind = Math.sin(time * 0.0015) * 0.003;

          const updateChainPhysics = (chain: VerletNode[]) => {
            for (let i = 0; i < chain.length; i++) {
              const node = chain[i];
              if (node.pinned) continue;

              const vx = (node.x - node.ox) * AIR_DAMPING + wind;
              const vy = (node.y - node.oy) * AIR_DAMPING;
              const vz = (node.z - node.oz) * AIR_DAMPING;

              node.ox = node.x;
              node.oy = node.y;
              node.oz = node.z;

              node.x += vx;
              node.y += vy + 0.012; // gravity
              node.z += vz;
            }
          };

          updateChainPhysics(leftChain);
          updateChainPhysics(rightChain);

          for (let iter = 0; iter < 4; iter++) {
            for (let i = 0; i < SEGMENT_COUNT; i++) {
              const target = segLen * (1 + (i / SEGMENT_COUNT) * TORSION_STIFFNESS);
              const cl = leftChain[i];
              const cr = leftChain[i + 1];
              const cl2 = rightChain[i];
              const cr2 = rightChain[i + 1];
              const crossL = leftChain[i];
              const crossR = rightChain[i];

              const dx = crossR.x - crossL.x;
              const dy = crossR.y - crossL.y;
              const dz = crossR.z - crossL.z;
              const dist = Math.hypot(dx, dy, dz) || 0.0001;
              const diff = (1.64 - dist) / dist * 0.05;

              if (!crossL.pinned) {
                crossL.x -= dx * diff;
                crossL.y -= dy * diff;
                crossL.z -= dz * diff;
              }
              if (!crossR.pinned) {
                crossR.x += dx * diff;
                crossR.y += dy * diff;
                crossR.z += dz * diff;
              }

              constSegment(cl, cr, target);
              constSegment(cl2, cr2, target);
            }
          }
        };

        const applyMouseImpulse = (deltaX: number, deltaY: number, grabIndex: number) => {
          [leftChain, rightChain].forEach((chain) => {
            chain.forEach((node, i) => {
              if (node.pinned) return;
              const distFromGrab = Math.abs(i - grabIndex);
              const influence = Math.max(0, 1 - distFromGrab / 5);
              node.x += deltaX * influence * 0.4;
              node.y += deltaY * influence * 0.4;
            });
          });
        };

        const animate = (timestamp: number) => {
          rafId = requestAnimationFrame(animate);

          stepPhysics(timestamp);

          const endL = leftChain[SEGMENT_COUNT];
          const endR = rightChain[SEGMENT_COUNT];

          if (!dragging) {
            endL.x += (0 - endL.x) * 0.08;
            endL.y += (claspRestY - endL.y) * 0.08;
            endL.z += (0 - endL.z) * 0.08;

            endR.x += (0 - endR.x) * 0.08;
            endR.y += (claspRestY - endR.y) * 0.08;
            endR.z += (0 - endR.z) * 0.08;
          } else {
            endL.x += (dragTarget.x - endL.x) * 0.3;
            endL.y += (dragTarget.y - endL.y) * 0.3;
            endL.z += (dragTarget.z - endL.z) * 0.3;

            endR.x += (dragTarget.x - endR.x) * 0.3;
            endR.y += (dragTarget.y - endR.y) * 0.3;
            endR.z += (dragTarget.z - endR.z) * 0.3;
          }

          updateRibbon(leftRibbonGeo, leftChain, -1);
          updateRibbon(rightRibbonGeo, rightChain, 1);

          const claspX = (endL.x + endR.x) * 0.5;
          const claspY = (endL.y + endR.y) * 0.5;
          const claspZ = (endL.z + endR.z) * 0.5;

          cardPivot.position.set(claspX, claspY - 0.14, claspZ);

          const tiltX = (endL.y - endR.y) * 0.35;
          const tiltZ = (endL.x - endR.x) * 0.35;

          cardRoll += (tiltX - cardRoll) * 0.12;
          cardPitch += (tiltZ - cardPitch) * 0.12;

          cardYaw += cardYawVel;
          cardYawVel *= 0.91;
          cardYaw += (flipTarget - cardYaw) * 0.12;

          cardPivot.rotation.z = cardRoll;
          cardPivot.rotation.x = cardPitch;
          cardPivot.rotation.y = cardYaw;

          renderer.render(scene, camera);
        };

        rafId = requestAnimationFrame(animate);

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
            dragPlane.setFromNormalAndCoplanarPoint(
              camera.getWorldDirection(new THREE.Vector3()).negate(),
              cardPivot.position
            );
          }
        };

        const onPointerMove = (e: PointerEvent) => {
          if (!dragging) return;
          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

          raycaster.setFromCamera(pointerNdc, camera);
          if (raycaster.ray.intersectPlane(dragPlane, intersectPoint)) {
            const dx = e.clientX - lastDragX;
            applyMouseImpulse(dx * 0.005, 0, 5);
            dragTarget.copy(intersectPoint);
            cardYawVel += dx * 0.003;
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

        const domEl = renderer.domElement;
        domEl.addEventListener("pointerdown", onPointerDown);
        domEl.addEventListener("pointermove", onPointerMove);
        domEl.addEventListener("pointerup", onPointerUp);

        cleanupFns.push(() => {
          domEl.removeEventListener("pointerdown", onPointerDown);
          domEl.removeEventListener("pointermove", onPointerMove);
          domEl.removeEventListener("pointerup", onPointerUp);
          cancelAnimationFrame(rafId);
          renderer.dispose();
        });
      } catch (err) {
        console.error(err);
        if (!cancelled) setWebglError(true);
      } finally {
        if (!cancelled) setLoading(false);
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

  if (!open) return null;

  const modalContent = (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg bg-[#121316] border border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-white/[0.02]">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <h3 className="font-semibold text-white/90 text-sm tracking-wide">
              {brand.name} Lanyard Pass
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => actionsRef.current?.impulse()}
              title="Poke Card"
              className="p-2 text-white/60 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => actionsRef.current?.flip()}
              title={isFlipped ? "Show Front" : "Show Back"}
              className="p-2 text-white/60 hover:text-white hover:bg-white/10 rounded-lg transition-colors flex items-center gap-1 text-xs font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isFlipped ? "Front" : "Back"}</span>
            </button>
            <button
              onClick={onClose}
              title="Close"
              className="p-2 text-white/60 hover:text-white hover:bg-white/10 rounded-lg transition-colors ml-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative w-full h-[440px] bg-gradient-to-b from-[#090a0c] via-[#121316] to-[#18191f] flex items-center justify-center">
          {loading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#121316]/80 backdrop-blur-sm z-10">
              <div className="w-7 h-7 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-white/50 font-medium">
                Initializing 3D lanyard simulation...
              </p>
            </div>
          )}

          {webglError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#121316] z-10">
              <p className="text-sm text-red-400 font-medium">
                Failed to initialize WebGL 3D context.
              </p>
              <p className="text-xs text-white/40">
                Please check hardware acceleration settings in your browser.
              </p>
            </div>
          )}

          <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-white/10 bg-white/[0.02]">
          <span className="text-xs text-white/40">
            Drag card or click poke to interact
          </span>
          <button
            onClick={handleDownload}
            disabled={downloading}
            className="flex items-center gap-2 px-4 py-2 bg-white text-black hover:bg-white/90 disabled:opacity-50 rounded-xl font-medium text-xs transition-colors shadow-lg shadow-white/5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? "Rendering..." : "Download Pass PNG"}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
