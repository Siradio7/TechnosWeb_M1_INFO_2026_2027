import { MilkdropPreset } from './milkdrop-preset';

/** Presets originaux (beatFlash ≤ 0.25 pour la sécurité photosensible). */
export const MILKDROP_PRESETS: readonly MilkdropPreset[] = [
  { name: 'nebuleuse', label: 'Nébuleuse', decay: 0.975, zoom: 1.012, rotation: 0.004, warpAmount: 0.012, warpSpeed: 0.6, hueSpeed: 0.05, saturation: 1.1, waveMode: 1, waveScale: 0.8, kaleidoSegments: 0, bassZoom: 0.03, beatFlash: 0.15 },
  { name: 'tunnel-ambre', label: 'Tunnel ambré', decay: 0.96, zoom: 1.04, rotation: 0.01, warpAmount: 0.004, warpSpeed: 1.2, hueSpeed: 0.02, saturation: 0.9, waveMode: 1, waveScale: 1.0, kaleidoSegments: 0, bassZoom: 0.05, beatFlash: 0.2 },
  { name: 'kaleidoscope', label: 'Kaléidoscope', decay: 0.95, zoom: 1.02, rotation: -0.012, warpAmount: 0.02, warpSpeed: 0.9, hueSpeed: 0.12, saturation: 1.2, waveMode: 0, waveScale: 1.2, kaleidoSegments: 6, bassZoom: 0.02, beatFlash: 0.2 },
  { name: 'maree', label: 'Marée', decay: 0.985, zoom: 0.995, rotation: 0.0, warpAmount: 0.03, warpSpeed: 0.4, hueSpeed: 0.03, saturation: 0.8, waveMode: 0, waveScale: 0.7, kaleidoSegments: 0, bassZoom: 0.015, beatFlash: 0.1 },
  { name: 'spirale', label: 'Spirale', decay: 0.97, zoom: 1.025, rotation: 0.025, warpAmount: 0.008, warpSpeed: 1.6, hueSpeed: 0.08, saturation: 1.0, waveMode: 2, waveScale: 0.9, kaleidoSegments: 0, bassZoom: 0.04, beatFlash: 0.18 },
  { name: 'aurore', label: 'Aurore', decay: 0.98, zoom: 1.006, rotation: -0.003, warpAmount: 0.025, warpSpeed: 0.7, hueSpeed: 0.15, saturation: 1.3, waveMode: 2, waveScale: 0.6, kaleidoSegments: 8, bassZoom: 0.02, beatFlash: 0.12 },
];
