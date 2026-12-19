import type {CameraTrackingMode, HandFrameSignal, StrokeStyle} from '../types/atlas';

interface HandPoint {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  active: boolean;
}

interface MediaPipeLandmark {
  x: number;
  y: number;
  z: number;
}

interface MediaPipeHandLandmarker {
  detectForVideo(video: HTMLVideoElement, timestampMs: number): {landmarks: MediaPipeLandmark[][]};
  close(): void;
}

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/**
 * Dual-engine on-device camera hand tracker:
 * 1) Attempts MediaPipe HandLandmarker for precise two-hand skeleton tracking.
 * 2) Falls back seamlessly to a real-time dual-zone optical motion analyzer if WASM/model is unreachable.
 * Zero video frames leave the browser.
 */
export class CameraHandTracker {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private motionCanvas: HTMLCanvasElement;
  private motionCtx: CanvasRenderingContext2D | null;
  private prevFrame: Uint8ClampedArray | null = null;
  private landmarker: MediaPipeHandLandmarker | null = null;
  private mode: CameraTrackingMode = 'idle';
  private lastVideoTime = -1;
  private strokeTimestamps: number[] = [];
  private lastStrokeTrigger = 0;

  private leftHand: HandPoint = {x: 0.3, y: 0.5, prevX: 0.3, prevY: 0.5, active: false};
  private rightHand: HandPoint = {x: 0.7, y: 0.5, prevX: 0.7, prevY: 0.5, active: false};

  private smoothedEnergyLeft = 0;
  private smoothedEnergyRight = 0;
  private smoothedSteering = 0;
  private currentStyle: StrokeStyle = 'glide';

  constructor() {
    this.motionCanvas = document.createElement('canvas');
    this.motionCanvas.width = 96;
    this.motionCanvas.height = 54;
    this.motionCtx = this.motionCanvas.getContext('2d', {willReadFrequently: true});
  }

  public getMode(): CameraTrackingMode {
    return this.mode;
  }

  public getVideoElement(): HTMLVideoElement | null {
    return this.video;
  }

