import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      miniflare: {
        outboundService(request) {
          const url = new URL(request.url);
          if (url.origin !== "https://cloudflare-dns.com" || url.pathname !== "/dns-query" || url.searchParams.get("type") !== "A") {
            throw new Error("Unexpected external request in test");
          }
          return Response.json({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34", TTL: 300 }] });
        },
      },
      wrangler: { configPath: "./wrangler.jsonc" },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
  },
});
