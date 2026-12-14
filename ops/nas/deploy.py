#!/usr/bin/env python3
"""Fixed NAS controller: only a reviewed, approved pinned revision may replace app."""
import argparse,fcntl,json,os,re,subprocess,sys,tempfile,time,urllib.request
from datetime import datetime,timedelta,timezone
from pathlib import Path
REPO="raymondploeger/rss_scraper";BRANCH="main";PROJECT="rss_scraper_test_20261214"
ROOT=Path("/volume2/docker/rss_scraper_test_20261214");COMPOSE=ROOT/"docker-compose.yaml";STATE_DIR=ROOT/"automation/state";BASELINE="405e7287890aafe68105dbbd744b25f27ee2a549"
SHA=re.compile(r"^[0-9a-f]{40}$");IMAGE_ID=re.compile(r"^sha256:[0-9a-f]{64}$");BEGIN="# NAS APP BEGIN";END="# NAS APP END"
class PolicyError(RuntimeError):pass
def validate_sha(x):return x if isinstance(x,str) and SHA.fullmatch(x) else None
def backup_filename(x):return bool(re.fullmatch(r"rss-nas-production-\d{8}T\d{6}Z-[0-9a-f]{64}\.dump",x))
def atomic_write(p,data):
 p.parent.mkdir(parents=True,exist_ok=True);fd,t=tempfile.mkstemp(prefix=".new-",dir=p.parent)
 try:
  with os.fdopen(fd,"w") as f:f.write(data);f.flush();os.fsync(f.fileno())
  os.replace(t,p)
 finally:
  if os.path.exists(t):os.unlink(t)
def boundaries(s):
 if s.count(BEGIN)!=1 or s.count(END)!=1 or s.index(BEGIN)>s.index(END):raise PolicyError("app section boundaries malformed")
 return s.index(BEGIN)+len(BEGIN),s.index(END)
def non_app_bytes(s):
 a,b=boundaries(s);return s[:a]+s[b:]
def render_candidate(compose,sha):
 a,b=boundaries(compose);section=compose[a:b]
 if "  app:" not in section or "rss-scraper-nas:" not in section:raise PolicyError("unknown image or app boundary")
 old=set(re.findall(r"(?<![0-9a-f])[0-9a-f]{40}(?![0-9a-f])",section))
 if len(old)!=1:raise PolicyError("old SHA ambiguous")
 old=next(iter(old)); image_tags=set(re.findall(r"image:\s*rss-scraper-nas:([^\s]+)",section))
 if image_tags!={old}:raise PolicyError("unknown image tag")
 # The boundaries enclose complete app; only pinned source/revision tokens change.
 changed=section.replace(old,sha)
 if f"rss_scraper-{sha}/" not in changed or f'LABEL org.opencontainers.image.revision="{sha}"' not in changed:raise PolicyError("candidate not pinned")
 return compose[:a]+changed+compose[b:]
def replace_app_section(compose,app): # legacy narrow test helper; production never accepts a template.
 a,b=boundaries(compose)
 if "image: rss-scraper-nas:" not in app:raise PolicyError("candidate section malformed")
 return compose[:a]+"\n"+app.rstrip()+"\n"+compose[b:]
def workflow_is_approved(r,sha):return all((r.get("status")=="completed",r.get("conclusion")=="success",r.get("head_sha")==sha,r.get("head_branch")==BRANCH,r.get("event")=="push",r.get("head_repository",{}).get("full_name")==REPO))
def schema_contract_unchanged(a,b):return a==b and set(a)=={"backend/prisma","backend/Dockerfile"}
class StateStore:
 def __init__(self,p):self.path=p
 def load(self):
  try:return json.loads(self.path.read_text())
  except FileNotFoundError:return {}
 def save(self,x):atomic_write(self.path,json.dumps(x,sort_keys=True)+"\n")
 def fail(self,sha,error):self.save({**self.load(),"failed":sha,"error":error,"failedAt":datetime.now(timezone.utc).isoformat()})
 def good(self,sha):self.save({**self.load(),"lastGood":sha,"updatedAt":datetime.now(timezone.utc).isoformat()})
def github_json(path,c):
 q=urllib.request.Request("https://api.github.com"+path,headers={"Accept":"application/vnd.github+json","User-Agent":"rss-nas-controller"})
 with urllib.request.urlopen(q,timeout=c.get("http_timeout_seconds",15)) as r:raw=r.read(c.get("max_api_bytes",1000000)+1)
 if len(raw)>c.get("max_api_bytes",1000000):raise PolicyError("API response exceeds bound")
 return json.loads(raw)
