import {useEffect, useRef, useState} from 'react';
import {Download, Pause, Play, RotateCcw, X} from 'lucide-react';
import type {MosaicTileAsset} from '../utils/photomosaicEngine';

interface SequenceVideoModalProps {
  tiles: MosaicTileAsset[];
  onClose: () => void;
  onStartAgain: () => void;
}

const FRAME_DURATION_MS = 200; // Exactly 0.2 seconds per photo
const EXPORT_SIZE = 720;

export function SequenceVideoModal({
  tiles,
  onClose,
  onStartAgain,
}: SequenceVideoModalProps) {
  const playerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [frameIndex, setFrameIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [exportState, setExportState] = useState<'encoding' | 'ready' | 'unsupported'>('encoding');
  const [exportProgress, setExportProgress] = useState(0);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoExtension, setVideoExtension] = useState<'webm' | 'mp4'>('webm');
  const [useNativeVideo, setUseNativeVideo] = useState(false);

  const totalDurationSec = (tiles.length * FRAME_DURATION_MS) / 1000;

  // Draw crisp frame onto live playback canvas
  useEffect(() => {
    const canvas = playerCanvasRef.current;
    const tile = tiles[frameIndex];
    if (!canvas || !tile) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#05070A';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(tile.canvas, 0, 0, canvas.width, canvas.height);
  }, [frameIndex, tiles]);

  // Exact 0.2s (200ms) looping frame playback
  useEffect(() => {
    if (!isPlaying || tiles.length === 0 || useNativeVideo) return;
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % tiles.length);
    }, FRAME_DURATION_MS);
    return () => window.clearInterval(timer);
  }, [isPlaying, tiles.length, useNativeVideo]);

  // Generate real downloadable video (0.2s per photo in exact chronological order)
  useEffect(() => {
    if (tiles.length === 0) return;

    let cancelled = false;
    let createdUrl: string | null = null;

    const recordVideo = async () => {
      if (typeof MediaRecorder === 'undefined') {
        setExportState('unsupported');
        return;
      }

      const offscreen = document.createElement('canvas');
      offscreen.width = EXPORT_SIZE;
      offscreen.height = EXPORT_SIZE;
      const ctx = offscreen.getContext('2d');
      if (!ctx || typeof offscreen.captureStream !== 'function') {
        setExportState('unsupported');
        return;
      }

      const candidates = [
        {mime: 'video/webm;codecs=vp9', ext: 'webm' as const},
        {mime: 'video/webm;codecs=vp8', ext: 'webm' as const},
        {mime: 'video/webm', ext: 'webm' as const},
        {mime: 'video/mp4', ext: 'mp4' as const},
      ];
      const chosen = candidates.find((c) => MediaRecorder.isTypeSupported(c.mime));

      if (!chosen) {
        setExportState('unsupported');
        return;
      }

      try {
        const stream = offscreen.captureStream(30);
        const recorder = new MediaRecorder(stream, {
          mimeType: chosen.mime,
          videoBitsPerSecond: 3_000_000,
        });
        const chunks: BlobPart[] = [];

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        const stoppedPromise = new Promise<Blob>((resolve) => {
          recorder.onstop = () => {
            resolve(new Blob(chunks, {type: chosen.mime}));
          };
        });

        recorder.start();

        for (let i = 0; i < tiles.length; i++) {
          if (cancelled) {
            try {
              recorder.stop();
            } catch {
              // ignore
            }
            return;
          }

          ctx.fillStyle = '#05070A';
          ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
          ctx.drawImage(tiles[i].canvas, 0, 0, EXPORT_SIZE, EXPORT_SIZE);

          setExportProgress(Math.round(((i + 1) / tiles.length) * 100));

          await new Promise<void>((resolve) => window.setTimeout(resolve, FRAME_DURATION_MS));
        }

        recorder.stop();
        const blob = await stoppedPromise;
        if (cancelled) return;

        createdUrl = URL.createObjectURL(blob);
        setVideoExtension(chosen.ext);
        setVideoUrl(createdUrl);
        setExportState('ready');
      } catch {
        if (!cancelled) {
          setExportState('unsupported');
        }
      }
    };

    void recordVideo();

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [tiles]);

  const currentTile = tiles[frameIndex] ?? tiles[0];

  const handleDownload = () => {
    if (!videoUrl) return;
    const a = document.createElement('a');
    a.href = videoUrl;
    a.download = `deep-water-sequence.${videoExtension}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Sequence Video"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0A0F16] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#94A3B8]">
            <span className="font-display text-lg font-medium text-[#F0F4F8]">
              Your Motion Sequence
            </span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span>
              <span className="font-mono-tabular text-cyan-300">{tiles.length}</span> photos
            </span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span>0.2s per photo</span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span className="font-mono-tabular">{totalDurationSec.toFixed(1)}s</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close video"
            className="rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Clean unobstructed video frame */}
        <div className="relative mx-auto aspect-square w-full max-w-[520px] bg-[#05070A]">
          {useNativeVideo && videoUrl ? (
            <video
              src={videoUrl}
              controls
              autoPlay
              loop
              playsInline
              className="h-full w-full object-contain bg-[#05070A]"
            />
          ) : (
            <canvas
              ref={playerCanvasRef}
              width={EXPORT_SIZE}
              height={EXPORT_SIZE}
              className="block h-full w-full"
            />
          )}
        </div>

        {/* Controls & export strip strictly outside the video image */}
        <div className="flex flex-col gap-3 border-t border-white/10 bg-[#070B11] px-5 py-4">
          {!useNativeVideo && currentTile && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                <span>
                  Frame{' '}
                  <span className="font-mono-tabular text-[#F0F4F8]">
                    {frameIndex + 1}/{tiles.length}
                  </span>
                  <span className="mx-1.5 text-white/25" aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-cyan-300">#{currentTile.slotLabel}</span>
                  <span className="mx-1.5 text-white/25" aria-hidden="true">·</span>
                  <span>{currentTile.sourceLabel}</span>
                </span>
                <span className="font-mono-tabular">
                  {((frameIndex + 1) * 0.2).toFixed(1)}s
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0, tiles.length - 1)}
                step={1}
                value={frameIndex}
                onChange={(e) => {
                  setIsPlaying(false);
                  setFrameIndex(Number(e.target.value));
                }}
                aria-label="Scrub video frame"
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-white/10 accent-cyan-400"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <div className="flex items-center gap-2">
              {!useNativeVideo && (
                <>
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#F0F4F8] transition-colors hover:bg-white/10"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        Play
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFrameIndex(0);
                      setIsPlaying(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:bg-white/10"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Restart
                  </button>
                </>
              )}

              {exportState === 'ready' && videoUrl && (
                <button
                  type="button"
                  onClick={() => setUseNativeVideo((v) => !v)}
                  className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-white/10"
                >
                  {useNativeVideo ? 'Frame View' : 'Video Player'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {exportState === 'encoding' && (
                <span className="text-xs text-cyan-200 font-mono-tabular">
                  Encoding video... {exportProgress}%
                </span>
              )}

              {exportState === 'ready' && videoUrl && (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/50 bg-cyan-400/15 px-3.5 py-1.5 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-400/25"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Download Video ({videoExtension.toUpperCase()})
                </button>
              )}

              {exportState === 'unsupported' && (
                <span className="text-xs text-[#94A3B8]">
                  Playback available in browser
                </span>
              )}

              <button
                type="button"
                onClick={onStartAgain}
                className="rounded-lg bg-cyan-400 px-3.5 py-1.5 text-xs font-semibold text-[#041016] transition-colors hover:bg-cyan-300"
              >
                Start Again
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
