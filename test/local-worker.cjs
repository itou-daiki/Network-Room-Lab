const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const fromWrangler = require("node:module").createRequire(require.resolve("wrangler"));
const { Miniflare, Response } = fromWrangler("miniflare");
const { buildSync } = fromWrangler("esbuild");

function localWorker() {
  const bundle = buildSync({
    entryPoints: ["src/worker/index.ts"],
    bundle: true,
    format: "esm",
    external: ["cloudflare:workers", "node:*"],
    write: false,
  });
  return new Miniflare({
    host: "127.0.0.1",
    port: 0,
    compatibilityDate: "2026-07-21",
    compatibilityFlags: ["nodejs_compat"],
    modules: true,
    script: bundle.outputFiles[0].text,
    durableObjects: { ROOMS: { className: "RoomDurableObject", useSQLite: true } },
    outboundService(request) {
      assert.equal(new URL(request.url).hostname, "cloudflare-dns.com");
      return Response.json({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34", TTL: 300 }] });
    },
    serviceBindings: {
      ASSETS(request) {
        const { pathname } = new URL(request.url);
        const asset = pathname === "/" ? "/index.html" : pathname;
        const types = { js: "text/javascript", css: "text/css", html: "text/html", png: "image/png", svg: "image/svg+xml" };
        const type = types[asset.split(".").pop()];
        if (!type || !/^\/(assets\/)?[a-zA-Z0-9_-]+\.\w+$/.test(asset)) return new Response(null, { status: 404 });
        return new Response(readFileSync("dist" + asset), { headers: { "Content-Type": type } });
      },
    },
  });
}

module.exports = { localWorker };