def git_tree(sha,c):
 t=github_json(f"/repos/{REPO}/git/trees/{sha}?recursive=1",c)
 if t.get("truncated") is not False:raise PolicyError("truncated source tree")
 r={x["path"]:x.get("sha") for x in t.get("tree",[]) if x.get("path") in ("backend/prisma","backend/Dockerfile")}
 if set(r)!={"backend/prisma","backend/Dockerfile"} or not all(validate_sha(x) for x in r.values()):raise PolicyError("invalid tree")
 return r
def approved_head(c):
 sha=github_json(f"/repos/{REPO}/git/ref/heads/{BRANCH}",c).get("object",{}).get("sha")
 if not validate_sha(sha):raise PolicyError("invalid main SHA")
 runs=github_json(f"/repos/{REPO}/actions/workflows/nas-release.yml/runs?branch=main&event=push&per_page=20",c).get("workflow_runs",[])
 if not any(workflow_is_approved(x,sha) for x in runs):raise PolicyError("no matching successful NAS gate")
 if not schema_contract_unchanged(git_tree(BASELINE,c),git_tree(sha,c)):raise PolicyError("schema or Dockerfile contract changed")
 return sha
def run(a,timeout=600):return subprocess.run(a,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,timeout=timeout,check=False)
def compose_args(p):return ["docker","compose","--project-name",PROJECT,"--project-directory",str(ROOT),"-f",str(p)]
def http_json(url,timeout):
 with urllib.request.urlopen(url,timeout=timeout) as r:
  if r.status!=200:raise RuntimeError("HTTP status")
  return json.loads(r.read(262144))
def select_config(raw,name):
 if not isinstance(raw,dict):raise PolicyError("configuration must be an object")
 sections={"backup_pull","deploy"}
 present=sections.intersection(raw)
 if present:
  if any(not isinstance(raw[key],dict) for key in present):raise PolicyError("named configuration sections must be objects")
  if name not in raw:raise PolicyError(f"configuration missing {name} section")
  selected=raw[name]
  return selected
 return raw
def parse_timestamp(value):
 if not isinstance(value,str):return None
 try:return datetime.fromisoformat(value.replace("Z","+00:00")).astimezone(timezone.utc)
 except ValueError:return None
def api_ready(c):
 x=c.get("api_checks",{});base=x.get("base_url","http://127.0.0.1:3000").rstrip("/")
 try:
  timeout=int(x.get("timeout_seconds",10));health=http_json(base+x.get("health","/api/health"),timeout);feeds=http_json(base+x.get("feeds","/api/feeds"),timeout);articles=http_json(base+x.get("articles","/api/articles?limit=2"),timeout);cache=http_json(base+x.get("central_bank_cache","/api/article-caches/central_bank?limit=1"),timeout)
  fs=feeds.get("feeds",feeds) if isinstance(feeds,dict) else feeds; ars=articles.get("articles",articles) if isinstance(articles,dict) else articles
  generated=parse_timestamp(cache.get("generatedAt")) if isinstance(cache,dict) else None
  fresh=generated is not None and generated<=datetime.now(timezone.utc) and datetime.now(timezone.utc)-generated<=timedelta(hours=float(x.get("cache_freshness_hours",36)))
  cache_ok=isinstance(cache,dict) and cache.get("profileId")=="central_bank" and cache.get("state")=="ready" and cache.get("error") is None and isinstance(cache.get("items"),list) and bool(cache["items"]) and all(isinstance(i,dict) for i in cache["items"]) and fresh
  return isinstance(health,dict) and health.get("status") in ("healthy","ok") and isinstance(fs,list) and any(isinstance(i,dict) and i.get("rssUrl") and isinstance(i.get("isActive"),bool) for i in fs) and isinstance(ars,list) and any(isinstance(i,dict) and i for i in ars) and cache_ok
 except Exception:return False
def inspect_image(runner,image):
 r=runner(["docker","image","inspect","--format","{{.Id}} {{ index .Config.Labels \"org.opencontainers.image.revision\" }}",image],30);p=r.stdout.strip().split()
 if r.returncode or len(p)!=2 or not IMAGE_ID.fullmatch(p[0]) or not validate_sha(p[1]):raise RuntimeError("candidate image provenance missing")
 return p
def rollback(original,old_id,runner,c):
 atomic_write(COMPOSE,original);r=runner(compose_args(COMPOSE)+["up","-d","--no-deps","--no-build","--force-recreate","app"],300)
 if r.returncode:raise RuntimeError("critical rollbackfailed: compose")
 deadline=time.monotonic()+int(c.get("rollback_timeout_seconds",120))
 while time.monotonic()<deadline:
  q=runner(["docker","inspect","--format","{{.Image}}",PROJECT+"-app-1"],30)
  if q.returncode==0 and q.stdout.strip()==old_id and api_ready(c):return
  time.sleep(2)
 raise RuntimeError("critical rollbackfailed: original runtime unproven")
