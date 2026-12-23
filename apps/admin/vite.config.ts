import fs from "node:fs";
import { DEFAULT_SITE_NAME } from "../../packages/ui/home/content.mjs";
import path from "node:path";
import { defineConfig, loadEnv } from "vite";
import dayjs from "dayjs";
import pkg from "./package.json";
import createVitePlugins from "./vite/plugins";
import { licenseAssets } from "../../scripts/lib/license-assets.mjs";

// https://vitejs.dev/config/
export default ({ mode, command }) => {
  const env = loadEnv(mode, process.cwd());
  const title = env.VITE_APP_TITLE?.trim();
  // 全局 scss 资源
  const scssResources = [];
  fs.readdirSync("src/assets/styles/resources").forEach((dirname) => {
    if (fs.statSync(`src/assets/styles/resources/${dirname}`).isFile()) {
      scssResources.push(`@use "src/assets/styles/resources/${dirname}" as *;`);
    }
  });
  return defineConfig({
    base: env.VITE_BASE_PATH,
    // 开发服务器选项 https://cn.vitejs.dev/config/#server-options
    server: {
      host: "127.0.0.1",
      open: true,
      port: 12003,
      proxy: {
        "/proxy": {
          target: env.VITE_APP_API_BASEURL,
          changeOrigin: command === "serve" && env.VITE_OPEN_PROXY === "true",
          rewrite: (path) => path.replace(/\/proxy/, ""),
        },
      },
    },
    // 构建选项 https://cn.vitejs.dev/config/#server-fsserve-root
    build: {
      // outDir: mode === "production" ? "dist" : `dist-${mode}`,
      outDir: "admin-dist",
      sourcemap: env.VITE_BUILD_SOURCEMAP === "true",
      minify: true,
      reportCompressedSize: false,
      commonjsOptions: {
        ignoreTryCatch: false,
      },
    },
    define: {
      "import.meta.env.VITE_APP_TITLE": JSON.stringify(
        !title || title === "OpenFlower Admin" ? `${DEFAULT_SITE_NAME} Admin` : title,
      ),
      ...(command === "serve" && env.VITE_OPEN_PROXY === "true"
        ? { "import.meta.env.VITE_APP_API_BASEURL": JSON.stringify("/proxy") }
        : {}),
      __SYSTEM_INFO__: JSON.stringify({
        pkg: {
          version: pkg.version,
          dependencies: pkg.dependencies,
          devDependencies: pkg.devDependencies,
        },
        lastBuildTime: dayjs().format("YYYY-MM-DD HH:mm:ss"),
      }),
    },
    plugins: [licenseAssets(), ...createVitePlugins(env, command === "build")],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
        "#": path.resolve(__dirname, "src/types"),
      },
    },
    css: {
      preprocessorOptions: {
        scss: {
          loadPaths: [process.cwd()],
          additionalData: scssResources.join(""),
        },
      },
    },
  });
};
