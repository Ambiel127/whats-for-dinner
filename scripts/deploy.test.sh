#!/usr/bin/env bash
# Isolated protocol tests. No real git network, Docker, curl, SSH, or production.
set -Eeuo pipefail
script=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/deploy.sh
for tool in python3 flock tar diff; do command -v "$tool" >/dev/null; done
export WFD_TEST_NODE=${WFD_TEST_NODE:-node}
command -v "$WFD_TEST_NODE" >/dev/null
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
mkdir "$root/bin"
cat > "$root/bin/fake" <<'PY'
#!/usr/bin/env python3
import io, json, os, pathlib, subprocess, sys, tarfile, time
r = pathlib.Path(os.environ['TEST_ROOT'])
args = sys.argv[1:]
cmd = pathlib.Path(sys.argv[0]).name
with (r/'calls').open('a') as f: f.write(cmd + ' ' + ' '.join(args) + '\n')
state = json.loads((r/'docker.json').read_text())
mode = (r/'mode').read_text().strip()
def save(): (r/'docker.json').write_text(json.dumps(state))
def fail(): sys.exit(1)
def ident(tag): return 'sha256:' + tag.removeprefix('whats-for-dinner:git-').ljust(64, '0')
if cmd == 'git':
    if args[0] == 'init':
        pathlib.Path(args[-1]).mkdir(); sys.exit(0)
    args = args[1:]
    if args[0] == 'fetch':
        n = int((r/'fetch-count').read_text()) + 1
        (r/'fetch-count').write_text(str(n))
        if mode == 'fetch-fail': fail()
        if mode == 'prestop-stale' and n >= 3: (r/'main').write_text('b'*40)
    elif args[0] == 'rev-parse':
        if args[-1] == 'refs/remotes/origin/main': print((r/'main').read_text().strip())
        else: print('e'*40 if mode == 'wrong-object' else args[-1].split('^')[0])
    elif args[0] == 'merge-base':
        if mode == 'not-ancestor': fail()
    elif args[0] == 'archive':
        if args[1] != (r/'requested').read_text().strip(): fail()
        # Only test fixtures, generated on the fly from the requested object.
        with tarfile.open(fileobj=sys.stdout.buffer, mode='w|') as t:
            for name in ['docker-compose.yml', 'Dockerfile', 'source-sha']:
                data = args[1].encode()
                info = tarfile.TarInfo(name); info.size = len(data)
                t.addfile(info, io.BytesIO(data))
    else: raise Exception(args)
