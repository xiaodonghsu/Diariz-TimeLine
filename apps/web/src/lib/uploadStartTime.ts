import { sourceProblem } from "./mediaKinds";

export function startFromFilename(name: string): number | null {
  const timestamps = /(?<!\d)(?:\d{14}|\d{4}(?:-\d{2}){5})(?!\d)/g;
  for (const [match] of name.matchAll(timestamps)) {
    const digits = match.replaceAll("-", "");
    const iso = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}T${digits.slice(8, 10)}:${digits.slice(10, 12)}:${digits.slice(12)}.000Z`;
    const timestamp = Date.parse(iso);
    // Date.parse rolls some invalid dates into the following month.
    if (digits.slice(0, 4) !== "0000" && Number.isFinite(timestamp) && new Date(timestamp).toISOString() === iso)
      return timestamp;
  }
  return null;
}

export function localStartValue(timestamp: number): string {
  const offsetMs = new Date(timestamp).getTimezoneOffset() * 60_000;
  return new Date(timestamp - offsetMs).toISOString().slice(0, 19);
}

export async function startFromFileDuration(file: File, signal: AbortSignal): Promise<number | null> {
  if (file.lastModified <= 0 || sourceProblem(file)) return null;
  const { ALL_FORMATS, BlobSource, Input } = await import("mediabunny");
  if (signal.aborted) return null;

  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const dispose = () => input.dispose();
  signal.addEventListener("abort", dispose);
  try {
    const audio = await input.getPrimaryAudioTrack();
    if (!audio) return null;
    const end = (await audio.getDurationFromMetadata()) ?? (await audio.computeDuration());
    const start = await audio.getFirstTimestamp();
    const duration = end - start;
    return Number.isFinite(duration) && duration > 0
      ? Math.round(file.lastModified - duration * 1000)
      : null;
  } catch {
    return null;
  } finally {
    signal.removeEventListener("abort", dispose);
    if (!signal.aborted) dispose();
  }
}
