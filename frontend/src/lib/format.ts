import type { UiLanguage } from "@meeting-summary/shared";

export function formatNumber(value: number, uiLanguage: UiLanguage): string {
  try {
    return new Intl.NumberFormat(uiLanguage).format(value);
  } catch {
    return String(value);
  }
}