elif cmd == 'docker':
    if args[0] == 'inspect':
        fmt, container = args[2], args[3]
        app = container.endswith('-app-1')
        if app and not state['exists']: fail()
        if 'com.docker.compose.project' in fmt: print('wrong' if mode == 'wrong-project' else 'wfd-preview')
        elif 'com.docker.compose.service' in fmt: print('app' if app else 'caddy')
        elif '.State.Running' in fmt: print('true')
        elif '.State.Health.Status' in fmt: print('unhealthy' if mode == 'adopt-unhealthy' else state['health'])
        elif 'NetworkSettings' in fmt: print('wfd-preview_wfd')
        elif fmt == '{{.Image}}': print(state['running'])
        elif fmt == '{{.Config.Image}}': print(state.get('running_tag', 'whats-for-dinner:20261201T063244Z-snapshot'))
        elif fmt.startswith('{{.Id}}'):
            n = state.get('caddy_checks', 0) + 1
            state['caddy_checks'] = n; save()
            cid = 'caddy-id'
            mounts = [
                'bind:/protected-snapshot/Caddyfile:/etc/caddy/Caddyfile:false',
                'volume:/var/lib/docker/volumes/wfd-preview_wfd-caddy-data/_data:/data:true',
                'volume:/var/lib/docker/volumes/wfd-preview_wfd-caddy-config/_data:/config:true',
            ]
            stage = 'prestop' if n == 2 else 'verify' if n == 3 else 'initial'
            if mode == 'caddy-order-' + stage: mounts.reverse()
            prefix = 'caddy-identity-' + stage + '-'
            if mode.startswith(prefix):
                change = mode.removeprefix(prefix)
                if change == 'id': cid = 'replacement-caddy-id'
                elif change == 'type': mounts[0] = mounts[0].replace('bind:', 'volume:', 1)
                elif change == 'source': mounts[0] = mounts[0].replace('/protected-snapshot/', '/other-snapshot/')
                elif change == 'destination': mounts[0] = mounts[0].replace(':/etc/caddy/Caddyfile:', ':/etc/caddy/other:')
                elif change == 'rw': mounts[0] = mounts[0].replace(':false', ':true')
                elif change == 'missing': mounts.pop()
                elif change == 'extra': mounts.append('bind:/other:/extra:false')
                elif change == 'duplicate': mounts.append(mounts[0])
                elif change == 'inspect-fail': fail()
                else: raise Exception(change)
            # Support the old format too, so ordering regressions fail before the fix.
            if '.RW}};' in fmt: print(cid + ' ' + ';'.join(mounts) + ';')
            else: print(cid + '\n' + '\n'.join(mounts) + '\n')
        elif '.Mounts' in fmt:
            names = ['wfd-data:/data', 'wfd-backups:/backups'] if app else ['wfd-caddy-data:/data', 'wfd-caddy-config:/config']
            names = ['wfd-preview_' + n for n in names]
            if mode == 'wrong-volumes' or (mode == 'wrong-caddy-volumes' and not app): names[0] = 'wrong_' + names[0]
            mount_mode = mode.removeprefix('caddy-') if not app else mode
            if mount_mode == 'missing-volume': names.pop()
            if mount_mode == 'extra-volume': names.append('unexpected:/extra')
            if mount_mode == 'duplicate-volume': names.append(names[0])
            if mount_mode == 'embedded-blank-volume': names.insert(1, '')
            if mount_mode == 'wrong-destination': names[0] += '-wrong'
            if mount_mode == 'inspect-mounts-fail': fail()
            # Each template row ends in LF; Docker inspect adds its own LF.
            # Real VPS output: app 61 bytes, Caddy 71 bytes, both end in LF LF.
            print('\n'.join(names) + '\n')
        else: raise Exception(fmt)
    elif args[:2] == ['image', 'inspect']:
        tag = args[-1]
        if tag not in state['images']: fail()
        print(state['images'][tag]['revision'] if 'revision' in args[3] else state['images'][tag]['id'])
    elif args[:2] == ['image', 'rm']:
        if mode == 'cleanup-fail': fail()
        del state['images'][args[-1]]; save()
    elif args[:2] == ['volume', 'inspect']: print('wfd-preview')
    elif args[:2] == ['network', 'inspect']: pass
    elif args[0] == 'build':
        build_args = [args[i+1] for i,x in enumerate(args[:-1]) if x == '--build-arg']
        if build_args.count('DEBIAN_MIRROR=mirrors.tuna.tsinghua.edu.cn') != 1: fail()
        if mode == 'build-fail': fail()
        if mode == 'block-build':
            (r/'building').touch()
            for _ in range(400):
                if (r/'unblock').exists(): break
                time.sleep(.025)
            else: fail()
        tag = args[args.index('-t')+1]
        sha = tag.split('git-')[1]
        if args[args.index('--label')+1] != 'org.opencontainers.image.revision='+sha: fail()
        state['images'][tag] = {'id': ident(tag), 'revision': 'wrong' if mode == 'revision-fail' else sha}; save()
    elif args[0] == 'exec':
        body = sys.stdin.read()
        if mode == 'backup-fail': fail()
        # Execute the REAL embedded JS control flow with module/clock stubs.
        # This tests bounded collisions separately from the old compiled module.
        body = '\n'.join(x for x in body.splitlines() if not x.startswith('import '))
        shim = '''
let collisions = 0, vacuums = 0, waits = 0;
const mode = %s;
class Database { pragma() {} close() {} }
const backupFileName = () => 'app-stamp.db';
const existsSync = () => mode === 'collision-exhausted' || (mode === 'collision' && collisions++ === 0);
const setTimeout = async (ms) => { if(ms !== 1100) throw Error('unexpected delay'); waits++; };
const runBackup = async () => {
  vacuums++;
  if (mode === 'collision-race' && vacuums === 1) throw Error('output file already exists');
  return '/backups/verified.db';
};
const verifyBackupFile = () => ({ok: mode !== 'backup-integrity'});
''' % json.dumps(mode)
        result = subprocess.run([os.environ['WFD_TEST_NODE'], '--input-type=module'], input=shim+body+"\nconsole.log('backup-control', vacuums, waits);", text=True, capture_output=True)
        with (r/'calls').open('a') as f: f.write(result.stdout + result.stderr)
        if result.returncode: sys.exit(result.returncode)
    elif args[0] == 'compose':
        assert args[args.index('-p')+1] == 'wfd-preview'
        assert args[args.index('--env-file')+1].endswith('/shared/env/production.env')
        action_index = next(i for i,x in enumerate(args) if x in ['config', 'stop', 'rm', 'up'])
        options = args[:action_index]
        files = [options[i+1] for i,x in enumerate(options) if x == '-f']
        restoring = len(files) == 2
        if restoring:
            assert args[args.index('--project-directory')+1].endswith('/releases/20261201T063244Z-snapshot')
            assert 'image: whats-for-dinner:20261201T063244Z-snapshot' in pathlib.Path(files[1]).read_text()
        else:
            assert args[args.index('--project-directory')+1].endswith('/releases/git-'+(r/'requested').read_text().strip())
        action = args[action_index:]
        if action == ['config', '--quiet']: pass
        elif action == ['stop', 'app']:
            if mode == 'stop-fail': fail()
        elif action == ['rm', '-f', 'app']:
            if mode == 'rm-fail': fail()
            state['exists'] = False; save()
        elif action == ['up', '-d', '--no-deps', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '180', 'app']:
            if mode == 'up-fail': fail()
            tag = 'whats-for-dinner:20261201T063244Z-snapshot' if restoring else 'whats-for-dinner:'+os.environ['APP_IMAGE_TAG']
            state.update(exists=True, running=state['images'][tag]['id'], health='unhealthy' if mode == 'health-fail' else 'healthy')
            save()
        else: raise Exception(action)
    else: raise Exception(args)
