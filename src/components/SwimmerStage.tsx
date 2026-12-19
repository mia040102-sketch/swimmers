import {useCallback, useEffect, useRef, useState} from 'react';
import {Map as GoogleMap} from '@vis.gl/react-google-maps';
import {
  Camera,
  CameraOff,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {WATER_TYPE_LABELS} from '../data/discoveryQueries';
import {CameraHandTracker} from '../services/handTracker';
import type {CameraTrackingMode, StrokeStyle, SwimSite} from '../types/atlas';
import {WaterAudioEngine} from '../utils/audioEngine';
import {formatCoords} from '../utils/waterSpectrum';

interface SwimmerStageProps {
  site: SwimSite;
  autoStartCamera: boolean;
  hasApiKey: boolean;
  onClose: () => void;
  onNavigatePrev: () => void;
  onNavigateNext: () => void;
}

interface Ripple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  lineWidth: number;
}

interface SplashParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  decay: number;
}

const STROKE_STYLE_LABELS: Record<StrokeStyle, string> = {
  glide: 'Calm Glide',
  freestyle: 'Freestyle',
  breaststroke: 'Breaststroke',
};

const TRACKING_MODE_LABELS: Record<CameraTrackingMode, string> = {
  idle: 'Camera Off',
  requesting: 'Requesting camera access...',
  'active-landmarks': 'Hand tracking active',
  'active-motion': 'Motion tracking active',
  'pointer-fallback': 'Mouse / touch control',
  denied: 'No camera access — drag to swim',
};

