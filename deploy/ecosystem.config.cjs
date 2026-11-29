/**
 * PM2 processes for CardCraft. Used by deploy/deploy.sh via
 * `pm2 startOrReload ... --only <name>`.
 *
 * Both run from the `current` symlink. Node resolves the symlink when a
 * process starts, so a reload after deploy.sh switches `current` picks up the
 * new release without PM2 needing to know release folders exist.
 *
 * Names are prefixed so they never collide with other projects on the same
 * PM2 (amarlink-backend runs alongside).
 */
const root = process.env.APP_ROOT || `${process.env.HOME}/apps/card-designer`;
const webPort = process.env.CARDCRAFT_WEB_PORT || "8090";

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
      args: `start -p ${webPort} -H 0.0.0.0`,
      env: { NODE_ENV: "production" },
      max_memory_restart: "700M",
      time: true,
    },
  ],
};
