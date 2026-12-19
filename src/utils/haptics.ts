export type HapticKind = 'light' | 'medium' | 'heavy' | 'tick' | 'success' | 'warning' | 'error';

let hapticsEnabled = true;

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabled = enabled;
}

export function isHapticsEnabled(): boolean {
  return hapticsEnabled;
}

const PATTERNS: Record<HapticKind, number | number[]> = {
  tick: 5,
  light: 10,
  medium: 18,
  heavy: 30,
  success: [10, 45, 14],
  warning: [16, 35, 16],
  error: [25, 40, 25, 40, 30],
};

/**
 * Triggers crisp tactile haptic feedback on supported phones/tablets via Vibration API.
 * Safe no-op on desktop browsers or when disabled.
 */
export function triggerHaptic(kind: HapticKind = 'light'): void {
  if (!hapticsEnabled) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(PATTERNS[kind]);
    } catch {
      // Ignore blocked vibration before user gesture
    }
  }
}