export function SwimmerStage({
  site,
  autoStartCamera,
  hasApiKey,
  onClose,
  onNavigatePrev,
  onNavigateNext,
}: SwimmerStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackerRef = useRef<CameraHandTracker | null>(null);
  const audioRef = useRef<WaterAudioEngine | null>(null);
  const prevSiteIndexRef = useRef<number>(site.index);

  const [trackingMode, setTrackingMode] = useState<CameraTrackingMode>('idle');
  const [showPreview, setShowPreview] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<number>(Math.max(18, Math.min(21, site.recommendedZoom)));
  const [liveHud, setLiveHud] = useState<{
    style: StrokeStyle;
    cadence: number;
    energyL: number;
    energyR: number;
  }>({
    style: 'glide',
    cadence: 0,
    energyL: 0,
    energyR: 0,
  });

  // Live hand overlay indicator positions (mirrored normalized 0..1)
  const [handDots, setHandDots] = useState<{
    left: {x: number; y: number} | null;
    right: {x: number; y: number} | null;
  }>({left: null, right: null});

  // Physics state kept inside refs for zero-overhead 60fps animation.
  const swimmerRef = useRef({
    x: 0.5, // normalized 0..1
    y: 0.55,
    heading: -Math.PI / 2, // swimming upwards initially
    speed: 0.015,
    armPhaseL: 0,
    armPhaseR: Math.PI,
    kickPhase: 0,
    style: 'glide' as StrokeStyle,
    lastEdgeTransition: 0,
  });

  const pointerStrokeRef = useRef({
    down: false,
    x: 0,
    y: 0,
    energy: 0,
    steer: 0,
    lastMoveAt: 0,
  });

  const ripplesRef = useRef<Ripple[]>([]);
  const particlesRef = useRef<SplashParticle[]>([]);
  const onNavigateNextRef = useRef(onNavigateNext);
  onNavigateNextRef.current = onNavigateNext;

  // Reset swimmer toward center gently when jumping to a new swimming site.
  useEffect(() => {
    if (prevSiteIndexRef.current !== site.index) {
      prevSiteIndexRef.current = site.index;
      swimmerRef.current.x = 0.5;
      swimmerRef.current.y = 0.62;
      swimmerRef.current.speed = 0.025;
      ripplesRef.current = [];
      particlesRef.current = [];
      setZoomLevel(Math.max(18, Math.min(21, site.recommendedZoom)));
    }
  }, [site.index, site.recommendedZoom]);

  const stopCamera = useCallback(() => {
    trackerRef.current?.stop();
    setTrackingMode('idle');
    setHandDots({left: null, right: null});
  }, []);

  const startCamera = useCallback(async () => {
    if (!videoRef.current) return;
    if (!trackerRef.current) {
      trackerRef.current = new CameraHandTracker();
    }
    setTrackingMode('requesting');
    const resultMode = await trackerRef.current.start(videoRef.current);
    setTrackingMode(resultMode);
  }, []);

  useEffect(() => {
    audioRef.current = new WaterAudioEngine();
    if (autoStartCamera) {
      void startCamera();
    }
    return () => {
      trackerRef.current?.stop();
      trackerRef.current = null;
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, [autoStartCamera, startCamera]);

  const toggleAudio = useCallback(() => {
    const engine = audioRef.current;
    if (!engine) return;
    if (audioEnabled) {
      engine.disable();
      setAudioEnabled(false);
    } else {
      engine.enable();
      setAudioEnabled(true);
    }
  }, [audioEnabled]);

  // Pointer / touch stroke handlers so swimming always works even without a camera.
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointerStrokeRef.current.down = true;
    pointerStrokeRef.current.x = e.clientX;
    pointerStrokeRef.current.y = e.clientY;
    pointerStrokeRef.current.lastMoveAt = performance.now();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointerStrokeRef.current.down) return;
    const now = performance.now();
    const dx = e.clientX - pointerStrokeRef.current.x;
    const dy = e.clientY - pointerStrokeRef.current.y;
    const dist = Math.hypot(dx, dy);
    pointerStrokeRef.current.x = e.clientX;
    pointerStrokeRef.current.y = e.clientY;
    pointerStrokeRef.current.lastMoveAt = now;

    if (dist > 3) {
      pointerStrokeRef.current.energy = Math.min(1, pointerStrokeRef.current.energy + dist * 0.015);
      const targetAngle = Math.atan2(dy, dx);
      let diff = targetAngle - swimmerRef.current.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      pointerStrokeRef.current.steer = Math.max(-1, Math.min(1, diff * 1.4));
    }
  };

  const handlePointerUp = () => {
    pointerStrokeRef.current.down = false;
  };

  // Main 60fps Aerial Swimmer & Water Ripple Animation Loop.
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastHudUpdate = 0;
    let ambientRippleTimer = 0;

    const resize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }
    };

    const spawnRipple = (x: number, y: number, maxRadius: number, alpha = 0.55, lineWidth = 1.6) => {
      if (ripplesRef.current.length > 90) ripplesRef.current.shift();
      ripplesRef.current.push({x, y, radius: 6, maxRadius, alpha, lineWidth});
    };

    const spawnSplash = (x: number, y: number, dirX: number, dirY: number, intensity: number) => {
      const count = Math.ceil(2 + intensity * 4);
      for (let i = 0; i < count; i++) {
        if (particlesRef.current.length > 140) particlesRef.current.shift();
        const spread = (Math.random() - 0.5) * 1.8;
        const speed = (0.4 + Math.random() * 1.3) * (1 + intensity);
        particlesRef.current.push({
          x: x + (Math.random() - 0.5) * 12,
          y: y + (Math.random() - 0.5) * 12,
          vx: (dirX * 0.4 + Math.cos(spread) * 0.6) * speed * (Math.random() > 0.5 ? 1 : -1),
          vy: (dirY * 0.4 + Math.sin(spread) * 0.6) * speed,
          radius: 1.5 + Math.random() * 2.8,
          alpha: 0.5 + Math.random() * 0.4,
          decay: 0.015 + Math.random() * 0.018,
        });
      }
    };

    const drawSwimmer = (
      ctx: CanvasRenderingContext2D,
      px: number,
      py: number,
      heading: number,
      armPhaseL: number,
      armPhaseR: number,
      kickPhase: number,
      style: StrokeStyle,
      scale: number
    ) => {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(heading + Math.PI / 2); // local -Y is forward direction
      ctx.scale(scale, scale);

      // Soft underwater depth shadow
      ctx.save();
      ctx.translate(6, 9);
      ctx.fillStyle = 'rgba(2, 12, 24, 0.42)';
      ctx.beginPath();
      ctx.ellipse(0, 4, 11, 24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const skin = '#E8C5B0';
      const skinShade = '#C99F88';
      const suit = '#0C1F33';
      const cap = '#22D3EE';

      // Legs (flutter kick or breaststroke frog kick)
      const kickL = Math.sin(kickPhase) * 6;
      const kickR = Math.sin(kickPhase + (style === 'breaststroke' ? 0 : Math.PI)) * 6;
      const legSpread = style === 'breaststroke' ? Math.max(0, Math.sin(armPhaseL)) * 10 + 4 : 5;

      const drawLeg = (side: -1 | 1, kickOffset: number) => {
        ctx.strokeStyle = skinShade;
        ctx.lineWidth = 5.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(side * 4.5, 16);
        ctx.quadraticCurveTo(
          side * (legSpread + 2),
          28 + kickOffset * 0.4,
          side * (legSpread - 1),
          42 + kickOffset * 0.35
        );
        ctx.stroke();

        // White foam trail around feet
        ctx.strokeStyle = 'rgba(224, 247, 255, 0.42)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(side * (legSpread - 1), 40 + kickOffset * 0.3);
        ctx.lineTo(side * (legSpread - 1) + (Math.random() - 0.5) * 4, 51);
        ctx.stroke();
      };

      drawLeg(-1, kickL);
      drawLeg(1, kickR);

      // Arms
      const drawArm = (side: -1 | 1, phase: number) => {
        let elbowX: number;
        let elbowY: number;
        let handX: number;
        let handY: number;

        if (style === 'breaststroke') {
          const sweep = Math.sin(phase);
          elbowX = side * (16 + Math.max(0, sweep) * 14);
          elbowY = -4 + sweep * 8;
          handX = side * (11 + Math.max(0, sweep) * 20);
          handY = -20 + sweep * 14;
        } else {
          const reach = Math.cos(phase); // +1 forward, -1 back
          const out = Math.sin(phase);
          elbowX = side * (14 + Math.abs(out) * 8);
          elbowY = -6 - reach * 12;
          handX = side * (9 + Math.abs(out) * 11);
          handY = -12 - reach * 23;
        }

        ctx.strokeStyle = Math.sin(phase) > 0 ? skin : skinShade;
        ctx.lineWidth = 4.6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(side * 10, -8);
        ctx.lineTo(elbowX, elbowY);
        ctx.lineTo(handX, handY);
        ctx.stroke();

        // Hand wake glint
        ctx.fillStyle = 'rgba(224, 247, 255, 0.65)';
        ctx.beginPath();
        ctx.arc(handX, handY, 2.8, 0, Math.PI * 2);
        ctx.fill();
      };

      drawArm(-1, armPhaseL);
      drawArm(1, armPhaseR);

      // Torso (shoulders wider than hips)
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.moveTo(-11, -10);
      ctx.quadraticCurveTo(0, -14, 11, -10);
      ctx.lineTo(7, 17);
      ctx.quadraticCurveTo(0, 21, -7, 17);
      ctx.closePath();
      ctx.fill();

      // Swimsuit silhouette
      ctx.fillStyle = suit;
      ctx.beginPath();
      ctx.moveTo(-8.5, -2);
      ctx.lineTo(8.5, -2);
      ctx.lineTo(7, 17);
      ctx.quadraticCurveTo(0, 21, -7, 17);
      ctx.closePath();
      ctx.fill();

      // Shoulders highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.beginPath();
      ctx.ellipse(-4, -9, 4.5, 2.4, -0.25, 0, Math.PI * 2);
      ctx.fill();

      // Head with luminous turquoise swim cap
      ctx.fillStyle = cap;
      ctx.beginPath();
      ctx.ellipse(0, -18, 6.2, 7.6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Goggles strap glint
      ctx.strokeStyle = '#082F49';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, -19, 5.4, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();

      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const canvas = canvasRef.current;
      if (canvas) {
        resize();
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const w = canvas.width / dpr;
          const h = canvas.height / dpr;

          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, w, h);

          // Sample camera tracker if running
          const tracker = trackerRef.current;
          const cameraActive =
            tracker &&
            (tracker.getMode() === 'active-landmarks' || tracker.getMode() === 'active-motion');

          let driveEnergy = 0;
          let steerInput = 0;
          let style: StrokeStyle = 'glide';
          let energyL = 0;
          let energyR = 0;
          let cadenceSpm = 0;
          let strokeImpulse = 0;

          if (cameraActive && tracker) {
            const sig = tracker.sample(now);
            energyL = sig.energyLeft;
            energyR = sig.energyRight;
            driveEnergy = Math.max(energyL, energyR, (energyL + energyR) * 0.65);
            steerInput = sig.steering;
            style = sig.strokeStyle;
            cadenceSpm = sig.cadenceSpm;
            strokeImpulse = sig.strokeImpulse;

            if (tracker.getMode() !== trackingMode) {
              setTrackingMode(tracker.getMode());
            }

            if (now - lastHudUpdate > 120) {
              setHandDots({
                left: sig.leftHand ? {x: sig.leftHand.x, y: sig.leftHand.y} : null,
                right: sig.rightHand ? {x: sig.rightHand.x, y: sig.rightHand.y} : null,
              });
            }
          } else {
            // Decay pointer stroke energy smoothly
            pointerStrokeRef.current.energy *= Math.pow(0.28, dt);
            driveEnergy = pointerStrokeRef.current.energy;
            steerInput = pointerStrokeRef.current.steer;
            pointerStrokeRef.current.steer *= Math.pow(0.15, dt);
            style = driveEnergy > 0.14 ? 'freestyle' : 'glide';
            energyL = driveEnergy;
            energyR = driveEnergy;
            strokeImpulse = driveEnergy > 0.35 ? driveEnergy : 0;
            cadenceSpm = Math.round(driveEnergy * 68);
          }

          const sw = swimmerRef.current;
          sw.style = style;

          // Smooth heading & velocity integration
          sw.heading += steerInput * 1.85 * dt;
          const targetSpeed = 0.014 + driveEnergy * 0.175;
          sw.speed = sw.speed + (targetSpeed - sw.speed) * Math.min(1, dt * 4.5);

          const vx = Math.cos(sw.heading) * sw.speed;
          const vy = Math.sin(sw.heading) * sw.speed;

          sw.x += vx * dt;
          sw.y += vy * dt;

          // If swimming gently out of view, glide across to next site or wrap smoothly.
          if (sw.x < -0.06 || sw.x > 1.06 || sw.y < -0.08 || sw.y > 1.08) {
            if (now - sw.lastEdgeTransition > 3500 && driveEnergy > 0.28) {
              sw.lastEdgeTransition = now;
              sw.x = 0.5;
              sw.y = 0.72;
              onNavigateNextRef.current();
            } else {
              if (sw.x < 0.05) sw.x = 0.95;
              if (sw.x > 0.95) sw.x = 0.05;
              if (sw.y < 0.05) sw.y = 0.95;
              if (sw.y > 0.95) sw.y = 0.05;
            }
          }

          // Advance arm & leg phases proportional to actual swimmer energy!
          const strokeOmega = 1.15 + driveEnergy * 8.2;
          if (style === 'breaststroke') {
            sw.armPhaseL += strokeOmega * 0.85 * dt;
            sw.armPhaseR = sw.armPhaseL;
            sw.kickPhase = sw.armPhaseL;
          } else {
            sw.armPhaseL += strokeOmega * dt;
            sw.armPhaseR = sw.armPhaseL + Math.PI;
            sw.kickPhase += strokeOmega * 2.4 * dt;
          }

          const px = sw.x * w;
          const py = sw.y * h;

          // Trigger ripples & splashes on strokes
          ambientRippleTimer += dt;
          if (ambientRippleTimer > (driveEnergy > 0.2 ? 0.14 : 0.48)) {
            ambientRippleTimer = 0;
            spawnRipple(
              px - Math.cos(sw.heading) * 10,
              py - Math.sin(sw.heading) * 10,
              46 + driveEnergy * 95,
              0.24 + driveEnergy * 0.4,
              1.1 + driveEnergy * 1.4
            );
            if (driveEnergy > 0.16) {
              spawnSplash(px, py, -Math.cos(sw.heading), -Math.sin(sw.heading), driveEnergy);
            }
          }

          if (strokeImpulse > 0.3) {
            audioRef.current?.triggerStroke(strokeImpulse);
          }

          // Soft ambient caustic shimmer vignette
          const glow = ctx.createRadialGradient(px, py, 10, px, py, 240);
          glow.addColorStop(0, 'rgba(34, 211, 238, 0.12)');
          glow.addColorStop(1, 'rgba(5, 7, 10, 0)');
          ctx.fillStyle = glow;
          ctx.fillRect(0, 0, w, h);

          // Render ripples
          const nextRipples: Ripple[] = [];
          for (const r of ripplesRef.current) {
            r.radius += (26 + driveEnergy * 38) * dt;
            r.alpha -= 0.22 * dt;
            if (r.alpha > 0.01 && r.radius < r.maxRadius) {
              ctx.strokeStyle = `rgba(210, 244, 255, ${r.alpha})`;
              ctx.lineWidth = r.lineWidth;
              ctx.beginPath();
              ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
              ctx.stroke();
              nextRipples.push(r);
            }
          }
          ripplesRef.current = nextRipples;

          // Render wake foam particles
          const nextParticles: SplashParticle[] = [];
          for (const p of particlesRef.current) {
            p.x += p.vx;
            p.y += p.vy;
            p.alpha -= p.decay;
            if (p.alpha > 0.02) {
              ctx.fillStyle = `rgba(232, 250, 255, ${p.alpha})`;
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
              ctx.fill();
              nextParticles.push(p);
            }
          }
          particlesRef.current = nextParticles;

          // Draw articulated overhead swimmer
          const scale = Math.min(1.55, Math.max(0.95, Math.min(w, h) / 680));
          drawSwimmer(
            ctx,
            px,
            py,
            sw.heading,
            sw.armPhaseL,
            sw.armPhaseR,
            sw.kickPhase,
            sw.style,
            scale
          );

          ctx.restore();

          if (now - lastHudUpdate > 140) {
            lastHudUpdate = now;
            setLiveHud({
              style,
              cadence: cadenceSpm,
              energyL,
              energyR,
            });
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [trackingMode]);

  const isCameraOn =
    trackingMode === 'active-landmarks' ||
    trackingMode === 'active-motion' ||
    trackingMode === 'requesting';

  const hasValidCoords = site.lat !== null && site.lng !== null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#05070A]"
      role="dialog"
      aria-modal="true"
      aria-label={`Interactive swimming stage — ${site.name}`}
    >
      {/* Hidden or subtle mirrored camera feed */}
      <div
        className={`fixed left-4 top-20 z-30 overflow-hidden rounded-xl border border-white/15 bg-[#05070A]/85 shadow-2xl backdrop-blur-md transition-opacity duration-200 sm:left-6 ${
          isCameraOn && showPreview ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        style={{width: 196, height: 112}}
      >
        <video
          ref={videoRef}
          className="h-full w-full object-cover opacity-75"
          style={{transform: 'scaleX(-1)'}}
          muted
          playsInline
        />
        {/* Live hand motion indicators */}
        {handDots.left && (
          <span
            aria-hidden="true"
            className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-cyan-300 bg-cyan-400/35"
            style={{left: `${handDots.left.x * 100}%`, top: `${handDots.left.y * 100}%`}}
          />
        )}
        {handDots.right && (
          <span
            aria-hidden="true"
            className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-cyan-300 bg-cyan-400/35"
            style={{left: `${handDots.right.x * 100}%`, top: `${handDots.right.y * 100}%`}}
          />
        )}
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/85 to-transparent px-2.5 py-1 text-[10px] text-cyan-200">
          <span>Left</span>
          <span>Right</span>
        </div>
      </div>

      {/* Top exhibition stage bar */}
      <header className="relative z-30 flex h-16 items-center justify-between gap-4 border-b border-white/10 bg-[#05070A]/85 px-4 backdrop-blur-md sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#F0F4F8] whitespace-nowrap shrink-0 transition-colors hover:bg-white/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            Back to Map
          </button>

          <div className="min-w-0 hidden sm:block">
            <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
              <span className="font-mono-tabular text-cyan-300">{site.slotId}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{site.name}</span>
              <span aria-hidden="true">·</span>
              <span>{WATER_TYPE_LABELS[site.waterType]}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 p-0.5">
            {[19, 20, 21].map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoomLevel(z)}
                className={`rounded px-2 py-1 font-mono-tabular text-[11px] transition-colors ${
                  zoomLevel === z
                    ? 'bg-cyan-400/20 text-cyan-200'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                ×{z}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={toggleAudio}
            aria-label={audioEnabled ? 'Mute water sound' : 'Enable water sound'}
            className="rounded-lg border border-white/15 bg-white/5 p-2 text-[#E2E8F0] transition-colors hover:bg-white/10"
          >
            {audioEnabled ? (
              <Volume2 className="h-4 w-4 text-cyan-300" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4 text-[#94A3B8]" aria-hidden="true" />
            )}
          </button>

          {isCameraOn && (
            <button
              type="button"
              onClick={() => setShowPreview((p) => !p)}
              aria-label={showPreview ? 'Hide camera window' : 'Show camera window'}
              className="rounded-lg border border-white/15 bg-white/5 p-2 text-[#E2E8F0] transition-colors hover:bg-white/10"
            >
              {showPreview ? (
                <Eye className="h-4 w-4 text-cyan-300" aria-hidden="true" />
              ) : (
                <EyeOff className="h-4 w-4 text-[#94A3B8]" aria-hidden="true" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={isCameraOn ? stopCamera : startCamera}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              isCameraOn
                ? 'border border-cyan-400/50 bg-cyan-400/15 text-cyan-200 hover:bg-cyan-400/25'
                : 'bg-cyan-400 text-[#041016] hover:bg-cyan-300'
            }`}
          >
            {isCameraOn ? (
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
      </header>

      {/* Main satellite + swimmer canvas viewport */}
      <div className="relative flex-1 overflow-hidden">
        {hasApiKey && hasValidCoords ? (
          <GoogleMap
            key={`${site.slotId}-${zoomLevel}`}
            center={{lat: site.lat as number, lng: site.lng as number}}
            zoom={zoomLevel}
            tilt={0}
            mapTypeId="satellite"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            disableDefaultUI={true}
            gestureHandling="none"
            style={{width: '100%', height: '100%'}}
          />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background: `radial-gradient(circle at 35% 30%, ${site.color.secondaryHex} 0%, ${site.color.hex} 45%, ${site.color.deepHex} 100%)`,
            }}
          />
        )}

        {/* Subtle gallery vignette so the aerial swimmer reads clearly */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_40%,rgba(5,7,10,0.48)_100%)]"
        />

        {/* Living aerial swimmer + water ripples canvas */}
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="absolute inset-0 z-10 h-full w-full cursor-crosshair touch-none"
        />

        {/* Previous / Next tile navigation arrows */}
        <button
          type="button"
          onClick={onNavigatePrev}
          aria-label="Previous site"
          className="absolute left-4 top-1/2 z-20 -translate-y-1/2 rounded-full border border-white/15 bg-[#05070A]/65 p-3 text-[#E2E8F0] backdrop-blur-md transition-colors hover:border-cyan-300/60 hover:text-cyan-200"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onNavigateNext}
          aria-label="Next site"
          className="absolute right-4 top-1/2 z-20 -translate-y-1/2 rounded-full border border-white/15 bg-[#05070A]/65 p-3 text-[#E2E8F0] backdrop-blur-md transition-colors hover:border-cyan-300/60 hover:text-cyan-200"
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>

        {/* Quiet gesture guidance pill when camera is off */}
        {!isCameraOn && (
          <div className="pointer-events-none absolute inset-x-0 top-6 z-20 flex justify-center px-4">
            <div className="rounded-lg border border-white/15 bg-[#05070A]/80 px-4 py-2 text-center text-xs text-[#E2E8F0] backdrop-blur-md">
              {trackingMode === 'denied'
                ? 'Camera permission denied — drag on the water with your mouse or finger to swim.'
                : 'Click "Enable Camera" to swim with your hands, or drag across the water with your mouse.'}
            </div>
          </div>
        )}
      </div>

      {/* Bottom curatorial & live stroke telemetry strip */}
      <footer className="relative z-30 border-t border-white/10 bg-[#05070A]/90 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-[#94A3B8]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-[#F0F4F8]">{site.name}</span>
            <span aria-hidden="true">·</span>
            <span>{site.regionLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{formatCoords(site.lat, site.lng)}</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{TRACKING_MODE_LABELS[trackingMode]}</span>
            <span aria-hidden="true">·</span>
            <span>
              Style: <strong className="font-medium text-cyan-200">{STROKE_STYLE_LABELS[liveHud.style]}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Pace: <span className="font-mono-tabular text-[#F0F4F8]">{liveHud.cadence}</span> spm
            </span>
            {/* Minimal L/R dual stroke bars */}
            <span className="hidden sm:inline-flex items-center gap-1.5" aria-hidden="true">
              <span className="h-1.5 w-10 overflow-hidden rounded-full bg-white/10">
                <span
                  className="block h-full bg-cyan-400 transition-transform duration-100 origin-right"
                  style={{transform: `scaleX(${Math.min(1, liveHud.energyR)})`}}
                />
              </span>
              <span className="h-1.5 w-10 overflow-hidden rounded-full bg-white/10">
                <span
                  className="block h-full bg-cyan-400 transition-transform duration-100 origin-left"
                  style={{transform: `scaleX(${Math.min(1, liveHud.energyL)})`}}
                />
              </span>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
