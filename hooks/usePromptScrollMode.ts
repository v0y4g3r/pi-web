import { createStoredChoice } from "./useStoredChoice";

export type PromptScrollMode = "top" | "follow";

const promptScroll = createStoredChoice<PromptScrollMode>(
  "pi-web:prompt-scroll-mode",
  (raw) => raw === "follow" ? "follow" : "top",
  "top",
);

export const usePromptScrollMode = promptScroll.use;
export const setPromptScrollMode = promptScroll.set;