elif cmd == 'curl':
    if mode in ['tls-fail', 'adopt-https-fail']: sys.exit(60)
    print('500' if mode == 'http-fail' else '401' if args[-1].endswith('/api/inventory') else '200', end='')
else: raise Exception(cmd)
PY
chmod +x "$root/bin/fake"
for cmd in git docker curl; do ln -s fake "$root/bin/$cmd"; done
export PATH="$root/bin:$PATH"
a=$(printf 'a%.0s' {1..40}); b=$(printf 'b%.0s' {1..40})
c=$(printf 'c%.0s' {1..40}); d=$(printf 'd%.0s' {1..40})
new_case() {
  export TEST_ROOT=$root/case-$1
  export WFD_DEPLOY_BASE=$TEST_ROOT/base
  mkdir -p "$WFD_DEPLOY_BASE/shared/env" "$WFD_DEPLOY_BASE/releases/protected-snapshot"
  touch "$WFD_DEPLOY_BASE/shared/env/production.env" "$TEST_ROOT/calls"
  mkdir "$WFD_DEPLOY_BASE/releases/20261201T063244Z-snapshot"
  printf 'services:\n  app:\n    image: whats-for-dinner:latest\n' > "$WFD_DEPLOY_BASE/releases/20261201T063244Z-snapshot/docker-compose.yml"
  ln -s "$WFD_DEPLOY_BASE/releases/protected-snapshot" "$WFD_DEPLOY_BASE/current"
  echo 0 > "$TEST_ROOT/fetch-count"
  echo normal > "$TEST_ROOT/mode"
  python3 - <<'PY'
import json, os, pathlib
r = pathlib.Path(os.environ['TEST_ROOT'])
id = 'sha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97'
(r/'docker.json').write_text(json.dumps({'exists': True, 'running': id, 'health': 'healthy', 'images': {
'whats-for-dinner:20261201T063244Z-snapshot': {'id': id, 'revision': ''},
'whats-for-dinner:latest': {'id': id, 'revision': ''},
'unrelated:keep': {'id': 'other', 'revision': ''}}}))
PY
}
request() { printf '%s' "$1" > "$TEST_ROOT/main"; printf '%s' "$1" > "$TEST_ROOT/requested"; }
run_ok() { bash "$script" "$1" > "$TEST_ROOT/output" 2>&1 || { cat "$TEST_ROOT/output"; exit 1; }; }
run_fail() { if bash "$script" "$1" > "$TEST_ROOT/output" 2>&1; then cat "$TEST_ROOT/output"; echo 'Expected failure' >&2; exit 1; fi; }
no_replace() { ! grep -Eq 'docker compose .* (stop|rm|up) ' "$TEST_ROOT/calls"; }
unchanged() {
  [[ $(readlink "$WFD_DEPLOY_BASE/current") == "$WFD_DEPLOY_BASE/releases/protected-snapshot" ]]
  [[ ! -e $WFD_DEPLOY_BASE/shared/successful.tsv ]]
  ! grep -q '^docker image rm ' "$TEST_ROOT/calls"
}
passed=0
pass() { passed=$((passed+1)); printf 'ok %d - %s\n' "$passed" "$*"; }
new_case input; request "$a"
for invalid in main '' 'aaa;id' "${a^^}" " $a"; do run_fail "$invalid"; done
if bash "$script" "$a" extra > /dev/null 2>&1; then exit 1; fi
[[ ! -s $TEST_ROOT/calls ]]; pass 'strict single lowercase full SHA'
new_case docker-mount-shape; request "$a"
python3 - <<'PY'
import subprocess
fmt = r'{{range .Mounts}}{{if eq .Type "volume"}}{{.Name}}:{{.Destination}}{{"\n"}}{{end}}{{end}}'
for service, size in [('app', 61), ('caddy', 71)]:
    raw = subprocess.check_output(['docker', 'inspect', '--format', fmt, 'wfd-preview-'+service+'-1'])
    assert len(raw) == size and raw.endswith(b'\n\n'), repr(raw)
    assert subprocess.run(['sort'], input=raw, capture_output=True, check=True).stdout.startswith(b'\n')
