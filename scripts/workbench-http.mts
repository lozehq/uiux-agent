import { request } from "node:http";

/** Loopback acceptance transport. Only the explicit run deadline limits header/body waits. */
export async function loopbackRequest(
  base: string, route: string, key: string, signal: AbortSignal, body?: unknown,
): Promise<Response> {
  const origin = new URL(base);
  const url = new URL(route, origin);
  if (origin.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname)
    || url.origin !== origin.origin || url.username || url.password) throw new Error("HARNESS:foreign_api_origin");
  const data = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: data === undefined ? "GET" : "POST",
      signal,
      timeout: 0,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    }, res => {
      const status = res.statusCode ?? 500;
      if (status >= 300 && status < 400) {
        res.destroy();
        reject(new Error("HARNESS:api_redirect"));
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      res.on("error", reject);
      res.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 32 * 1024 * 1024) {
          res.destroy(new Error("HARNESS:api_response_too_large"));
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(res.headers)) {
          if (Array.isArray(value)) value.forEach(v => headers.append(name, v));
          else if (value !== undefined) headers.set(name, value);
        }
        resolve(new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers }));
      });
    });
    req.on("error", reject);
    req.end(data);
  });
}
