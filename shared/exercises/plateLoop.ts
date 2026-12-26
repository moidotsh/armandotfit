// shared/exercises/plateLoop.ts
//
// THE PLATE LOOP — the A -> B crossfade the HOW-TO (Floor) and the
// exercise page share: frame A holds about a second, fades to B, B
// holds about a second, fades back. Web drives it with injected CSS
// keyframes (opacity only, the still system's fade); native has no CSS
// engine, so the caller runs the same choreography as an Animated
// opacity loop (Floor.tsx and exercise-detail.tsx own their values).

export const PLATE_LOOP_KEYFRAMES = `@keyframes plateB {
  0%, 20% { opacity: 0; }
  50% { opacity: 1; }
  80%, 100% { opacity: 0; }
}`;

export const plateLoopCss = {
  animation: 'plateB 3s ease-in-out infinite',
} as unknown as import('react-native').ViewStyle;

// The surface seam for the plate loop: web drives the fade with the
// injected keyframes (Library's plate runs the same rule); native has
// no CSS engine, so the same choreography runs as an Animated opacity.
export const IS_WEB = typeof document !== 'undefined';

let plateKeyframesInjected = false;
export function injectPlateKeyframes() {
  if (typeof document === 'undefined' || plateKeyframesInjected) return;
  plateKeyframesInjected = true;
  if (document.getElementById('plate-loop-css')) return;
  const style = document.createElement('style');
  style.id = 'plate-loop-css';
  style.textContent = PLATE_LOOP_KEYFRAMES;
  document.head.appendChild(style);
}