PY
run_ok "$a"
pass 'real Docker mount output framing (app 61/Caddy 71 bytes) passes strict checks through publish'
for stage in prestop verify; do
  new_case "caddy-order-$stage"; request "$a"; echo "caddy-order-$stage" > "$TEST_ROOT/mode"
  run_ok "$a"
  [[ $(readlink "$WFD_DEPLOY_BASE/current") == "$WFD_DEPLOY_BASE/releases/git-$a" ]]
  grep -q "^whats-for-dinner:git-$a" "$WFD_DEPLOY_BASE/shared/successful.tsv"
  pass "Caddy mount enumeration reordering at $stage preserves identity and publishes"
  for change in id type source destination rw missing extra duplicate inspect-fail; do
    mode=caddy-identity-$stage-$change
    new_case "$mode"; request "$a"; echo "$mode" > "$TEST_ROOT/mode"
    run_fail "$a"; unchanged
    if [[ $stage == prestop ]]; then
      no_replace
      grep -q 'Running services changed during build' "$TEST_ROOT/output"
    else
      grep -q ' up -d ' "$TEST_ROOT/calls"
      grep -q 'Caddy identity/mounts changed' "$TEST_ROOT/output"
    fi
    pass "$mode rejects without publishing or cleanup"
  done
done
for mode in fetch-fail wrong-object not-ancestor wrong-project wrong-volumes wrong-caddy-volumes missing-volume extra-volume duplicate-volume embedded-blank-volume wrong-destination inspect-mounts-fail caddy-missing-volume caddy-extra-volume caddy-duplicate-volume caddy-embedded-blank-volume caddy-wrong-destination caddy-inspect-mounts-fail build-fail revision-fail backup-fail backup-integrity collision-exhausted; do
  new_case "$mode"; request "$a"; echo "$mode" > "$TEST_ROOT/mode"
  run_fail "$a"; no_replace; unchanged
  case $mode in
    *volume*|*wrong-destination|*inspect-mounts-fail) ! grep -q '^docker build ' "$TEST_ROOT/calls" ;;
  esac
  pass "$mode preserves original service/state/images"