  public async start(videoElement: HTMLVideoElement): Promise<CameraTrackingMode> {
    this.mode = 'requesting';
    this.video = videoElement;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.mode = 'denied';
      return this.mode;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: {ideal: 640},
          height: {ideal: 360},
          facingMode: 'user',
        },
        audio: false,
      });

      this.video.srcObject = this.stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();
    } catch {
      this.mode = 'denied';
      return this.mode;
    }

    // Start immediately in fast optical-motion mode, then upgrade to MediaPipe landmarks if available.
    this.mode = 'active-motion';
    void this.tryUpgradeToMediaPipe();

    return this.mode;
  }

  private async tryUpgradeToMediaPipe(): Promise<void> {
    try {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      const landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: HAND_MODEL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
      });
      if (this.stream) {
        this.landmarker = landmarker as unknown as MediaPipeHandLandmarker;
        this.mode = 'active-landmarks';
      } else {
        landmarker.close();
      }
    } catch {
      // Keep running smoothly on optical motion tracking if CDN/GPU delegate is unavailable.
      if (this.stream) {
        this.mode = 'active-motion';
      }
    }
  }

  public sample(nowMs: number): HandFrameSignal {
    if (!this.video || !this.stream || this.video.readyState < 2) {
      return this.emptySignal(nowMs);
    }

    if (this.video.currentTime === this.lastVideoTime) {
      return this.buildSignal(nowMs, 0);
    }
    this.lastVideoTime = this.video.currentTime;

    let rawImpulse = 0;

    if (this.mode === 'active-landmarks' && this.landmarker) {
      try {
        const result = this.landmarker.detectForVideo(this.video, nowMs);
        rawImpulse = this.processLandmarks(result?.landmarks ?? [], nowMs);
      } catch {
        this.mode = 'active-motion';
        rawImpulse = this.processOpticalMotion(nowMs);
      }
    } else {
      rawImpulse = this.processOpticalMotion(nowMs);
    }

    return this.buildSignal(nowMs, rawImpulse);
  }

  private processLandmarks(hands: MediaPipeLandmark[][], nowMs: number): number {
    this.leftHand.prevX = this.leftHand.x;
    this.leftHand.prevY = this.leftHand.y;
    this.rightHand.prevX = this.rightHand.x;
    this.rightHand.prevY = this.rightHand.y;
    this.leftHand.active = false;
    this.rightHand.active = false;

    for (const hand of hands) {
      const wrist = hand[0];
      const middleBase = hand[9];
      if (!wrist || !middleBase) continue;
      // Mirror X so moving your physical right hand maps to the right side of the preview.
      const mx = 1 - (wrist.x + middleBase.x) * 0.5;
      const my = (wrist.y + middleBase.y) * 0.5;

      if (mx < 0.5) {
        this.leftHand.x = mx;
        this.leftHand.y = my;
        this.leftHand.active = true;
      } else {
        this.rightHand.x = mx;
        this.rightHand.y = my;
        this.rightHand.active = true;
      }
    }

    const leftVel = this.leftHand.active
      ? Math.hypot(this.leftHand.x - this.leftHand.prevX, this.leftHand.y - this.leftHand.prevY) * 14
      : 0;
    const rightVel = this.rightHand.active
      ? Math.hypot(this.rightHand.x - this.rightHand.prevX, this.rightHand.y - this.rightHand.prevY) * 14
      : 0;

    this.smoothedEnergyLeft = this.smoothedEnergyLeft * 0.72 + Math.min(1, leftVel) * 0.28;
    this.smoothedEnergyRight = this.smoothedEnergyRight * 0.72 + Math.min(1, rightVel) * 0.28;

    let targetSteer = 0;
    if (this.leftHand.active && this.rightHand.active) {
      targetSteer = (this.rightHand.y - this.leftHand.y) * 2.2;
    } else if (this.leftHand.active) {
      targetSteer = -0.35;
    } else if (this.rightHand.active) {
      targetSteer = 0.35;
    }
    this.smoothedSteering = this.smoothedSteering * 0.8 + Math.max(-1, Math.min(1, targetSteer)) * 0.2;

    const impulse = this.classifyStroke(leftVel, rightVel, nowMs);
    return impulse;
  }

  private processOpticalMotion(nowMs: number): number {
    if (!this.motionCtx || !this.video) return 0;

    const w = this.motionCanvas.width;
    const h = this.motionCanvas.height;

    this.motionCtx.save();
    this.motionCtx.scale(-1, 1);
    this.motionCtx.drawImage(this.video, -w, 0, w, h);
    this.motionCtx.restore();

    const frame = this.motionCtx.getImageData(0, 0, w, h).data;
    if (!this.prevFrame) {
      this.prevFrame = new Uint8ClampedArray(frame);
      return 0;
    }

    let leftSum = 0;
    let rightSum = 0;
    let leftXAcc = 0;
    let leftYAcc = 0;
    let rightXAcc = 0;
    let rightYAcc = 0;
    let leftWeight = 0;
    let rightWeight = 0;

    const halfW = w * 0.5;
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const idx = (y * w + x) * 4;
        const diff =
          Math.abs(frame[idx] - this.prevFrame[idx]) +
          Math.abs(frame[idx + 1] - this.prevFrame[idx + 1]) +
          Math.abs(frame[idx + 2] - this.prevFrame[idx + 2]);

        if (diff > 54) {
          const weight = Math.min(3, (diff - 54) / 70);
          if (x < halfW) {
            leftSum += weight;
            leftXAcc += x * weight;
            leftYAcc += y * weight;
            leftWeight += weight;
          } else {
            rightSum += weight;
            rightXAcc += x * weight;
            rightYAcc += y * weight;
            rightWeight += weight;
          }
        }
      }
    }

    this.prevFrame.set(frame);

    const leftVel = Math.min(1.4, leftSum / 140);
    const rightVel = Math.min(1.4, rightSum / 140);

    if (leftWeight > 8) {
      this.leftHand.active = true;
      this.leftHand.x = this.leftHand.x * 0.65 + (leftXAcc / leftWeight / w) * 0.35;
      this.leftHand.y = this.leftHand.y * 0.65 + (leftYAcc / leftWeight / h) * 0.35;
    } else {
      this.leftHand.active = false;
    }

    if (rightWeight > 8) {
      this.rightHand.active = true;
      this.rightHand.x = this.rightHand.x * 0.65 + (rightXAcc / rightWeight / w) * 0.35;
      this.rightHand.y = this.rightHand.y * 0.65 + (rightYAcc / rightWeight / h) * 0.35;
    } else {
      this.rightHand.active = false;
    }

    this.smoothedEnergyLeft = this.smoothedEnergyLeft * 0.72 + Math.min(1, leftVel) * 0.28;
    this.smoothedEnergyRight = this.smoothedEnergyRight * 0.72 + Math.min(1, rightVel) * 0.28;

    const steerTarget = (this.smoothedEnergyLeft - this.smoothedEnergyRight) * 1.15;
    this.smoothedSteering = this.smoothedSteering * 0.85 + Math.max(-1, Math.min(1, steerTarget)) * 0.15;

    return this.classifyStroke(leftVel, rightVel, nowMs);
  }

  private classifyStroke(leftVel: number, rightVel: number, nowMs: number): number {
    const total = (leftVel + rightVel) * 0.5;
    const balance = Math.abs(leftVel - rightVel);
    const strong = total > 0.24;

    if (strong && nowMs - this.lastStrokeTrigger > 260) {
      this.lastStrokeTrigger = nowMs;
      this.strokeTimestamps.push(nowMs);
    }

    // Keep last 8 seconds of strokes for accurate cadence calculation.
    this.strokeTimestamps = this.strokeTimestamps.filter((t) => nowMs - t < 8000);

    if (total > 0.22) {
      if (leftVel > 0.2 && rightVel > 0.2 && balance < 0.26) {
        this.currentStyle = 'breaststroke';
      } else {
        this.currentStyle = 'freestyle';
      }
      return Math.min(1, total);
    }

    if (this.smoothedEnergyLeft < 0.12 && this.smoothedEnergyRight < 0.12) {
      this.currentStyle = 'glide';
    }
    return 0;
  }

  private buildSignal(nowMs: number, rawImpulse: number): HandFrameSignal {
    const cadenceSpm = Math.min(120, Math.round((this.strokeTimestamps.length / 8) * 60));
    return {
      mode: this.mode,
      leftHand: this.leftHand.active
        ? {x: this.leftHand.x, y: this.leftHand.y, active: true}
        : null,
      rightHand: this.rightHand.active
        ? {x: this.rightHand.x, y: this.rightHand.y, active: true}
        : null,
      strokeImpulse: rawImpulse,
      strokeStyle: this.currentStyle,
      steering: this.smoothedSteering,
      energyLeft: this.smoothedEnergyLeft,
      energyRight: this.smoothedEnergyRight,
      cadenceSpm,
      timestamp: nowMs,
    };
  }

  private emptySignal(nowMs: number): HandFrameSignal {
    return {
      mode: this.mode,
      leftHand: null,
      rightHand: null,
      strokeImpulse: 0,
      strokeStyle: 'glide',
      steering: 0,
      energyLeft: 0,
      energyRight: 0,
      cadenceSpm: 0,
      timestamp: nowMs,
    };
  }

  public stop(): void {
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        // Ignore close errors.
      }
      this.landmarker = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
    this.prevFrame = null;
    this.strokeTimestamps = [];
    this.mode = 'idle';
  }
}
