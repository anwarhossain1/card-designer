/**
 * The public entry point on the server: one origin for the whole site.
 *
 *   :8090 ──► /api/*   → API  (127.0.0.1:4100)
 *         └─► anything → web  (127.0.0.1:8091, next start)
 *
 * Its real job is the X-Forwarded-For header. Next's own rewrite proxy passes
 * a visitor's header through untouched and adds nothing, so the API would
 * either see every visitor as 127.0.0.1 (one shared rate limit anyone can
 * exhaust) or believe whatever address a client claims. This proxy replaces
 * the header with the address the connection actually came from, and the API
 * trusts only loopback proxies — so req.ip is real and cannot be spoofed.
 *
 * Dependency-free on purpose; nginx would do the same once the site has a
 * domain and a reverse-proxy vhost.
 */
const http = require("node:http");

const EDGE_PORT = Number(process.env.CARDCRAFT_WEB_PORT || 8090);
const WEB = { host: "127.0.0.1", port: Number(process.env.CARDCRAFT_WEB_INTERNAL_PORT || 8091) };
const API = { host: "127.0.0.1", port: Number(process.env.CARDCRAFT_API_PORT || 4100) };

// Connection-scoped headers belong to each hop, not to the request.
const HOP_BY_HOP = ["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer"];

const isApi = (url) => url === "/api" || url.startsWith("/api/") || url.startsWith("/api?");

const server = http.createServer((req, res) => {
  const target = isApi(req.url || "/") ? API : WEB;

  const headers = { ...req.headers };
  for (const name of HOP_BY_HOP) delete headers[name];
  // Replaced, never appended: a client-supplied value is not evidence of anything.
  headers["x-forwarded-for"] = (req.socket.remoteAddress || "").replace(/^::ffff:/, "");
  headers["x-forwarded-proto"] = "http";
  headers["x-forwarded-host"] = req.headers.host || "";

  const upstream = http.request(
    { ...target, method: req.method, path: req.url, headers },
    (upstreamRes) => {
      const out = { ...upstreamRes.headers };
      for (const name of HOP_BY_HOP) delete out[name];
      res.writeHead(upstreamRes.statusCode || 502, out);
      upstreamRes.pipe(res);
    },
  );

  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end("Bad gateway");
  });
  // A visitor who goes away should not leave the upstream request running.
  res.on("close", () => upstream.destroy());

  req.pipe(upstream);
});

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(EDGE_PORT, "0.0.0.0", () => {
  console.log(`edge listening on :${EDGE_PORT} → web :${WEB.port}, api :${API.port}`);
});