done
for mode in stale prestop-stale; do
  new_case "$mode"; request "$a"
  if [[ $mode == stale ]]; then echo "$b" > "$TEST_ROOT/main"; else echo "$mode" > "$TEST_ROOT/mode"; fi
  run_ok "$a"; no_replace; unchanged
  grep -q SKIPPED "$TEST_ROOT/output"
  pass "$mode skips without build/replacement/state/retention"
done
for mode in stop-fail rm-fail up-fail health-fail tls-fail http-fail; do
  new_case "$mode"; request "$a"; echo "$mode" > "$TEST_ROOT/mode"
  run_fail "$a"; unchanged
  pass "$mode never publishes or cleans successful versions"
done
for mode in collision collision-race; do
  new_case "$mode"; request "$a"; echo "$mode" > "$TEST_ROOT/mode"
  run_ok "$a"
  if [[ $mode == collision ]]; then grep -q 'backup-control 1 1' "$TEST_ROOT/calls"; else grep -q 'backup-control 2 1' "$TEST_ROOT/calls"; fi
  pass "$mode real embedded JS retries only bounded filename conflict"
done
new_case order; request "$a"; run_ok "$a"
python3 - <<'PY'
import os, pathlib
r = pathlib.Path(os.environ['TEST_ROOT']); lines = (r/'calls').read_text().splitlines()
def pos(text): return next(i for i,x in enumerate(lines) if text in x)
build_calls = [x for x in lines if x.startswith('docker build ')]
assert len(build_calls) == 1
assert ' --build-arg DEBIAN_MIRROR=mirrors.tuna.tsinghua.edu.cn ' in build_calls[0]
assert pos('docker build ') < pos('docker exec ') < pos(' stop app') < pos(' rm -f app') < pos(' up -d ') < pos('curl ')
assert sum('git ' in x and 'fetch --no-tags git@github.com:Ambiel127/whats-for-dinner.git ' in x for x in lines) == 3
assert any(x.endswith('fetch --no-tags git@github.com:Ambiel127/whats-for-dinner.git '+'a'*40) for x in lines)
assert not any('down' in x or 'prune' in x or 'volume rm' in x for x in lines)
assert all('caddy' not in x for x in lines if x.startswith('docker compose '))
assert (r/'base/shared/successful.tsv').read_text().splitlines()[1].startswith('whats-for-dinner:20261201T063244Z-snapshot\t')
PY
pass 'exact fetch, OCI revision, build→old compiled backup→stop→rm→up→health/HTTPS; baseline retained'
for sha in "$b" "$c" "$d"; do request "$sha"; run_ok "$sha"; done
python3 - <<'PY'
import json, os, pathlib
r = pathlib.Path(os.environ['TEST_ROOT']); state = json.loads((r/'docker.json').read_text())
assert set(state['images']) == {'unrelated:keep', *('whats-for-dinner:git-'+x*40 for x in 'bcd')}
assert (r/'base/current').resolve().name == 'git-'+'d'*40
assert (r/'base/releases/protected-snapshot').exists()
assert len(list((r/'base/releases').iterdir())) == 6
PY
pass '4 successes retain exactly last 3 application versions; unrelated images and all sources preserved'
# Reconcile a healthy managed app absent from a pre-existing ledger.
new_case adoption; request "$b"; run_ok "$b"
python3 - <<'PY'
import json, os, pathlib
r=pathlib.Path(os.environ['TEST_ROOT']); p=r/'docker.json'; s=json.loads(p.read_text())
old='whats-for-dinner:git-'+'a'*40; running='whats-for-dinner:git-'+'b'*40
s['running_tag']=running; s['running']='sha256:'+'b'*40+'0'*24
s['images'][running]={'id':s['running'],'revision':'b'*40}
s['images'][old]={'id':'sha256:'+'a'*40+'0'*24,'revision':'a'*40}
ledger=r/'base/shared/successful.tsv'
ledger.write_text(old+'\t'+'sha256:'+'a'*40+'0'*24+'\t20261201T010000Z\n'+'whats-for-dinner:20261201T063244Z-snapshot\tsha256:c8735878eb9105c0ec8e4a568524b528a70dd6b0e71ca6c3ad2cf57aa987ec97\t20261201T000000Z\n')
p.write_text(json.dumps(s))
PY
cp "$WFD_DEPLOY_BASE/shared/successful.tsv" "$TEST_ROOT/original-ledger"
request "$c"; run_ok "$c"
python3 - <<'PY'
import json, os, pathlib
r=pathlib.Path(os.environ['TEST_ROOT']); rows=(r/'base/shared/successful.tsv').read_text().splitlines(); tags=[x.split('\t')[0] for x in rows]
assert tags[:3]==['whats-for-dinner:git-'+'c'*40,'whats-for-dinner:git-'+'b'*40,'whats-for-dinner:git-'+'a'*40], tags
assert 'whats-for-dinner:20261201T063244Z-snapshot' not in json.loads((r/'docker.json').read_text())['images']
PY
pass 'healthy unledgered current SHA is published second; only oldest is cleaned'
for mode in adopt-unhealthy adopt-revision-fail adopt-image-id-fail adopt-https-fail wrong-volumes; do
  cp "$TEST_ROOT/original-ledger" "$WFD_DEPLOY_BASE/shared/successful.tsv"
  request "$c"
  : > "$TEST_ROOT/calls"
  python3 - "$mode" <<'PY'
