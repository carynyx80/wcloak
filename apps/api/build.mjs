// Bundles src/index.ts into dist/index.js. Workspace packages (@qcloak/*, shipped as
// TypeScript source) are inlined; every other bare import stays external and is
// resolved from this app's node_modules at runtime.
import { build } from "esbuild";

const externalizeNodeModules = {
  name: "externalize-node-modules",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.path.startsWith("@qcloak/")) return undefined;
      return { path: args.path, external: true };
    });
  },
};

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  logLevel: "warning",
  plugins: [externalizeNodeModules],
});
