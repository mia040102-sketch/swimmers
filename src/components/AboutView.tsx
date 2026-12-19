import {Camera, Layers, ShieldCheck} from 'lucide-react';

interface AboutViewProps {
  discoveredCount: number;
  onStartSwimming: () => void;
}

export function AboutView({discoveredCount, onStartSwimming}: AboutViewProps) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
      <p className="text-xs font-medium tracking-wider uppercase text-cyan-300/90">
        Curatorial Note · 2026
      </p>
      <h1
        className="font-display mt-3 text-4xl font-medium leading-tight text-[#F0F4F8] sm:text-5xl"
        style={{textWrap: 'balance'}}
      >
        One living image built from aerial swimmers — reshaped by every move you make
      </h1>
      <p className="mt-6 border-b border-[var(--border)] pb-8 text-lg leading-relaxed text-[#CBD5E1]">
        “Deep Water · 400” is a full-screen mosaic of 576 aerial photographs of people caught
        swimming in Olympic pools, beaches, lagoons, and open water. When the camera is active,
        every movement swaps tile positions in real time — and pressing Start captures 10 seconds
        of motion to generate a 0.2s-per-photo sequence video.
      </p>

      <div className="mt-10 grid gap-8 border-b border-[var(--border)] pb-10 sm:grid-cols-3">
        <div>
          <Layers className="h-5 w-5 text-cyan-300" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-[#F0F4F8]">
            576 Full-Width Tiles
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
            Every photograph is ordered across a diagonal water spectrum from shallow turquoise
            to deep oceanic blue with no background overlay behind the grid.
          </p>
        </div>

        <div>
          <Camera className="h-5 w-5 text-cyan-300" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-[#F0F4F8]">
            Live Position Swap
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
            Move in front of your camera (or sweep your cursor) to gently swap tile positions and
            compose a chronological sequence video at 0.2 seconds per photo.
          </p>
        </div>

        <div>
          <ShieldCheck className="h-5 w-5 text-cyan-300" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-[#F0F4F8]">
            Private On-Device Tracking
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
            Motion tracking runs entirely in your browser. The World Map connects{' '}
            {discoveredCount} mapped swimming locations powered by Google Maps Platform.
          </p>
        </div>
      </div>

      <section className="mt-10 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-xs leading-relaxed text-[#94A3B8]">
          You can also explore without a camera using your mouse or touch, and click any tile to
          inspect it alongside its linked Google Maps satellite view.
        </div>
        <button
          type="button"
          onClick={onStartSwimming}
          className="rounded-lg bg-cyan-400 px-5 py-2.5 text-sm font-semibold text-[#041016] whitespace-nowrap shrink-0 transition-colors hover:bg-cyan-300"
        >
          Enable Camera on Mosaic
        </button>
      </section>
    </main>
  );
}
