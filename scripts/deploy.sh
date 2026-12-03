#!/usr/bin/env bash
# Stable, root-owned VPS entry point. SSH accepts exactly one full main SHA.
set -Eeuo pipefail
umask 077
export GIT_TERMINAL_PROMPT=0
[[ $# == 1 && $1 =~ ^[0-9a-f]{40}$ ]] || { echo 'usage: deploy.sh <40 lowercase hex SHA>' >&2; exit 2; }
sha=$1
# Only an administrator/test harness may override the base; the SSH wrapper
# supplies no environment or extra arguments.
base=${WFD_DEPLOY_BASE:-/opt/whats-for-dinner}
shared=$base/shared
repo=$base/repo.git
release=$base/releases/git-$sha
image=whats-for-dinner:git-$sha
baseline=whats-for-dinner:20261201T063244Z-snapshot
baseline_id=sha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97
project=wfd-preview
app=$project-app-1
caddy=$project-caddy-1
origin=git@github.com:Ambiel127/whats-for-dinner.git
public=https://106.12.130.25
phase=preflight
work=
log() { printf '[deploy %s %s] %s\n' "$sha" "$phase" "$*"; }
die() { log "$*" >&2; exit 1; }
finish() {
  rc=$?
  trap - EXIT
  [[ -z $work ]] || rm -rf -- "$work"
  if (( rc != 0 )); then
    log 'FAILED; successful state/current retained. Inspect app health; no automatic image/database rollback.' >&2
  fi
  exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
[[ -d $shared && -d $base/releases && -f $shared/env/production.env && -L $base/current && -d $base/current ]] || die 'Missing approved shared/env, releases or current layout'
exec 9>"$shared/deploy.lock"
flock -x 9
work=$(mktemp -d "$shared/.deploy.XXXXXX")
export GIT_SSH_COMMAND="ssh -i /root/.ssh/wfd_github_readonly -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UpdateHostKeys=no -o UserKnownHostsFile=$shared/github_known_hosts -o ConnectTimeout=10 -o ConnectionAttempts=1"

git_repo() { git --git-dir="$repo" "$@"; }
fresh_main() {
  git_repo fetch --no-tags "$origin" '+refs/heads/main:refs/remotes/origin/main'
  local head
  head=$(git_repo rev-parse --verify refs/remotes/origin/main)
  if [[ $head != "$sha" ]]; then
    log "SKIPPED: superseded main (now $head); no service/state/retention changes"
    exit 0
  fi
}
inspect() { docker inspect --format "$1" "$2"; }
health() { inspect '{{.State.Health.Status}}' "$app"; }
image_id() { docker image inspect --format '{{.Id}}' "$1"; }
verify_public() {
  local endpoint expected code
  for endpoint in / /api/health /api/inventory; do
    expected=200
    [[ $endpoint != /api/inventory ]] || expected=401
    code=$(curl --proto '=https' --tlsv1.2 --silent --show-error --output /dev/null --write-out '%{http_code}' --connect-timeout 10 --max-time 30 "$public$endpoint")
    [[ $code == "$expected" ]] || return 1
  done
}
check_resources() {
  local container service expected mounts
  for container in "$app" "$caddy"; do
    service=${container#"$project"-}; service=${service%-1}
    [[ $(inspect '{{index .Config.Labels "com.docker.compose.project"}}' "$container") == "$project" ]] || die 'Wrong Compose project'
    [[ $(inspect '{{index .Config.Labels "com.docker.compose.service"}}' "$container") == "$service" ]] || die 'Wrong Compose service'
    [[ $(inspect '{{.State.Running}}' "$container") == true ]] || die "$service not running; diagnose before retry"
    [[ $(inspect '{{range $name, $network := .NetworkSettings.Networks}}{{$name}}{{"\n"}}{{end}}' "$container") == "${project}_wfd" ]] || die 'Unexpected network'
    # Docker adds LF after the template's final LF. Strip trailing framing via
    # command substitution BEFORE sorting, or the empty row sorts to the front.
    mounts=$(inspect '{{range .Mounts}}{{if eq .Type "volume"}}{{.Name}}:{{.Destination}}{{"\n"}}{{end}}{{end}}' "$container")
    mounts=$(printf '%s\n' "$mounts" | sort)
    if [[ $service == app ]]; then
      expected=$(printf '%s\n' "${project}_wfd-data:/data" "${project}_wfd-backups:/backups" | sort)
    else
      expected=$(printf '%s\n' "${project}_wfd-caddy-data:/data" "${project}_wfd-caddy-config:/config" | sort)
    fi
    [[ $mounts == "$expected" ]] || die 'Unexpected persistent mounts; refusing empty/replacement volumes'
  done
  for volume in wfd-data wfd-backups wfd-caddy-data wfd-caddy-config; do
    [[ $(docker volume inspect --format '{{index .Labels "com.docker.compose.project"}}' "${project}_$volume") == "$project" ]] || die 'Missing/wrong existing volume'
  done
  docker network inspect "${project}_wfd" >/dev/null
}
caddy_identity() {
  local identity
  # Docker mount enumeration order is not stable. Keep the ID separate and
  # compare every complete mount row in a deterministic order, without deduping.
  identity=$(inspect '{{.Id}}{{"\n"}}{{range .Mounts}}{{.Type}}:{{.Source}}:{{.Destination}}:{{.RW}}{{"\n"}}{{end}}' "$caddy") || return
  printf '%s\n' "${identity%%$'\n'*}"
  printf '%s\n' "${identity#*$'\n'}" | LC_ALL=C sort
}
valid_version() { [[ $1 == "$baseline" || $1 =~ ^whats-for-dinner:git-[0-9a-f]{40}$ ]]; }
# State rows: image<TAB>image-id<TAB>UTC-success-time. newest first.
# Retired rows stay in the full ledger so failed tag cleanup is retried later.
validate_state() {
  local tag id stamp extra
  [[ -f $shared/successful.tsv && ! -L $shared/successful.tsv ]] || die 'Missing/unsafe success ledger'
  while IFS=$'\t' read -r tag id stamp extra; do
    valid_version "$tag" && [[ $id =~ ^sha256:[0-9a-f]{64}$ && $stamp =~ ^[0-9]{8}T[0-9]{6}Z$ && -z $extra ]] || die 'Invalid success ledger; refusing cleanup'
  done < "$shared/successful.tsv"
  [[ -s $shared/successful.tsv ]] || die 'Empty success ledger'
  [[ $(cut -f1 "$shared/successful.tsv" | sort -u | wc -l) == $(wc -l < "$shared/successful.tsv") ]] || die 'Duplicate ledger version'
}
phase=fetch
if [[ ! -d $repo ]]; then git init --bare "$repo"; fi
fresh_main
# Fetch the exact object as well; do not build a mutable branch checkout.
git_repo fetch --no-tags "$origin" "$sha"
[[ $(git_repo rev-parse --verify "$sha^{commit}") == "$sha" ]] || die 'Requested SHA is not a commit'
git_repo merge-base --is-ancestor "$sha" refs/remotes/origin/main || die 'Requested commit is not on main'
check_resources
caddy_before=$(caddy_identity)
old_id=$(inspect '{{.Image}}' "$app")
if [[ -e $shared/successful.tsv || -L $shared/successful.tsv ]]; then
  validate_state
  cp -- "$shared/successful.tsv" "$work/ledger"
  running_tag=$(inspect '{{.Config.Image}}' "$app")
  if [[ $running_tag =~ ^whats-for-dinner:git-([0-9a-f]{40})$ ]] && ! awk -F '\t' -v tag="$running_tag" '$1 == tag {found=1} END {exit !found}' "$work/ledger"; then
    running_sha=${BASH_REMATCH[1]}
    [[ $(health) == healthy ]] || die 'Unledgered managed app is not healthy; refusing replacement'
    [[ $(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$running_tag") == "$running_sha" ]] || die 'Unledgered managed app revision mismatch; refusing replacement'
    [[ $(image_id "$running_tag") == "$old_id" ]] || die 'Unledgered managed app image ID mismatch; refusing replacement'
    verify_public || die 'Unledgered managed app failed trusted HTTPS verification; refusing replacement'
    { printf '%s\t%s\t%s\n' "$running_tag" "$old_id" "$(date -u +%Y%m%dT%H%M%SZ)"; cat -- "$work/ledger"; } > "$work/ledger.next"
    mv -- "$work/ledger.next" "$work/ledger"
    log "Adopted verified running app into in-memory ledger: $running_tag"
  fi
else
  [[ $(health) == healthy && $old_id == "$baseline_id" && $(image_id "$baseline") == "$baseline_id" ]] || die 'First takeover requires verified healthy snapshot baseline'
  printf '%s\t%s\t%s\n' "$baseline" "$baseline_id" "$(date -u +%Y%m%dT%H%M%SZ)" > "$work/ledger"
fi
phase=build
# Always export from the requested commit, never from an existing dirty tree.
# Keep source releases for audit; no automated source/snapshot deletion.
if [[ ! -e $release ]]; then
  mkdir "$work/source"
  git_repo archive "$sha" | tar -x -C "$work/source"
  mv -- "$work/source" "$release"
fi
# Re-export to a fresh build directory even on retries; retained sources are not
# trusted as build input. This also avoids .env from a modified release.
mkdir "$work/build"
git_repo archive "$sha" | tar -x -C "$work/build"
diff -qr -- "$work/build" "$release" >/dev/null || die 'Retained release differs from exact SHA; investigate without rewriting audit sources'
if image_id "$image" >/dev/null 2>&1; then
  # Never overwrite a retained successful tag during a retry.
  [[ $(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image") == "$sha" ]] || die 'Existing image revision mismatch'
  log 'Reusing verified SHA image'
else
  docker build --label "org.opencontainers.image.revision=$sha" --build-arg VITE_API_MODE=live --build-arg DEBIAN_MIRROR=mirrors.tuna.tsinghua.edu.cn -t "$image" "$work/build"
fi
[[ $(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image") == "$sha" ]] || die 'Built image revision mismatch'
new_id=$(image_id "$image")
recorded_id=$(awk -F '\t' -v tag="$image" '$1 == tag {print $2}' "$work/ledger")
[[ -z $recorded_id || $recorded_id == "$new_id" ]] || die 'Retained tag changed image ID; refusing deployment'
# Persistent exact export for Compose labels/operator recovery; no ambient tag.
compose() {
  APP_IMAGE_TAG=git-$sha docker compose -p "$project" --env-file "$shared/env/production.env" --project-directory "$release" -f "$release/docker-compose.yml" "$@"
}
compose config --quiet
phase=backup
# Use the OLD compiled module, never buildApp/migrations and never copy a live
# WAL file. Retry only actual filename collisions, at most 3 wall-clock seconds.
docker exec -i "$app" node --input-type=module <<'BACKUP'
import Database from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { runBackup, backupFileName, verifyBackupFile } from '/app/dist/server/modules/backup/service.js';
const db = new Database('/data/app.db', { fileMustExist: true });
db.pragma('busy_timeout = 5000');
const log = { info() {}, warn() {}, error() {} };
try {
  for (let attempt = 0; ; attempt++) {
    const now = new Date();
    const candidate = '/backups/' + backupFileName(now);
    if (existsSync(candidate)) {
      if (attempt >= 3) throw new Error('backup filename collision retry exhausted');
      await setTimeout(1100);
      continue;
    }
    try {
      const file = await runBackup({ db, backupDir: '/backups', keep: 3, now: () => now, log });
      if (!verifyBackupFile(file).ok) throw new Error('backup integrity check failed');
      console.log('deployment backup verified');
      break;
    } catch (err) {
      if (attempt < 3 && err instanceof Error && /output file already exists/i.test(err.message)) {
        await setTimeout(1100);
        continue;
      }
      throw err;
    }
  }
} finally { db.close(); }
BACKUP
phase=pre-stop
fresh_main
check_resources
[[ $(caddy_identity) == "$caddy_before" && $(inspect '{{.Image}}' "$app") == "$old_id" ]] || die 'Running services changed during build'
phase=replace
log 'stop app → rm app → up app (Caddy and volumes untouched)'
compose stop app
compose rm -f app
compose up -d --no-deps --no-build --pull never --wait --wait-timeout 180 app
phase=verify
[[ $(health) == healthy && $(inspect '{{.Image}}' "$app") == "$new_id" ]] || die 'New app unhealthy or image identity mismatch'
check_resources
[[ $(caddy_identity) == "$caddy_before" ]] || die 'Caddy identity/mounts changed'
# No -k, redirects or insecure fallback. Require exact public status codes.
verify_public || die 'Public HTTPS verification failed'
phase=publish
# Publish the current pointer and ledger only after all gates. Both renames are
# atomic; if ledger publication fails, restore the old pointer before exiting.
printf '%s\t%s\t%s\n' "$image" "$new_id" "$(date -u +%Y%m%dT%H%M%SZ)" > "$work/next"
awk -F '\t' -v tag="$image" '$1 != tag' "$work/ledger" >> "$work/next"
old_current=$(readlink "$base/current")
ln -s "$release" "$work/current"
mv -Tf -- "$work/current" "$base/current"
if ! mv -f -- "$work/next" "$shared/successful.tsv"; then
  ln -s "$old_current" "$work/restore-current"
  mv -Tf -- "$work/restore-current" "$base/current"
  die 'Could not publish success ledger; current restored'
fi
phase=retention
# First three unique successful versions are retained, including current.
# Historical rows are audit + retry queue, NOT additional retained versions.
while IFS=$'\t' read -r tag id stamp; do
  valid_version "$tag" || die 'Invalid cleanup tag'
  if actual=$(image_id "$tag" 2>/dev/null); then
    if [[ $actual != "$id" || $actual == "$new_id" ]]; then
      log "WARNING: refusing to remove changed/current image $tag"
    elif ! docker image rm "$tag"; then
      log "WARNING: cleanup failed for $tag; will retry after next success"
    fi
  fi
  # First takeover had a legacy latest alias to baseline. Remove ONLY that
  # alias while it still names the verified retired baseline ID, never a newer
  # latest. Retry independently if snapshot tag removal already succeeded.
  if [[ $tag == "$baseline" && $id == "$baseline_id" && $id != "$new_id" ]]; then
    if latest_id=$(image_id whats-for-dinner:latest 2>/dev/null) && [[ $latest_id == "$baseline_id" ]]; then
      if ! docker image rm whats-for-dinner:latest; then
        log 'WARNING: legacy baseline latest cleanup failed; will retry after next success'
      fi
    fi
  fi
done < <(tail -n +4 "$shared/successful.tsv")
phase=done
log "SUCCESS image=$image id=$new_id; latest 3 successful versions retained"
