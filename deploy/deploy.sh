#!/usr/bin/env bash
#
# Deploys CardCraft on the server: the API (server/) and the web app (web/).
#
# Runs from the repo checkout under $APP_ROOT/repo, which deploy/entry.sh has
# already moved to the commit being deployed. Each side is deployed only when
# its folder (or deploy/) changed since that side was last deployed, so a
# frontend-only merge never restarts the API and vice versa. FORCE=1 deploys
# both regardless.
#
# Every build goes into its own release folder; `current` is switched only
# after the build succeeds, and switched back if the health check fails, so a
# broken commit never replaces a working site.
#
# Layout under $APP_ROOT (default ~/apps/card-designer):
#   repo/                      git clone used to fetch and export commits
#   shared/server.env          API environment, copied into each release
#   shared/web.env             build-time environment for the web app
#   {server,web}/releases/     one folder per deployed commit
#   {server,web}/current       symlink to the live release
#   {server,web}/DEPLOYED      commit sha of the live release
#   edge/edge.cjs              public proxy on :8090 (deploy/edge.cjs)
set -Eeuo pipefail

APP_ROOT="${APP_ROOT:-$HOME/apps/card-designer}"
REPO="$APP_ROOT/repo"
KEEP_RELEASES=3
API_HEALTH_URL="http://127.0.0.1:${CARDCRAFT_API_PORT:-4100}/api/health"
WEB_INTERNAL_URL="http://127.0.0.1:${CARDCRAFT_WEB_INTERNAL_PORT:-8091}/"
EDGE_URL="http://127.0.0.1:${CARDCRAFT_WEB_PORT:-8090}"
ECOSYSTEM="$REPO/deploy/ecosystem.config.cjs"

log() { printf '[%s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }
die() { log "ERROR: $*"; exit 1; }

cd "$REPO"
SHA="$(git rev-parse HEAD)"
STAMP="$(date -u +%Y%m%d%H%M%S)"

# One deploy at a time; a second one waits for the first rather than racing it.
exec 9>"$APP_ROOT/deploy.lock"
flock -w 1200 9 || die "timed out waiting for another deploy to finish"

# True when $1 has to be (re)deployed at $SHA: never deployed, FORCE=1, or
# any of the remaining paths changed since its last deploy.
needs_deploy() {
  local name="$1" marker="$APP_ROOT/$1/DEPLOYED" previous
  shift
  [[ "${FORCE:-0}" == 1 ]] && return 0
  [[ -f "$marker" ]] || return 0
  previous="$(cat "$marker")"
  [[ "$previous" == "$SHA" ]] && return 1
  git cat-file -e "${previous}^{commit}" 2>/dev/null || return 0
  ! git diff --quiet "$previous" "$SHA" -- "$@"
}

# Exports $side at $SHA into a fresh release folder and prints its path.
export_release() {
  local side="$1" dir="$APP_ROOT/$1/releases/${SHA:0:7}-$STAMP"
  mkdir -p "$dir"
  git archive "$SHA:$side" | tar -x -C "$dir"
  printf '%s' "$dir"
}

switch_current() {
  ln -sfn "$2" "$APP_ROOT/$1/current.next"
  mv -Tf "$APP_ROOT/$1/current.next" "$APP_ROOT/$1/current"
}

wait_for() {
  local url="$1" tries=30
  until curl -fsS -o /dev/null -m 5 "$url"; do
    tries=$((tries - 1))
    ((tries > 0)) || return 1
    sleep 2
  done
}

prune_releases() {
  local side="$1" live
  live="$(readlink -f "$APP_ROOT/$side/current")"
  ls -1dt "$APP_ROOT/$side/releases"/*/ 2>/dev/null | tail -n +$((KEEP_RELEASES + 1)) |
    while read -r old; do
      [[ "$(readlink -f "$old")" == "$live" ]] || rm -rf "$old"
    done
}

# (Re)starts one PM2 app from the ecosystem file. Delete-then-start rather
# than reload: these run in fork mode, where a reload is a restart anyway, and
# a reload would keep stale settings (a changed port or args) from the old
# definition.
pm2_restart() {
  pm2 delete "$1" >/dev/null 2>&1 || true
  pm2 start "$ECOSYSTEM" --only "$1" >/dev/null
}

# Switches $side to $dir, restarts it and checks $url; on failure goes back
# to the previous release (if there is one) and fails the deploy.
go_live() {
  local side="$1" app="$2" dir="$3" url="$4" previous=""
  [[ -L "$APP_ROOT/$side/current" ]] && previous="$(readlink -f "$APP_ROOT/$side/current")"

  switch_current "$side" "$dir"
  pm2_restart "$app"

  if wait_for "$url"; then
    printf '%s\n' "$SHA" >"$APP_ROOT/$side/DEPLOYED"
    log "$side is live at ${SHA:0:7}"
    return 0
  fi

  if [[ -n "$previous" ]]; then
    log "$side failed its health check; rolling back to $(basename "$previous")"
    switch_current "$side" "$previous"
    pm2_restart "$app"
  fi
  pm2 logs "$app" --lines 40 --nostream || true
  die "$side did not become healthy at $url"
}

deploy_server() {
  log "server: building ${SHA:0:7}"
  local dir
  dir="$(export_release server)"
  cp "$APP_ROOT/shared/server.env" "$dir/.env"
  (cd "$dir" && npm ci --no-audit --no-fund --loglevel=error && npm run build)
  go_live server cardcraft-api "$dir" "$API_HEALTH_URL"
  prune_releases server
}

deploy_web() {
  log "web: building ${SHA:0:7}"
  local dir
  dir="$(export_release web)"
  (
    cd "$dir"
    set -a
    # shellcheck disable=SC1091
    . "$APP_ROOT/shared/web.env"
    set +a
    npm ci --no-audit --no-fund --loglevel=error
    npm run build
  )
  go_live web cardcraft-web "$dir" "$WEB_INTERNAL_URL"
  prune_releases web
}

# The edge proxy is a single dependency-free file; no release folders needed.
deploy_edge() {
  mkdir -p "$APP_ROOT/edge"
  cp "$REPO/deploy/edge.cjs" "$APP_ROOT/edge/edge.cjs"
  pm2_restart cardcraft-edge
  wait_for "$EDGE_URL/" || die "edge proxy did not start on $EDGE_URL"
  printf '%s\n' "$SHA" >"$APP_ROOT/edge/DEPLOYED"
  log "edge is live at ${SHA:0:7}"
}

log "deploying ${SHA:0:7} ($(git log -1 --format=%s "$SHA"))"
deployed_any=0

# The API goes first: a new frontend may depend on a new endpoint.
if needs_deploy server server deploy; then deploy_server; deployed_any=1; else log "server: unchanged, skipped"; fi
if needs_deploy web web deploy; then deploy_web; deployed_any=1; else log "web: unchanged, skipped"; fi
if needs_deploy edge deploy/edge.cjs deploy/ecosystem.config.cjs; then deploy_edge; deployed_any=1; else log "edge: unchanged, skipped"; fi

if ((deployed_any)); then
  # Remember the process list so everything comes back after a reboot.
  pm2 save >/dev/null
  wait_for "$EDGE_URL/api/health" || die "the site is up but /api does not reach the API"
fi
log "done"
