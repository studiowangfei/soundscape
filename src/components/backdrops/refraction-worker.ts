// The droplets' refraction off the main thread (refraction.ts, refraction-client.ts): it keeps the pane, and paints its
// lenses for each push-in asked for; the atlas goes back transferred, not copied.
import { refractionHandler, type RefractionMsg } from "./refraction";

const scope = self as unknown as { onmessage: ((e: MessageEvent<RefractionMsg>) => void) | null; postMessage(message: unknown, transfer: Transferable[]): void };
const handle = refractionHandler();

scope.onmessage = (e) => {
  const reply = handle(e.data);
  if (reply) scope.postMessage(reply, reply.atlas ? [reply.atlas.data.buffer, reply.atlas.places.buffer] : []);
};
