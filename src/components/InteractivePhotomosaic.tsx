import {useCallback, useEffect, useRef, useState} from 'react';
import {
  Camera,
  CameraOff,
  Eye,
  EyeOff,
  Play,
  RotateCcw,
  Shuffle,
  Square,
} from 'lucide-react';
import type {SwimSite} from '../types/atlas';
import {
  buildPhotomosaic,
  GRID_COLS,
  GRID_ROWS,
  MOSAIC_TILE_COUNT,
  type BuiltMosaic,
  type MosaicTileAsset,
} from '../utils/photomosaicEngine';
import {SequenceVideoModal} from './SequenceVideoModal';
import {TileInspectorModal} from './TileInspectorModal';

interface InteractivePhotomosaicProps {
  cameraActive: boolean;
  onCameraActiveChange: (active: boolean) => void;
  realSites: SwimSite[];
  hasApiKey: boolean;
}

const SWAP_HINT = 'Every movement in front of your camera (or with your cursor) swaps photo positions across the entire screen.';

const CELL_SIZE = 50;
const CANVAS_W = GRID_COLS * CELL_SIZE; // 1600
const CANVAS_H = GRID_ROWS * CELL_SIZE; // 900
const RECORDING_DURATION_MS = 10_000;

export function InteractivePhotomosaic({
  cameraActive,
  onCameraActiveChange,
  realSites,
  hasApiKey,
}: InteractivePhotomosaicProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const motionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevFrameRef = useRef<Uint8ClampedArray | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mosaicRef = useRef<BuiltMosaic | null>(null);
  const slotMapRef = useRef<MosaicTileAsset[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState(1.25);
  const [showCameraPip, setShowCameraPip] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [displacedCount, setDisplacedCount] = useState(0);
  const [motionLevel, setMotionLevel] = useState(0);
  const [inspectedTile, setInspectedTile] = useState<MosaicTileAsset | null>(null);
  const [sessionPhase, setSessionPhase] = useState<'idle' | 'recording'>('idle');
  const [timeLeftMs, setTimeLeftMs] = useState(RECORDING_DURATION_MS);
  const [recordedCount, setRecordedCount] = useState(0);
  const [sequenceTiles, setSequenceTiles] = useState<MosaicTileAsset[] | null>(null);
  const [emptySequenceNotice, setEmptySequenceNotice] = useState<string | null>(null);
  const [hoveredInfo, setHoveredInfo] = useState<{
    label: string;
    source: string;
    displaced: boolean;
  } | null>(null);

  const sensitivityRef = useRef(sensitivity);
  sensitivityRef.current = sensitivity;
  const cameraActiveRef = useRef(cameraActive);
  cameraActiveRef.current = cameraActive;
  const showPipRef = useRef(showCameraPip);
  showPipRef.current = showCameraPip;

  const isRecordingRef = useRef(false);
  const recordingEndAtRef = useRef(0);
  const movedSequenceRef = useRef<MosaicTileAsset[]>([]);
  const recordedTileIdsRef = useRef<Set<number>>(new Set());

  const hoverCellRef = useRef<{col: number; row: number} | null>(null);
  const pointerRef = useRef<{
    active: boolean;
    x: number;
    y: number;
  }>({active: false, x: 0, y: 0});

  const lastSwapTimeRef = useRef<Float32Array>(new Float32Array(MOSAIC_TILE_COUNT));
  const motionFieldRef = useRef<Float32Array>(new Float32Array(MOSAIC_TILE_COUNT));

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);

    buildPhotomosaic()
      .then((built) => {
        if (cancelled) return;
        mosaicRef.current = built;
        slotMapRef.current = [...built.tiles];
        setIsLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadError('Could not load the aerial swimmer photo collection.');
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const mc = document.createElement('canvas');
    mc.width = GRID_COLS * 2;
    mc.height = GRID_ROWS * 2;
    motionCanvasRef.current = mc;
  }, []);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    prevFrameRef.current = null;
    motionFieldRef.current.fill(0);
    setMotionLevel(0);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!cameraActive) {
      stopCameraStream();
      return;
    }

    const startStream = async () => {
      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Your browser does not support camera access. You can swap photos with your mouse or touch.');
        onCameraActiveChange(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: {ideal: 640},
            height: {ideal: 360},
            facingMode: 'user',
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.muted = true;
          videoRef.current.playsInline = true;
          await videoRef.current.play();
        }
      } catch {
        if (!cancelled) {
          setCameraError('Camera permission was denied. You can still move and swap photos with your mouse or touch.');
          onCameraActiveChange(false);
        }
      }
    };

    void startStream();
    return () => {
      cancelled = true;
    };
  }, [cameraActive, onCameraActiveChange, stopCameraStream]);

  useEffect(() => {
    return () => stopCameraStream();
  }, [stopCameraStream]);

  const swapSlots = useCallback((idxA: number, idxB: number, flash = 1) => {
    if (idxA === idxB) return;
    const slots = slotMapRef.current;
    const tileA = slots[idxA];
    const tileB = slots[idxB];
    if (!tileA || !tileB) return;

    const colA = idxA % GRID_COLS;
    const rowA = Math.floor(idxA / GRID_COLS);
    const colB = idxB % GRID_COLS;
    const rowB = Math.floor(idxB / GRID_COLS);

    slots[idxA] = tileB;
    slots[idxB] = tileA;

    tileB.currCol = colA;
    tileB.currRow = rowA;
    tileB.swapFlash = Math.max(tileB.swapFlash, flash);

    tileA.currCol = colB;
    tileA.currRow = rowB;
    tileA.swapFlash = Math.max(tileA.swapFlash, flash);

    if (isRecordingRef.current) {
      const seen = recordedTileIdsRef.current;
      if (!seen.has(tileA.id)) {
        seen.add(tileA.id);
        movedSequenceRef.current.push(tileA);
      }
      if (!seen.has(tileB.id)) {
        seen.add(tileB.id);
        movedSequenceRef.current.push(tileB);
      }
    }
  }, []);

  const handleStartSession = useCallback(() => {
    setSequenceTiles(null);
    setEmptySequenceNotice(null);
    movedSequenceRef.current = [];
    recordedTileIdsRef.current.clear();
    setRecordedCount(0);
    setTimeLeftMs(RECORDING_DURATION_MS);
    recordingEndAtRef.current = performance.now() + RECORDING_DURATION_MS;
    isRecordingRef.current = true;
    setSessionPhase('recording');
    if (!cameraActiveRef.current) {
      onCameraActiveChange(true);
    }
  }, [onCameraActiveChange]);

  const handleCancelSession = useCallback(() => {
    isRecordingRef.current = false;
    setSessionPhase('idle');
    setTimeLeftMs(RECORDING_DURATION_MS);
  }, []);

  useEffect(() => {
    if (sessionPhase !== 'recording') return;

    const timer = window.setInterval(() => {
      const remaining = Math.max(0, recordingEndAtRef.current - performance.now());
      setTimeLeftMs(remaining);
      setRecordedCount(movedSequenceRef.current.length);

      if (remaining <= 0) {
        isRecordingRef.current = false;
        setSessionPhase('idle');
        const captured = [...movedSequenceRef.current];
        if (captured.length > 0) {
          setSequenceTiles(captured);
        } else {
          setEmptySequenceNotice(
            'No photos moved during the 10 seconds. Try moving in front of your camera or sweeping your cursor over the mosaic and press Start again.'
          );
        }
      }
    }, 50);

    return () => window.clearInterval(timer);
  }, [sessionPhase]);

  const handleResetGradient = useCallback(() => {
    const mosaic = mosaicRef.current;
    if (!mosaic) return;
    const nextSlots: MosaicTileAsset[] = new Array(MOSAIC_TILE_COUNT);
    for (const tile of mosaic.tiles) {
      tile.currCol = tile.homeCol;
      tile.currRow = tile.homeRow;
      tile.offsetX = 0;
      tile.offsetY = 0;
      tile.targetRotation = 0;
      tile.targetScale = 1;
      tile.swapFlash = 0.6;
      nextSlots[tile.homeRow * GRID_COLS + tile.homeCol] = tile;
    }
    slotMapRef.current = nextSlots;
    setDisplacedCount(0);
  }, []);

  const handleShuffleAll = useCallback(() => {
    const slots = slotMapRef.current;
    if (slots.length < MOSAIC_TILE_COUNT) return;
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      swapSlots(i, j, 0.9);
    }
  }, [swapSlots]);

  const getCanvasGridPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(0.999, (e.clientY - rect.top) / rect.height));
    return {
      nx,
      ny,
      col: Math.floor(nx * GRID_COLS),
      row: Math.floor(ny * GRID_ROWS),
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = getCanvasGridPos(e);
    if (!pos) return;
    hoverCellRef.current = {col: pos.col, row: pos.row};
    pointerRef.current = {
      active: true,
      x: pos.nx * GRID_COLS,
      y: pos.ny * GRID_ROWS,
    };

    const tile = slotMapRef.current[pos.row * GRID_COLS + pos.col];
    if (tile) {
      setHoveredInfo({
        label: tile.slotLabel,
        source: tile.sourceLabel,
        displaced: tile.currCol !== tile.homeCol || tile.currRow !== tile.homeRow,
      });
    }
  };

  const handlePointerLeave = () => {
    pointerRef.current.active = false;
    hoverCellRef.current = null;
    setHoveredInfo(null);
  };

  const handleCanvasClick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = getCanvasGridPos(e);
    if (!pos) return;
    const tile = slotMapRef.current[pos.row * GRID_COLS + pos.col];
    if (tile) {
      setInspectedTile(tile);
    }
  };

  // Main 60fps full-screen aerial mosaic rendering + webcam motion loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastStatsTime = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const mosaic = mosaicRef.current;
      const canvas = canvasRef.current;
      if (mosaic && canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const motionField = motionFieldRef.current;
          for (let i = 0; i < motionField.length; i++) {
            motionField[i] *= Math.pow(0.04, dt);
          }

          let totalFrameMotion = 0;
          const video = videoRef.current;
          const mc = motionCanvasRef.current;
          const sens = sensitivityRef.current;

          if (
            cameraActiveRef.current &&
            video &&
            mc &&
            video.readyState >= 2 &&
            streamRef.current
          ) {
            const mw = mc.width;
            const mh = mc.height;
            const mCtx = mc.getContext('2d', {willReadFrequently: true});
            if (mCtx) {
              const vw = video.videoWidth || 640;
              const vh = video.videoHeight || 360;
              const targetAspect = GRID_COLS / GRID_ROWS;
              const videoAspect = vw / vh;

              let sx = 0;
              let sy = 0;
              let sw = vw;
              let sh = vh;
              if (videoAspect > targetAspect) {
                sw = vh * targetAspect;
                sx = (vw - sw) * 0.5;
              } else {
                sh = vw / targetAspect;
                sy = (vh - sh) * 0.5;
              }

              mCtx.save();
              mCtx.scale(-1, 1);
              mCtx.drawImage(video, sx, sy, sw, sh, -mw, 0, mw, mh);
              mCtx.restore();

              const frame = mCtx.getImageData(0, 0, mw, mh).data;

              if (prevFrameRef.current) {
                const prev = prevFrameRef.current;

                for (let row = 0; row < GRID_ROWS; row++) {
                  for (let col = 0; col < GRID_COLS; col++) {
                    let diffSum = 0;
                    for (let dy = 0; dy < 2; dy++) {
                      for (let dx = 0; dx < 2; dx++) {
                        const px = col * 2 + dx;
                        const py = row * 2 + dy;
                        const i = (py * mw + px) * 4;
                        diffSum +=
                          Math.abs(frame[i] - prev[i]) +
                          Math.abs(frame[i + 1] - prev[i + 1]) +
                          Math.abs(frame[i + 2] - prev[i + 2]);
                      }
                    }
                    const energy = Math.min(1.5, Math.max(0, ((diffSum / 4 - 32) / 110) * sens));
                    const idx = row * GRID_COLS + col;
                    if (energy > motionField[idx]) {
                      motionField[idx] = energy;
                    }
                    totalFrameMotion += energy;
                  }
                }
              }

              prevFrameRef.current = new Uint8ClampedArray(frame);

              // External mirrored camera preview
              const pip = previewCanvasRef.current;
              if (pip && showPipRef.current) {
                const pCtx = pip.getContext('2d');
                if (pCtx) {
                  pCtx.save();
                  pCtx.scale(-1, 1);
                  pCtx.drawImage(video, sx, sy, sw, sh, -pip.width, 0, pip.width, pip.height);
                  pCtx.restore();

                  pCtx.fillStyle = 'rgba(5, 7, 10, 0.32)';
                  pCtx.fillRect(0, 0, pip.width, pip.height);

                  const cw = pip.width / GRID_COLS;
                  const ch = pip.height / GRID_ROWS;
                  for (let row = 0; row < GRID_ROWS; row++) {
                    for (let col = 0; col < GRID_COLS; col++) {
                      const e = motionField[row * GRID_COLS + col];
                      if (e > 0.14) {
                        pCtx.fillStyle = `rgba(34, 211, 238, ${Math.min(0.75, e * 0.65)})`;
                        pCtx.fillRect(col * cw, row * ch, cw, ch);
                      }
                    }
                  }
                }
              }
            }
          }

          // Smooth pointer / touch interaction
          if (pointerRef.current.active) {
            const px = pointerRef.current.x;
            const py = pointerRef.current.y;
            for (let row = 0; row < GRID_ROWS; row++) {
              for (let col = 0; col < GRID_COLS; col++) {
                const dist = Math.hypot(col + 0.5 - px, row + 0.5 - py);
                if (dist < 2.6) {
                  const idx = row * GRID_COLS + col;
                  const energy = Math.min(1.2, ((2.6 - dist) / 2.6) * 0.92 * sens);
                  motionField[idx] = Math.max(motionField[idx], energy);
                  totalFrameMotion += energy * 0.25;
                }
              }
            }
          }

          const swapTimers = lastSwapTimeRef.current;

          const swapThreshold = isRecordingRef.current ? 0.42 : 0.46;
          const swapCooldownMs = isRecordingRef.current ? 1100 : 1350;

          for (let idx = 0; idx < motionField.length; idx++) {
            const e = motionField[idx];
            if (e > swapThreshold && now - swapTimers[idx] > swapCooldownMs) {
              swapTimers[idx] = now;
              const col = idx % GRID_COLS;
              const row = Math.floor(idx / GRID_COLS);
              const radius = Math.min(7, Math.max(1, Math.round(e * 4)));
              const dCol = Math.round((Math.random() - 0.5) * 2 * radius);
              const dRow = Math.round((Math.random() - 0.5) * 2 * radius);
              const targetCol = Math.max(0, Math.min(GRID_COLS - 1, col + dCol));
              const targetRow = Math.max(0, Math.min(GRID_ROWS - 1, row + dRow));
              const targetIdx = targetRow * GRID_COLS + targetCol;
              if (targetIdx !== idx) {
                swapTimers[targetIdx] = now;
                swapSlots(idx, targetIdx, Math.min(1, e * 0.78));
              }
            }
          }

          ctx.fillStyle = '#05070A';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

          // Render all 576 pure aerial swimmer photos edge-to-edge (zero background image behind!)
          const lerpPos = Math.min(1, dt * 1.45);
          const decayOffset = Math.pow(0.06, dt);

          for (let i = 0; i < mosaic.tiles.length; i++) {
            const tile = mosaic.tiles[i];
            tile.x += (tile.currCol - tile.x) * lerpPos;
            tile.y += (tile.currRow - tile.y) * lerpPos;
            tile.offsetX *= decayOffset;
            tile.offsetY *= decayOffset;
            tile.rotation += (tile.targetRotation - tile.rotation) * Math.min(1, dt * 3);
            tile.targetRotation *= Math.pow(0.18, dt);
            tile.scale += (tile.targetScale - tile.scale) * Math.min(1, dt * 3);
            tile.targetScale += (1 - tile.targetScale) * Math.min(1, dt * 3);
            tile.swapFlash = Math.max(0, tile.swapFlash - dt * 0.65);

            const drawX = (tile.x + tile.offsetX + 0.5) * CELL_SIZE;
            const drawY = (tile.y + tile.offsetY + 0.5) * CELL_SIZE;
            const tileSize = CELL_SIZE - 1.25;

            ctx.save();
            ctx.translate(drawX, drawY);
            if (Math.abs(tile.rotation) > 0.002) {
              ctx.rotate(tile.rotation);
            }
            if (Math.abs(tile.scale - 1) > 0.002) {
              ctx.scale(tile.scale, tile.scale);
            }

            ctx.drawImage(tile.canvas, -tileSize / 2, -tileSize / 2, tileSize, tileSize);

            if (tile.swapFlash > 0.04) {
              ctx.strokeStyle = `rgba(34, 211, 238, ${tile.swapFlash * 0.8})`;
              ctx.lineWidth = 2;
              ctx.strokeRect(-tileSize / 2, -tileSize / 2, tileSize, tileSize);
            }

            ctx.restore();
          }

          if (hoverCellRef.current) {
            const {col, row} = hoverCellRef.current;
            ctx.save();
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.95)';
            ctx.lineWidth = 2.5;
            ctx.strokeRect(
              col * CELL_SIZE + 1,
              row * CELL_SIZE + 1,
              CELL_SIZE - 2,
              CELL_SIZE - 2
            );
            ctx.restore();
          }

          if (now - lastStatsTime > 200) {
            lastStatsTime = now;
            let moved = 0;
            for (const t of mosaic.tiles) {
              if (t.currCol !== t.homeCol || t.currRow !== t.homeRow) moved++;
            }
            setDisplacedCount(moved);
            setMotionLevel(Math.min(100, Math.round((totalFrameMotion / 62) * 100)));
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [swapSlots]);

  const linkedSiteForModal =
    inspectedTile && realSites.length > 0
      ? realSites[inspectedTile.id % realSites.length]
      : null;

  return (
    <main className="w-full pb-8">
      {/* Subtle full-width exhibition header bar above the mosaic */}
      <div className="w-full border-b border-white/[0.06] bg-[#05070A] px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-[1920px] flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-[#94A3B8]">
          <p className="text-[#CBD5E1]">{SWAP_HINT}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              <span className="font-mono-tabular text-[#F0F4F8]">{MOSAIC_TILE_COUNT}</span> aerial photos
            </span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span>
              <span className="font-mono-tabular text-cyan-300">{displacedCount}</span> swapped
            </span>
            {cameraActive && (
              <>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span>
                  Motion: <span className="font-mono-tabular text-cyan-300">{motionLevel}%</span>
                </span>
              </>
            )}
            {sessionPhase === 'recording' && (
              <>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span className="text-cyan-200">
                  <span className="font-mono-tabular font-semibold">{(timeLeftMs / 1000).toFixed(1)}</span>s left
                </span>
                <span aria-hidden="true" className="text-white/20">·</span>
                <span className="text-cyan-200">
                  <span className="font-mono-tabular font-semibold">{recordedCount}</span> captured
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {cameraError && (
        <div className="mx-4 mt-3 rounded-lg border border-amber-400/25 bg-amber-950/30 px-4 py-2.5 text-xs text-amber-100 sm:mx-6">
          {cameraError}
        </div>
      )}

      {emptySequenceNotice && (
        <div className="mx-4 mt-3 flex items-center justify-between gap-4 rounded-lg border border-amber-400/25 bg-amber-950/30 px-4 py-2.5 text-xs text-amber-100 sm:mx-6">
          <span>{emptySequenceNotice}</span>
          <button
            type="button"
            onClick={() => setEmptySequenceNotice(null)}
            className="shrink-0 text-amber-200/80 underline-offset-2 hover:text-amber-100 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Full-bleed widescreen mosaic wall — fills the entire viewport width edge-to-edge */}
      <section className="relative w-full bg-[#05070A]">
        <div className="relative w-full overflow-hidden">
          {isLoading && (
            <div className="flex aspect-[16/9] w-full items-center justify-center bg-[#070C12] text-sm text-[#94A3B8]">
              Assembling 576 aerial swimmer photographs across the screen...
            </div>
          )}

          {loadError && !isLoading && (
            <div className="flex aspect-[16/9] w-full items-center justify-center p-8 text-center text-sm text-amber-200">
              {loadError}
            </div>
          )}

          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            onClick={handleCanvasClick}
            className={`block w-full h-auto cursor-pointer touch-none transition-opacity duration-500 ${
              isLoading ? 'opacity-0 absolute inset-0' : 'opacity-100'
            }`}
            aria-label="Full-screen interactive mosaic of 576 aerial swimmer photographs"
          />

          {/* Hidden raw video element for local camera tracking */}
          <video
            ref={videoRef}
            className="pointer-events-none absolute h-px w-px opacity-0"
            muted
            playsInline
          />
        </div>
      </section>

      {/* External bottom dock — controls + Viewer Camera Window COMPLETELY OUTSIDE the mosaic */}
      <section className="mx-auto mt-4 max-w-[1920px] px-4 sm:px-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          {/* Controls bar */}
          <div className="flex flex-1 flex-col gap-4 rounded-xl border border-[var(--border)] bg-[#0A0F16] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Active function label */}
              <div className="text-sm font-medium text-cyan-200">
                Position Swap
              </div>

              {/* Quick actions */}
              <div className="flex flex-wrap items-center gap-2">
                {sessionPhase === 'recording' ? (
                  <button
                    type="button"
                    onClick={handleCancelSession}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-500/20 px-4 py-1.5 text-xs font-semibold text-rose-100 whitespace-nowrap shrink-0 transition-colors hover:bg-rose-500/30"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Stop (<span className="font-mono-tabular">{(timeLeftMs / 1000).toFixed(1)}s</span>)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartSession}
                    disabled={isLoading}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-4 py-1.5 text-xs font-bold text-[#041016] whitespace-nowrap shrink-0 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Start
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleShuffleAll}
                  disabled={sessionPhase === 'recording'}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#E2E8F0] whitespace-nowrap shrink-0 transition-colors hover:border-cyan-400/50 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                  Shuffle All
                </button>

                <button
                  type="button"
                  onClick={handleResetGradient}
                  disabled={sessionPhase === 'recording'}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#E2E8F0] whitespace-nowrap shrink-0 transition-colors hover:border-cyan-400/50 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Sort by Color
                </button>

                {cameraActive && (
                  <button
                    type="button"
                    onClick={() => setShowCameraPip((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-[#E2E8F0] whitespace-nowrap shrink-0 transition-colors hover:bg-white/10"
                    aria-label={showCameraPip ? 'Hide camera preview' : 'Show camera preview'}
                  >
                    {showCameraPip ? (
                      <Eye className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onCameraActiveChange(!cameraActive)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    cameraActive
                      ? 'border border-cyan-400/50 bg-cyan-400/15 text-cyan-200 hover:bg-cyan-400/25'
                      : 'border border-white/20 bg-white/5 text-[#E2E8F0] hover:border-cyan-400/50 hover:text-cyan-100'
                  }`}
                >
                  {cameraActive ? (
                    <>
                      <CameraOff className="h-3.5 w-3.5" aria-hidden="true" />
                      Turn Off Camera
                    </>
                  ) : (
                    <>
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      Enable Camera
                    </>
                  )}
                </button>
              </div>
            </div>

            {sessionPhase === 'recording' && (
              <div className="flex flex-col gap-2 rounded-lg border border-cyan-400/30 bg-cyan-950/25 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-cyan-100">
                  <span>Move in front of the camera — after 10 seconds a video is generated (0.2s per photo)</span>
                  <span className="font-mono-tabular text-cyan-300">
                    {(timeLeftMs / 1000).toFixed(1)}s · {recordedCount} photos
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full bg-cyan-400 transition-[width] duration-75 ease-linear"
                    style={{
                      width: `${Math.max(0, Math.min(100, ((RECORDING_DURATION_MS - timeLeftMs) / RECORDING_DURATION_MS) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-col gap-3 border-t border-white/10 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex flex-1 max-w-md flex-col gap-1.5 text-xs text-[#94A3B8]">
                <span className="flex items-center justify-between">
                  <span>Camera motion sensitivity</span>
                  <span className="font-mono-tabular text-[#E2E8F0]">
                    ×{sensitivity.toFixed(2)}
                  </span>
                </span>
                <input
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.05}
                  value={sensitivity}
                  onChange={(e) => setSensitivity(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-white/10 accent-cyan-400"
                />
              </label>

              {hoveredInfo && (
                <div className="text-xs text-[#CBD5E1]">
                  <span className="font-mono-tabular text-cyan-300">#{hoveredInfo.label}</span>
                  <span className="mx-1.5 text-white/25" aria-hidden="true">·</span>
                  <span>{hoveredInfo.source}</span>
                  {hoveredInfo.displaced && (
                    <>
                      <span className="mx-1.5 text-white/25" aria-hidden="true">·</span>
                      <span className="text-cyan-200">Swapped</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Dedicated External Viewer Camera Window — completely outside the mosaic wall */}
          {cameraActive && showCameraPip && (
            <aside
              aria-label="Viewer camera window"
              className="w-full shrink-0 overflow-hidden rounded-xl border border-cyan-400/35 bg-[#0A0F16] p-3 shadow-xl lg:w-[280px]"
            >
              <div className="mb-2 flex items-center justify-between text-[11px] text-[#94A3B8]">
                <span className="font-medium text-cyan-200">Viewer Camera</span>
                <span className="font-mono-tabular text-[#E2E8F0]">{motionLevel}%</span>
              </div>
              <div className="overflow-hidden rounded-lg border border-white/10 bg-[#05070A]">
                <canvas
                  ref={previewCanvasRef}
                  width={256}
                  height={144}
                  className="block aspect-video w-full"
                />
              </div>
            </aside>
          )}
        </div>
      </section>

      {inspectedTile && (
        <TileInspectorModal
          tile={inspectedTile}
          linkedSite={linkedSiteForModal}
          hasApiKey={hasApiKey}
          onClose={() => setInspectedTile(null)}
        />
      )}

      {sequenceTiles && (
        <SequenceVideoModal
          tiles={sequenceTiles}
          onClose={() => setSequenceTiles(null)}
          onStartAgain={handleStartSession}
        />
      )}
    </main>
  );
}
