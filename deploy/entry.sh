#!/usr/bin/env bash
#
# The one command the CI deploy key is allowed to run (installed on the server
# as $APP_ROOT/bin/deploy and pinned with `command=` in authorized_keys).
#
# Fetches the repo, checks out the commit to deploy and hands over to
# deploy/deploy.sh from that same commit, so changes to the deploy script ship
# like any other change. CI passes the commit it tested as the SSH command; it
# is accepted only if it is on origin/main, so the key cannot deploy anything
# that was not merged. Without one (or when run by hand) it deploys the tip of
# origin/main, or $DEPLOY_REF if set.
set -Eeuo pipefail

APP_ROOT="${APP_ROOT:-$HOME/apps/card-designer}"
cd "$APP_ROOT/repo"
git fetch --quiet --prune origin

requested="${SSH_ORIGINAL_COMMAND:-}"
if [[ -n "$requested" ]]; then
  [[ "$requested" =~ ^[0-9a-f]{40}$ ]] || { echo "refusing: not a commit sha" >&2; exit 2; }
  git merge-base --is-ancestor "$requested" origin/main ||
    { echo "refusing: $requested is not on main" >&2; exit 2; }
  target="$requested"
else
  target="$(git rev-parse "${DEPLOY_REF:-origin/main}^{commit}")"
fi

git checkout --quiet --force --detach "$target"
# pipefail (set above) makes a failed deploy fail this command, not tee's success.
bash deploy/deploy.sh 2>&1 | tee -a "$APP_ROOT/deploy.log"
