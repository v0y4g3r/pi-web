/** A first-output latency recorded by pi; never infer one from browser timestamps. */
export function recordedFirstTokenMs(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}