def verified_runtime(c,sha,image_id,runner):
 deadline=time.monotonic()+int(c.get("ready_timeout_seconds",600))
 while time.monotonic()<deadline:
  r=runner(["docker","inspect","--format","{{.Image}} {{ index .Config.Labels \"org.opencontainers.image.revision\" }}",PROJECT+"-app-1"],30);p=r.stdout.strip().split()
  if r.returncode==0 and len(p)==2 and p[0]==image_id and p[1]==sha and api_ready(c):return True
  time.sleep(5)
 return False
def deployment(c,sha,runner=run):
 original=COMPOSE.read_text();candidate=render_candidate(original,sha);candidate_path=COMPOSE.with_name("docker-compose.candidate.yaml");atomic_write(candidate_path,candidate);base=compose_args(candidate_path)
 if runner(base+["build","app"],c.get("build_timeout_seconds",1200)).returncode:raise RuntimeError("build failed")
 image=f"rss-scraper-nas:{sha}";image_id,label=inspect_image(runner,image)
 if label!=sha:raise RuntimeError("candidate revision mismatch")
 old=runner(["docker","inspect","--format","{{.Image}}",PROJECT+"-app-1"],30)
 if old.returncode or not IMAGE_ID.fullmatch(old.stdout.strip()):raise RuntimeError("original runtime image unavailable")
 script="set -eu; umask 077; export PGHOST=db PGPORT=5432 PGUSER=rss_scraper PGDATABASE=rss_scraper_final_20261214 PGAPPNAME=rss-nas-backup PGPASSWORD=$(cat /run/rss-secrets/db_password) PGOPTIONS='-c default_transaction_read_only=on -c lock_timeout=5000'; p=$(mktemp /backups/.nas-pending.XXXXXX); trap 'rm -f \"$p\"' EXIT; pg_dump --format=custom --compress=zstd:3 --no-owner --no-acl --lock-wait-timeout=5s --no-password --file=\"$p\"; pg_restore --list \"$p\" >/dev/null; pg_restore --file=/dev/null --no-owner --no-acl \"$p\"; d=$(sha256sum \"$p\"|awk '{print $1}'); n=rss-nas-production-$(date -u +%Y%m%dT%H%M%SZ)-$d.dump; chown 1000:10 \"$p\"; chmod 600 \"$p\"; mv -n \"$p\" /backups/$n; trap - EXIT; printf '%s\\n' \"$n\""
 dumped=runner(["docker","exec",PROJECT+"-backup-1","sh","-ec",script],600)
 if dumped.returncode or not backup_filename(dumped.stdout.strip()):raise RuntimeError("pre-release backup failed")
 if approved_head(c)!=sha:raise PolicyError("main changed during release")
 atomic_write(COMPOSE,candidate)
 try:
  if runner(base+["up","-d","--no-deps","--no-build","--force-recreate","app"],300).returncode:raise RuntimeError("replace failed")
  if not verified_runtime(c,sha,image_id,runner):raise RuntimeError("post-replace verification failed")
 except Exception as e:
  rollback(original,old.stdout.strip(),runner,c);raise RuntimeError(str(e)+"; restored previous compose") from e
 return image
def current_revision(runner):
 r=runner(["docker","inspect","--format","{{.Image}}",PROJECT+"-app-1"],30)
 if r.returncode or not IMAGE_ID.fullmatch(r.stdout.strip()):return None
 try:
  image_id,label=inspect_image(runner,r.stdout.strip())
  return label if image_id==r.stdout.strip() else None
 except RuntimeError:return None
def main():
 p=argparse.ArgumentParser();p.add_argument("--config",required=True);p.add_argument("--once",action="store_true");a=p.parse_args();c=select_config(json.loads(Path(a.config).read_text()),"deploy");state=StateStore(STATE_DIR/"state.json");STATE_DIR.mkdir(parents=True,exist_ok=True)
 with open(STATE_DIR/"controller.lock","w") as lock:
  try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
  except BlockingIOError:return 1
  while True:
   failed=False;sha="unknown";candidate_started=False
   try:
    sha=approved_head(c)
    if state.load().get("failed")==sha:raise PolicyError("candidate is latched failed; operator must clear failed state")
    if current_revision(run)==sha and api_ready(c):state.good(sha)
    else:
     candidate_started=True;deployment(c,sha);state.good(sha)
   except Exception as e:
    failed=True
    if candidate_started:state.fail(sha,str(e))
    print("nas-release failed",file=sys.stderr)
   if a.once:return 1 if failed else 0
   time.sleep(600)
if __name__=="__main__":sys.exit(main())
