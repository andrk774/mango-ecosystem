import { validateTrack } from "./app/course.mjs";
import { directPath } from "./app/maps.mjs";
import { createHash } from "node:crypto";

export function sharedTracks() {
  const tracks = new Map();
  const handle = async (req, res, serve) => {
    const fail = (code) => {
      res.writeHead(code);
      res.end();
    };
    const json = (data) => serve("application/json", data);
    if (req.method === "GET") {
      if (req.url === "/tracks.json") {
        return json(
          JSON.stringify(
            Array.from(tracks, ([id, { name, points }]) => ({
              id,
              name,
              count: points.length,
            })).reverse(),
          ),
        );
      }
      const item = tracks.get(
        req.url.match(/^\/tracks\.json\?id=([a-f0-9]{24})$/)?.[1],
      );
      return item ? json(JSON.stringify(item)) : fail(404);
    }
    if (req.method !== "POST" || req.url !== "/tracks.json") return fail(405);
    if (
      req.headers.origin !==
        (req.socket.encrypted ? "https://" : "http://") + req.headers.host ||
      req.headers["content-type"] !== "application/json"
    )
      return fail(403);
    const length = Number(req.headers["content-length"]);
    if (!Number.isSafeInteger(length) || length < 1 || length > 524288)
      return fail(413);
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const track = validateTrack(JSON.parse(Buffer.concat(chunks).toString()));
      if (directPath(track.points, track.objects)) return fail(422);
      const id = createHash("sha256")
        .update(JSON.stringify(track))
        .digest("hex")
        .slice(0, 24);
      // Re-publishing refreshes recency without using another slot.
      tracks.delete(id);
      tracks.set(id, track);
      if (tracks.size > 16) tracks.delete(tracks.keys().next().value);
      return json(JSON.stringify({ id }));
    } catch {
      return fail(422);
    }
  };
  return Object.assign(handle, { get: (id) => tracks.get(id) });
}
