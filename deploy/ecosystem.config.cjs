/**
 * PM2 processes for CardCraft. Used by deploy/deploy.sh via
 * `pm2 startOrReload ... --only <name>`.
 *
 *   cardcraft-edge  :8090 public — routes /api to the API, the rest to web
 *   cardcraft-web   127.0.0.1:8091 — next start
 *   cardcraft-api   :4100 (PORT in shared/server.env) — Nest
 *
 * Apps run from `current` symlinks. Node resolves the symlink when a process
 * starts, so a reload after deploy.sh switches `current` picks up the new
 * release without PM2 knowing release folders exist.
 *
 * Names are prefixed so they never collide with other projects on the same
 * PM2 (amarlink-backend runs alongside).
 */
const root = process.env.APP_ROOT || `${process.env.HOME}/apps/card-designer`;
const ports = {
  CARDCRAFT_WEB_PORT: process.env.CARDCRAFT_WEB_PORT || "8090",
  CARDCRAFT_WEB_INTERNAL_PORT: process.env.CARDCRAFT_WEB_INTERNAL_PORT || "8091",
  CARDCRAFT_API_PORT: process.env.CARDCRAFT_API_PORT || "4100",
};

module.exports = {
  apps: [
    {
      name: "cardcraft-api",
      cwd: `${root}/server/current`,
      script: "dist/main.js",
      env: { NODE_ENV: "production" },
      max_memory_restart: "500M",
      time: true,
    },
    {
      name: "cardcraft-web",
      cwd: `${root}/web/current`,
      script: "node_modules/next/dist/bin/next",
      args: `start -p ${ports.CARDCRAFT_WEB_INTERNAL_PORT} -H 127.0.0.1`,
      env: { NODE_ENV: "production" },
      max_memory_restart: "700M",
      time: true,
    },
    {
      name: "cardcraft-edge",
      cwd: `${root}/edge`,
      script: "edge.cjs",
      env: { NODE_ENV: "production", ...ports },
      max_memory_restart: "150M",
      time: true,
    },
  ],
};