import json, os, pathlib, sys
r=pathlib.Path(os.environ['TEST_ROOT']); p=r/'docker.json'; s=json.loads(p.read_text())
old='whats-for-dinner:git-'+'a'*40; running='whats-for-dinner:git-'+'b'*40
s['running_tag']=running; s['running']='sha256:'+'b'*40+'0'*24
s['health']='unhealthy' if sys.argv[1]=='adopt-unhealthy' else 'healthy'
s['images'][running]={'id':'sha256:'+'f'*64 if sys.argv[1]=='adopt-image-id-fail' else s['running'],'revision':'wrong' if sys.argv[1]=='adopt-revision-fail' else 'b'*40}
p.write_text(json.dumps(s)); (r/'mode').write_text(sys.argv[1])
PY
  run_fail "$c"; no_replace
  cmp -s "$TEST_ROOT/original-ledger" "$WFD_DEPLOY_BASE/shared/successful.tsv"
  pass "$mode refuses adoption and preserves persisted ledger"
done
echo normal > "$TEST_ROOT/mode"
request "$d"; run_ok "$d"
[[ $(grep -c "^whats-for-dinner:git-$d" "$WFD_DEPLOY_BASE/shared/successful.tsv") == 1 ]]
pass 'repeat SHA reuses verified image without duplicate ledger rows'
# Existing ledger/image is not enough to skip checking an unhealthy container.
python3 - <<'PY'
import json, os, pathlib
p = pathlib.Path(os.environ['TEST_ROOT'])/'docker.json'; s = json.loads(p.read_text()); s['health'] = 'unhealthy'; p.write_text(json.dumps(s))
PY
: > "$TEST_ROOT/calls"
run_ok "$d"
grep -q ' stop app' "$TEST_ROOT/calls"
grep -q ' rm -f app' "$TEST_ROOT/calls"
grep -q ' up -d ' "$TEST_ROOT/calls"
pass 'unhealthy existing SHA runs recovery flow, not a ledger-only no-op'
cp "$WFD_DEPLOY_BASE/shared/successful.tsv" "$TEST_ROOT/good-ledger"
echo -e 'unrelated:keep\tsha256:bad\tbad' >> "$WFD_DEPLOY_BASE/shared/successful.tsv"
: > "$TEST_ROOT/calls"; run_fail "$d"; no_replace
! grep -q '^docker image rm ' "$TEST_ROOT/calls"
pass 'polluted ledger refused before destructive actions'
new_case cleanup; request "$a"; run_ok "$a"; request "$b"; run_ok "$b"
echo cleanup-fail > "$TEST_ROOT/mode"; request "$c"; run_ok "$c"
grep -q WARNING "$TEST_ROOT/output"
echo normal > "$TEST_ROOT/mode"; request "$c"; run_ok "$c"
! grep -q '20261201T063244Z-snapshot' <(python3 -c 'import os,json;print(json.load(open(os.environ["TEST_ROOT"]+"/docker.json"))["images"])')
pass 'cleanup failure warns after success; subsequent success retries targeted cleanup'
new_case newer-latest; request "$a"; run_ok "$a"; request "$b"; run_ok "$b"
python3 - <<'PY'
import json, os, pathlib
p = pathlib.Path(os.environ['TEST_ROOT'])/'docker.json'; s = json.loads(p.read_text())
s['images']['whats-for-dinner:latest'] = dict(s['images']['whats-for-dinner:git-'+'b'*40]); p.write_text(json.dumps(s))
PY
request "$c"; : > "$TEST_ROOT/calls"; run_ok "$c"
! grep -q '^docker image rm whats-for-dinner:latest$' "$TEST_ROOT/calls"
pass 'retiring baseline only removes legacy latest if ID still equals baseline; newer latest untouched'
new_case missing-after-up; request "$a"; echo up-fail > "$TEST_ROOT/mode"; run_fail "$a"
echo normal > "$TEST_ROOT/mode"; : > "$TEST_ROOT/calls"; run_fail "$a"; no_replace; unchanged
pass 'missing app after failed up fails closed pending operator compatibility recovery'
new_case first-tls-recovery; request "$a"; echo tls-fail > "$TEST_ROOT/mode"; run_fail "$a"; unchanged
# First failed candidate is running, but no baseline success ledger exists.
echo normal > "$TEST_ROOT/mode"; : > "$TEST_ROOT/calls"; run_fail "$a"; no_replace
grep -q 'First takeover requires verified healthy snapshot baseline' "$TEST_ROOT/output"
# Execute the actual documented two-file Compose recovery, not a state shortcut.
python3 - "$script" <<'PY'
import os, pathlib, sys
r = pathlib.Path(os.environ['TEST_ROOT'])
doc = pathlib.Path(sys.argv[1]).parent.parent/'DEPLOYMENT.md'
body = doc.read_text().split('```bash\n# Baseline recovery:', 1)[1].split('\n```', 1)[0]
body = '# Baseline recovery:' + body
body = body.replace('base=/opt/whats-for-dinner', 'base="$WFD_DEPLOY_BASE"')
(r/'restore.sh').write_text(body+'\n')
PY
: > "$TEST_ROOT/calls"
if SCHEMA_COMPATIBLE=no bash "$TEST_ROOT/restore.sh" > "$TEST_ROOT/recovery-output" 2>&1; then exit 1; fi
no_replace
SCHEMA_COMPATIBLE=yes bash "$TEST_ROOT/restore.sh" > "$TEST_ROOT/recovery-output" 2>&1 || { cat "$TEST_ROOT/recovery-output"; exit 1; }
grep -q ' -f .* -f .* stop app' "$TEST_ROOT/calls"
[[ ! -e $WFD_DEPLOY_BASE/shared/successful.tsv ]]
run_ok "$a"
grep -q "^whats-for-dinner:git-$a" "$WFD_DEPLOY_BASE/shared/successful.tsv"
pass 'first candidate TLS failure fails closed; documented ID/schema-guarded baseline override allows full SHA retry'
new_case lock; request "$a"; echo block-build > "$TEST_ROOT/mode"
bash "$script" "$a" > "$TEST_ROOT/first-output" 2>&1 & first=$!
for _ in {1..400}; do [[ ! -e $TEST_ROOT/building ]] || break; sleep .025; done
[[ -e $TEST_ROOT/building ]]
bash "$script" "$a" > "$TEST_ROOT/second-output" 2>&1 & second=$!
sleep .3
# Second process cannot enter fetch while the first holds flock through build.
[[ $(cat "$TEST_ROOT/fetch-count") == 2 ]]
echo "$b" > "$TEST_ROOT/main"; touch "$TEST_ROOT/unblock"
wait "$first"; wait "$second"
no_replace; unchanged
grep -q SKIPPED "$TEST_ROOT/first-output"; grep -q SKIPPED "$TEST_ROOT/second-output"
pass 'real flock serializes requests; updated main cannot be overwritten by queued old SHA'
printf 'All %d isolated deployment protocol checks passed.\n' "$passed"
