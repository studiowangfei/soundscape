// Renders fog panes off the main thread (see fog-client.ts); the pixel buffers go back transferred, not copied.
import { runFogJob, type FogJob } from "./fog-job";

const scope = self as unknown as { onmessage: ((e: MessageEvent<FogJob>) => void) | null; postMessage(message: unknown, transfer: Transferable[]): void };

scope.onmessage = (e) => {
  const r = runFogJob(e.data);
  const px = [r.scene, r.lenses, r.specks, r.clear, ...(r.surround ? [r.surround.data] : []), ...(r.atlas ? [r.atlas.data, r.atlas.places] : [])];
  scope.postMessage(r, px.map((p) => p.buffer));
};
