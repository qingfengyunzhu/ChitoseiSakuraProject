import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const WORKSPACE_ROOT = path.resolve(__dirname, "..", "..");
const YSM_GLB_SOURCE = path.join(WORKSPACE_ROOT, "模型制作", "ysm_characters", "output", "glb");

/**
 * Ensures both /assets/ysm_characters/*.glb and any legacy /assets/characters/*.glb
 * ALWAYS serve fresh YSM character models from ysm_characters/output/glb with no-cache in dev.
 */
function serveYsmCharacters(): Plugin {
  const handleGlb = (req: any, res: any, next: any) => {
    const cleanName = path.basename((req.url || "").split("?")[0]);
    if (!cleanName.endsWith(".glb")) return next();
    const filePath = path.join(YSM_GLB_SOURCE, cleanName);
    if (!fs.existsSync(filePath)) return next();
    res.setHeader("Content-Type", "model/gltf-binary");
    res.setHeader("Cache-Control", "no-store, must-revalidate");
    fs.createReadStream(filePath).pipe(res);
  };

  return {
    name: "serve-ysm-characters",
    configureServer(server) {
      server.middlewares.use("/assets/ysm_characters", handleGlb);
      server.middlewares.use("/assets/characters", handleGlb);
    },
  };
}

function rewritePortalRoutes(): Plugin {
  return {
    name: "rewrite-portal-routes",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const rawUrl = req.url || "/";
        const qIdx = rawUrl.indexOf("?");
        const pathname = (qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl).toLowerCase();
        const search = qIdx >= 0 ? rawUrl.slice(qIdx) : "";
        const isClubPortalPath =
          pathname === "/clubs" ||
          pathname === "/clubs/" ||
          (pathname.startsWith("/clubs/") && !pathname.includes(".")) ||
          pathname === "/party" ||
          pathname === "/party/" ||
          pathname === "/chatroom" ||
          pathname === "/chatroom/";
        if (isClubPortalPath) {
          req.url = `/bbs.html${search}`;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  clearScreen: false,
  plugins: [serveYsmCharacters(), rewritePortalRoutes()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3100",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://127.0.0.1:3100",
        ws: true,
      },
    },
  },
  build: {
    target: "es2022",
    outDir: "dist",
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        bbs: path.resolve(__dirname, "bbs.html"),
      },
    },
  },
});
