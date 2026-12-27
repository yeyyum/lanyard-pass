import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, RefreshCw, RotateCcw, RotateCw, X } from "lucide-react";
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
const STRAP_SLACK = 1.04;
const MAX_STRETCH_RATIO = 1.14;

export default function LanyardModal({ open, onClose, data }: LanyardModalProps) {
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

        mount.appendChild(renderer.domElement);
        cleanupFns.push(() => renderer.domElement.remove());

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
        const leftRibbonMesh = new THREE.Mesh(leftRibbonGeo, strapMatL);
        const rightRibbonMesh = new THREE.Mesh(rightRibbonGeo, strapMatR);
        scene.add(leftRibbonMesh, rightRibbonMesh);
        const draggableObjects: import("three").Object3D[] = [
          cardMesh,
          collar,
          ring,
          hook,
          leftRibbonMesh,
          rightRibbonMesh,
        ];

        const topY = 3.05;
        const claspRestY = 0.88;
        const initialSag = 0.18;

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
            const y =
              startY +
              (endY - startY) * t -
              Math.sin(Math.PI * t) * initialSag;
            const z = startZ + (endZ - startZ) * t;
            arr.push({ x, y, z, ox: x, oy: y, oz: z, pinned: i === 0 });
          }
          return arr;
        };

        let leftChain = createChain(-0.82, topY, -0.04, 0, claspRestY, 0);
        let rightInitialChain = createChain(
          0.82,
          topY,
          0.04,
          0,
          claspRestY,
          0
        );
        let chainNodes = [
          ...leftChain,
          ...rightInitialChain.slice(0, SEGMENT_COUNT).reverse(),
        ];
        let rightChain = chainNodes.slice(SEGMENT_COUNT).reverse();
        let claspNode = chainNodes[SEGMENT_COUNT];

        const segLen =
          (Math.hypot(0.82, claspRestY - topY, 0.04) / SEGMENT_COUNT) *
          STRAP_SLACK;
        const chainAnchors: import("three").Vector3[] = [
          new THREE.Vector3(-0.82, topY, -0.04),
          new THREE.Vector3(0.82, topY, 0.04),
        ];
        const baseChainLength = segLen * SEGMENT_COUNT;
        const maxClaspReach = baseChainLength * MAX_STRETCH_RATIO;
        let currentStretch = 1;

        let cardYaw = 0.14;
        let cardYawVel = 0;
        let flipTarget = 0;

        let isBroken = false;
        let bottomHoldStartTime = 0;
        let respawning = false;
        let respawnProgress = 1;
        let respawnStartPos = new THREE.Vector3();
        let respawnStartRotY = 0;

        const resetLanyardState = () => {
          leftChain = createChain(-0.82, topY, -0.04, 0, claspRestY, 0);
          rightInitialChain = createChain(0.82, topY, 0.04, 0, claspRestY, 0);
          chainNodes = [
            ...leftChain,
            ...rightInitialChain.slice(0, SEGMENT_COUNT).reverse(),
          ];
          rightChain = chainNodes.slice(SEGMENT_COUNT).reverse();
          claspNode = chainNodes[SEGMENT_COUNT];
          isBroken = false;
          bottomHoldStartTime = 0;
          currentStretch = 1;
        };

        const raycaster = new THREE.Raycaster();
        const pointerNdc = new THREE.Vector2();
        const dragPlane = new THREE.Plane();
        const cameraDirection = new THREE.Vector3();
        const intersectPoint = new THREE.Vector3();
        const claspPosition = new THREE.Vector3();
        const dragOffset = new THREE.Vector3();
        const dragVelocity = new THREE.Vector3();
        const lastDragTarget = new THREE.Vector3();
        let pointerIsDown = false;
        let dragging = false;
        let pointerStartX = 0;
        let pointerStartY = 0;
        let lastDragX = 0;
        let lastDragTime = 0;
        const dragTarget = new THREE.Vector3(
          claspNode.x,
          claspNode.y,
          claspNode.z
        );

        const clampToChainReach = (point: import("three").Vector3) => {
          for (let iteration = 0; iteration < 8; iteration++) {
            for (const anchor of chainAnchors) {
              const dx = point.x - anchor.x;
              const dy = point.y - anchor.y;
              const dz = point.z - anchor.z;
              const distance = Math.hypot(dx, dy, dz);
              if (distance > maxClaspReach) {
                const scale = maxClaspReach / distance;
                point.set(
                  anchor.x + dx * scale,
                  anchor.y + dy * scale,
                  anchor.z + dz * scale
                );
              }
            }
          }
          return point;
        };

        const getRequiredStretch = (point: import("three").Vector3) => {
          let stretch = 1;
          for (const anchor of chainAnchors) {
            const distance = Math.hypot(
              point.x - anchor.x,
              point.y - anchor.y,
              point.z - anchor.z
            );
            stretch = Math.max(stretch, distance / baseChainLength);
          }
          return Math.min(MAX_STRETCH_RATIO, stretch);
        };

        const applyImpulse = (strength: number) => {
          if (isBroken) return;
          claspNode.ox -= 0.055 * strength;
          claspNode.oz -= 0.02 * strength;
          cardYawVel += 0.1 * strength;
        };

        const triggerImpulse = () => {
          applyImpulse(2.4);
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
          geo.computeBoundingSphere();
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

        const updateChainPhysics = (stretch: number, broken: boolean) => {
          const leftAnchor = leftChain[0];
          leftAnchor.x = -0.82;
          leftAnchor.y = topY;
          leftAnchor.z = -0.04;
          leftAnchor.ox = leftAnchor.x;
          leftAnchor.oy = leftAnchor.y;
          leftAnchor.oz = leftAnchor.z;

          const rightAnchor = rightChain[rightChain.length - 1];
          rightAnchor.x = 0.82;
          rightAnchor.y = topY;
          rightAnchor.z = 0.04;
          rightAnchor.ox = rightAnchor.x;
          rightAnchor.oy = rightAnchor.y;
          rightAnchor.oz = rightAnchor.z;

          for (let i = 1; i < leftChain.length; i++) {
            const p = leftChain[i];
            if (p.pinned) continue;
            const vx = (p.x - p.ox) * AIR_DAMPING;
            const vy = (p.y - p.oy) * AIR_DAMPING - (broken ? 0.008 : 0.0035);
            const vz = (p.z - p.oz) * AIR_DAMPING;
            p.ox = p.x;
            p.oy = p.y;
            p.oz = p.z;
            p.x += vx;
            p.y += vy;
            p.z += vz;
          }

          for (let i = 0; i < rightChain.length - 1; i++) {
            const p = rightChain[i];
            if (p.pinned) continue;
            const vx = (p.x - p.ox) * AIR_DAMPING;
            const vy = (p.y - p.oy) * AIR_DAMPING - (broken ? 0.008 : 0.0035);
            const vz = (p.z - p.oz) * AIR_DAMPING;
            p.ox = p.x;
            p.oy = p.y;
            p.oz = p.z;
            p.x += vx;
            p.y += vy;
            p.z += vz;
          }

          for (let iter = 0; iter < 6; iter++) {
            for (let i = 0; i < leftChain.length - 1; i++) {
              constrainSegment(
                leftChain[i],
                leftChain[i + 1],
                segLen * (broken ? 1 : stretch)
              );
            }
            for (let i = 0; i < rightChain.length - 1; i++) {
              constrainSegment(
                rightChain[i],
                rightChain[i + 1],
                segLen * (broken ? 1 : stretch)
              );
            }
          }
        };

        const onPointerDown = (e: PointerEvent) => {
          if (respawning) return;
          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

          raycaster.setFromCamera(pointerNdc, camera);
          const hit = raycaster.intersectObjects(draggableObjects, false)[0];
          if (!hit) return;

          pointerIsDown = true;
          dragging = false;
          pointerStartX = e.clientX;
          pointerStartY = e.clientY;
          lastDragX = e.clientX;
          lastDragTime = e.timeStamp;
          dragVelocity.set(0, 0, 0);
          claspPosition.set(claspNode.x, claspNode.y, claspNode.z);
          dragTarget.copy(claspPosition);
          lastDragTarget.copy(claspPosition);
          dragOffset.copy(claspPosition).sub(hit.point);
          camera.getWorldDirection(cameraDirection);
          dragPlane.setFromNormalAndCoplanarPoint(cameraDirection, hit.point);
          renderer.domElement.style.cursor = "grabbing";
          renderer.domElement.setPointerCapture(e.pointerId);
        };

        const onPointerMove = (e: PointerEvent) => {
          if (!pointerIsDown || respawning) return;
          if (
            !dragging &&
            Math.hypot(e.clientX - pointerStartX, e.clientY - pointerStartY) < 4
          ) {
            return;
          }

          dragging = true;
          if (!isBroken) {
            claspNode.pinned = true;
          }

          const rect = renderer.domElement.getBoundingClientRect();
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, camera);
          if (raycaster.ray.intersectPlane(dragPlane, intersectPoint)) {
            const dx = e.clientX - lastDragX;
            dragTarget.copy(intersectPoint).add(dragOffset);
            if (!isBroken) {
              clampToChainReach(dragTarget);
            }

            const elapsed = Math.max(1, e.timeStamp - lastDragTime);
            dragVelocity
              .copy(dragTarget)
              .sub(lastDragTarget)
              .multiplyScalar(16.67 / elapsed);
            const speed = dragVelocity.length();
            if (speed > 0.14) dragVelocity.multiplyScalar(0.14 / speed);

            cardYawVel = Math.max(
              -0.18,
              Math.min(0.18, cardYawVel + dx * 0.0008)
            );
            lastDragX = e.clientX;
            lastDragTime = e.timeStamp;
            lastDragTarget.copy(dragTarget);
          }
        };

        const finishPointer = (e: PointerEvent, swayOnClick: boolean) => {
          if (!pointerIsDown) return;
          pointerIsDown = false;
          const wasDragging = dragging;
          dragging = false;

          if (isBroken) {
            cardYawVel += 0.05;
          } else {
            claspNode.pinned = false;
            if (wasDragging) {
              claspNode.ox = claspNode.x - dragVelocity.x;
              claspNode.oy = claspNode.y - dragVelocity.y;
              claspNode.oz = claspNode.z - dragVelocity.z;
            } else if (swayOnClick) {
              applyImpulse(0.45);
            }
          }

          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
          }
          renderer.domElement.style.cursor = "grab";
        };
        const onPointerUp = (e: PointerEvent) => finishPointer(e, true);
        const onPointerCancel = (e: PointerEvent) => finishPointer(e, false);

        const dom = renderer.domElement;
        dom.style.cursor = "grab";
        dom.addEventListener("pointerdown", onPointerDown);
        dom.addEventListener("pointermove", onPointerMove);
        dom.addEventListener("pointerup", onPointerUp);
        dom.addEventListener("pointercancel", onPointerCancel);

        cleanupFns.push(() => {
          dom.removeEventListener("pointerdown", onPointerDown);
          dom.removeEventListener("pointermove", onPointerMove);
          dom.removeEventListener("pointerup", onPointerUp);
          dom.removeEventListener("pointercancel", onPointerCancel);
        });

        setLoading(false);

        const animate = (timestamp: number) => {
          rafId = requestAnimationFrame(animate);

          if (respawning) {
            respawnProgress += 0.03;
            if (respawnProgress >= 1) {
              respawnProgress = 1;
              respawning = false;
              resetLanyardState();
            } else {
              const ease = 1 - Math.pow(1 - respawnProgress, 3);
              cardPivot.position.lerpVectors(
                respawnStartPos,
                new THREE.Vector3(0, claspRestY - 0.08, 0),
                ease
              );
              cardPivot.rotation.y = THREE.MathUtils.lerp(
                respawnStartRotY,
                flipTarget,
                ease
              );
              cardPivot.rotation.x = 0;
              cardPivot.rotation.z = 0;
            }
            renderer.render(scene, camera);
            return;
          }

          if (!isBroken) {
            const atBottomMax = currentStretch >= MAX_STRETCH_RATIO - 0.005;
            if (dragging && atBottomMax) {
              if (bottomHoldStartTime === 0) {
                bottomHoldStartTime = timestamp;
              } else if (timestamp - bottomHoldStartTime > 5000) {
                isBroken = true;
                leftChain[leftChain.length - 1].pinned = false;
                rightChain[0].pinned = false;
                bottomHoldStartTime = 0;
              }
            } else {
              bottomHoldStartTime = 0;
            }
          }

          if (dragging) {
            if (isBroken) {
              claspNode.x += (dragTarget.x - claspNode.x) * 0.3;
              claspNode.y += (dragTarget.y - claspNode.y) * 0.3;
              claspNode.z += (dragTarget.z - claspNode.z) * 0.3;
              claspNode.ox = claspNode.x;
              claspNode.oy = claspNode.y;
              claspNode.oz = claspNode.z;
            } else {
              claspNode.x = dragTarget.x;
              claspNode.y = dragTarget.y;
              claspNode.z = dragTarget.z;
              claspNode.ox = claspNode.x;
              claspNode.oy = claspNode.y;
              claspNode.oz = claspNode.z;
              currentStretch +=
                (getRequiredStretch(dragTarget) - currentStretch) * 0.2;
            }
          } else {
            if (isBroken) {
              claspNode.ox = claspNode.x;
              claspNode.oy = claspNode.y;
              claspNode.oz = claspNode.z;
              claspNode.y -= 0.12;
              claspNode.x += (0 - claspNode.x) * 0.05;

              if (claspNode.y < -7.5 && !respawning) {
                respawning = true;
                respawnProgress = 0;
                respawnStartPos.copy(cardPivot.position);
                respawnStartRotY = cardPivot.rotation.y;
                setTimeout(() => {
                  resetLanyardState();
                }, 3000);
              }
            } else {
              currentStretch += (1 - currentStretch) * 0.04;
            }
          }

          updateChainPhysics(currentStretch, isBroken);

          cardYaw += cardYawVel;
          cardYawVel *= 0.86;
          cardYaw += (0 - cardYaw) * 0.05;

          const currentRotY = cardPivot.rotation.y;
          const diffRot = flipTarget - currentRotY;
          cardPivot.rotation.y += diffRot * 0.1;
          cardPivot.rotation.x += (0 - cardPivot.rotation.x) * 0.1;
          cardPivot.rotation.z += (cardYaw - cardPivot.rotation.z) * 0.1;

          cardPivot.position.set(claspNode.x, claspNode.y - 0.08, claspNode.z);

          updateRibbon(leftRibbonGeo, leftChain, -1);
          updateRibbon(rightRibbonGeo, rightChain, 1);

          renderer.render(scene, camera);
        };

        animate(performance.now());

        cleanupFns.push(() => {
          cancelAnimationFrame(rafId);
          renderer.dispose();
          cardGeo.dispose();
          edgeMat.dispose();
          frontMat.dispose();
          backMat.dispose();
          metalMat.dispose();
          collarGeo.dispose();
          ringGeo.dispose();
          hookGeo.dispose();
          leftRibbonGeo.dispose();
          rightRibbonGeo.dispose();
          strapMatL.dispose();
          strapMatR.dispose();
          frontTex.dispose();
          backTex.dispose();
          strapTexL.dispose();
          strapTexR.dispose();
        });
      } catch (err) {
        console.error(err);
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

  const handleExport = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadCardPng(data);
    } finally {
      setDownloading(false);
    }
  };

  if (!open) return null;

  const isHorizontal = data.orientation === "horizontal";
  const modalWidthClass = isHorizontal ? "max-w-2xl" : "max-w-lg";

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 p-4 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className={`relative w-full ${modalWidthClass} overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-medium text-zinc-100">
              3D Lanyard Preview
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => actionsRef.current?.impulse()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-50"
              title="Shake lanyard"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Shake</span>
            </button>
            <button
              type="button"
              onClick={() => actionsRef.current?.flip()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-50"
              title={isFlipped ? "Show Front" : "Show Back"}
            >
              {isFlipped ? (
                <>
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Front</span>
                </>
              ) : (
                <>
                  <RotateCw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Flip</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-50"
              aria-label="Close modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          ref={containerRef}
          className={`relative w-full ${
            isHorizontal ? "h-[440px] sm:h-[500px]" : "h-[480px] sm:h-[540px]"
          } bg-zinc-950/40 select-none`}
        >
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm">
              <div className="flex items-center gap-2.5 text-xs text-zinc-400">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-200" />
                <span>Initializing 3D viewport...</span>
              </div>
            </div>
          )}

          {webglError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950 p-6 text-center">
              <p className="text-sm font-medium text-rose-400">
                WebGL initialization failed.
              </p>
              <p className="mt-1 max-w-xs text-xs text-zinc-400">
                Hardware acceleration may be disabled or unavailable in your browser.
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-zinc-800 px-5 py-3.5 bg-zinc-950/30">
          <p className="text-xs text-zinc-500">
            Click &amp; drag card to swing. Use buttons to shake or flip.
          </p>
          <button
            type="button"
            onClick={handleExport}
            disabled={downloading}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-zinc-50 px-4 text-xs font-medium text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{downloading ? "Exporting..." : "Download PNG"}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
