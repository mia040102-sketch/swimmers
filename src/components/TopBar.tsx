import {Camera, CameraOff} from 'lucide-react';
import type {AtlasMode} from '../types/atlas';

interface TopBarProps {
  activeMode: AtlasMode;
  cameraActive: boolean;
  onModeChange: (mode: AtlasMode) => void;
  onToggleCamera: () => void;
}

const NAV_ITEMS: {mode: AtlasMode; label: string}[] = [
  {mode: 'grid', label: 'Live Mosaic'},
  {mode: 'map', label: 'World Map'},
  {mode: 'about', label: 'About'},
];

export function TopBar({
  activeMode,
  cameraActive,
  onModeChange,
  onToggleCamera,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[#05070A]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onModeChange('grid')}
          className="font-display text-xl font-medium tracking-tight text-[#F0F4F8] whitespace-nowrap shrink-0 transition-colors hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 rounded"
        >
          Deep Water · 400
        </button>

        <nav
          aria-label="View modes"
          className="flex items-center gap-6 overflow-x-auto"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeMode === item.mode;
            return (
              <button
                key={item.mode}
                type="button"
                onClick={() => onModeChange(item.mode)}
                className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 rounded ${
                  isActive
                    ? 'text-[#F0F4F8]'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 bottom-0 h-[1.5px] bg-cyan-400 transition-transform duration-200 origin-center ${
                    isActive ? 'scale-x-100' : 'scale-x-0'
                  }`}
                />
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onToggleCamera}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#05070A] ${
            cameraActive
              ? 'border border-cyan-400/60 bg-cyan-400/15 text-cyan-200 hover:bg-cyan-400/25'
              : 'bg-cyan-400 text-[#041016] hover:bg-cyan-300'
          }`}
        >
          {cameraActive ? (
            <>
              <CameraOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Turn Off Camera</span>
              <span className="sm:hidden">Off</span>
            </>
          ) : (
            <>
              <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Enable Camera</span>
              <span className="sm:hidden">Camera</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
