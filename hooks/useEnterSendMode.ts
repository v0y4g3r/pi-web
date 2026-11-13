import { createStoredChoice } from "./useStoredChoice";

export type EnterSendMode = "enter" | "ctrlEnter" | "altEnter";

export const ENTER_SEND_MODE_STORAGE_KEY = "pi-enter-send-mode";
export const ENTER_SEND_MODE_DEFAULT: EnterSendMode = "enter";

/** A stored value, or the default for anything this build does not know. */
export function parseEnterSendMode(raw: string | null): EnterSendMode {
  return raw === "ctrlEnter" || raw === "altEnter" ? raw : ENTER_SEND_MODE_DEFAULT;
}

const mode = createStoredChoice<EnterSendMode>(
  ENTER_SEND_MODE_STORAGE_KEY,
  parseEnterSendMode,
  ENTER_SEND_MODE_DEFAULT,
);

export function setEnterSendMode(next: EnterSendMode): void {
  mode.set(next);
}

export function useEnterSendMode(): EnterSendMode {
  return mode.use();
}
