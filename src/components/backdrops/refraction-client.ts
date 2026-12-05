/**
 * The page's side of the droplets' refraction (refraction.ts): a worker of its own, which keeps the pane and paints its
 * lenses for each push-in asked for, one at a time; apart from the fog's renderers (fog-client.ts), so a cover being
 * rendered never holds it up. With no worker (it can't be created, or it fails), it's done on the main thread.
 */
import { refractionHandler, type LensAtlas, type RefractionMsg, type RefractionReply } from "./refraction";
import type { Push } from "./fog-render";

/** Where the messages go and the replies come from. */
type Port = { post: (m: RefractionMsg, transfer?: Transferable[]) => void; listen: (reply: (r: RefractionReply) => void) => void; stop: () => void };

/** The work done on the main thread, a moment later. */
export function mainPort(): Port {
  const handle = refractionHandler();
  let reply: (r: RefractionReply) => void = () => {};
  let stopped = false;
  return {
    post: (m) => {
      const r = handle(m);
      if (r) queueMicrotask(() => !stopped && reply(r));
    },
    listen: (cb) => void (reply = cb),
    stop: () => void (stopped = true),
  };
}

/** The work done in a worker; null where there can't be one. A worker that fails stops answering (the droplets stay as they were last painted). */
function workerPort(): Port | null {
  let worker: Worker;
  try {
    worker = new Worker(new URL("./refraction-worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }
  let reply: (r: RefractionReply) => void = () => {};
  worker.onmessage = (e: MessageEvent<RefractionReply>) => reply(e.data);
  worker.onerror = () => worker.terminate();
  return { post: (m, transfer = []) => worker.postMessage(m, transfer), listen: (cb) => void (reply = cb), stop: () => worker.terminate() };
}

export type Painted = { pane: number; hide: number; push: Push; atlas: LensAtlas };

export function createRefraction(port: Port = (typeof Worker === "undefined" ? null : workerPort()) ?? mainPort()) {
  let next = 0;
  let waiting: { id: number; resolve: (r: Painted | null) => void } | null = null;
  let done = false;
  port.listen((r) => {
    if (!waiting || r.id !== waiting.id) return;
    const w = waiting;
    waiting = null;
    w.resolve(r.atlas ? { pane: r.pane, hide: r.hide, push: r.push, atlas: r.atlas } : null);
  });
  return {
    /** A paint asked for and not back yet. */
    get busy() {
      return !!waiting;
    },
    /** The pane to paint from from now on, `pane` its id (its cover is copied: the page keeps its own). */
    pane(pane: number, p: Omit<Extract<RefractionMsg, { type: "pane" }>, "type" | "pane">) {
      if (done) return;
      const src = p.src.slice();
      port.post({ type: "pane", pane, ...p, src }, [src.buffer]);
    },
    /** The lenses of pane `pane` painted for `push` (null if busy, or that pane isn't the one it has, or it's done). */
    paint(pane: number, hide: number, push: Push): Promise<Painted | null> {
      if (waiting || done) return Promise.resolve(null);
      const id = ++next;
      return new Promise((resolve) => {
        waiting = { id, resolve };
        port.post({ type: "paint", id, pane, hide, push });
      });
    },
    dispose() {
      done = true;
      waiting?.resolve(null);
      waiting = null;
      port.stop();
    },
  };
}
