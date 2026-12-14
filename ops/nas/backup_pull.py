#!/usr/bin/env python3
"""Pull immutable NAS PostgreSQL backups safely (stdlib only)."""
import argparse, fcntl, hashlib, json, os, re, resource, shutil, subprocess, sys, tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

NAME=re.compile(r"^rss-nas-production-(\d{8}T\d{6}Z)-([0-9a-f]{64})\.dump$")
def select_config(raw,name="backup_pull"):
    if not isinstance(raw,dict):raise RuntimeError("configuration must be an object")
    sections={"backup_pull","deploy"};present=sections.intersection(raw)
    if present:
        if any(not isinstance(raw[key],dict) for key in present):raise RuntimeError("named configuration sections must be objects")
        if name not in raw:raise RuntimeError(f"configuration missing {name} section")
        return raw[name]
    return raw
def backup_name(name):
    m=NAME.fullmatch(name)
    if not m:return None
    try:datetime.strptime(m.group(1),"%Y%m%dT%H%M%SZ")
    except ValueError:return None
    return m.groups()
def sha256(path):
    h=hashlib.sha256()
    with open(path,"rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""):h.update(b)
    return h.hexdigest()
def verify_existing(path,restore,final_name=None):
    parsed=backup_name(final_name or path.name)
    return bool(parsed and path.is_file() and not path.is_symlink() and sha256(path)==parsed[1] and restore(path)==0)
def is_stale(name,now,limit):
    parsed=backup_name(name)
    if not parsed:return True
    stamp=datetime.strptime(parsed[0],"%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
    return stamp>now or now-stamp>limit
def atomic_json(path,value):
    path.parent.mkdir(parents=True,exist_ok=True);os.chmod(path.parent,0o700)
    fd,tmp=tempfile.mkstemp(prefix=".result-",dir=path.parent);os.fchmod(fd,0o600)
    try:
        with os.fdopen(fd,"w",encoding="utf-8") as f:json.dump(value,f,sort_keys=True);f.flush();os.fsync(f.fileno())
        os.replace(tmp,path);os.chmod(path,0o600)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
def restore_check(config,path):
    env=os.environ.copy();env.update(config.get("pg_restore_env",{}))
    r=subprocess.run([config.get("pg_restore","pg_restore"),"--file=/dev/null","--no-owner","--no-acl",str(path)],env=env,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,text=True,timeout=int(config.get("restore_timeout_seconds",300)),check=False)
    return r.returncode
def _limit(max_bytes):resource.setrlimit(resource.RLIMIT_FSIZE,(max_bytes,max_bytes))
def sftp_args(c):return [c.get("sftp","sftp"),"-oBatchMode=yes","-oIdentitiesOnly=yes","-oStrictHostKeyChecking=yes",f"-oUserKnownHostsFile={c['known_hosts']}","-i",c["identity_file"],"-P",str(c["port"]),f"{c['user']}@{c['host']}"]
def sftp(c,batch,timeout,max_bytes=None):
    kw={"input":batch,"text":True,"stdout":subprocess.PIPE,"stderr":subprocess.PIPE,"timeout":timeout,"check":False}
    if max_bytes is not None:kw["preexec_fn"]=lambda:_limit(max_bytes)
    return subprocess.run(sftp_args(c),**kw)
def sftp_quote(value):
    if any(x in value for x in ('\n','\r','"')):raise RuntimeError("unsafe SFTP path")
    return '"'+value+'"'
def reject_path(path):
    if path.exists() and path.is_symlink():raise RuntimeError("symlink target rejected")
def pull(c):
    old=os.umask(0o077)
    try:
      dest=Path(c["destination_dir"]).resolve();dest.mkdir(parents=True,exist_ok=True);os.chmod(dest,0o700);result=Path(c["result_file"]).resolve();max_bytes=int(c.get("max_bytes",512*1024**2));remote=c["remote_dir"].rstrip("/")
      with open(dest/".pull.lock","w") as lock:
       os.fchmod(lock.fileno(),0o600);fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
       listed=sftp(c,f"ls -1 {remote}\nbye\n",60)
       if listed.returncode:raise RuntimeError("listing failed")
       names=sorted({n for line in listed.stdout.splitlines() if (n:=line.strip().rsplit("/",1)[-1]) and backup_name(n)})
       downloaded=[]
       for name in names:
        target=dest/name;reject_path(target)
        if target.exists():
         if verify_existing(target,lambda p:restore_check(c,p)):continue
         raise RuntimeError("existing completed backup failed integrity check")
        if shutil.disk_usage(dest).free<=max_bytes+int(c.get("reserve_bytes",64*1024**2)):raise RuntimeError("insufficient free space")
        partial=dest/("."+name+".partial");reject_path(partial)
        if partial.exists():partial.unlink()
        got=sftp(c,f"get {sftp_quote(remote+'/'+name)} {sftp_quote(str(partial))}\nbye\n",int(c.get("download_timeout_seconds",1800)),max_bytes)
        if got.returncode or not partial.is_file() or partial.is_symlink() or partial.stat().st_size>max_bytes or not verify_existing(partial,lambda p:restore_check(c,p),name):
         if partial.exists() and not partial.is_symlink():partial.unlink()
         raise RuntimeError("backup download or integrity check failed")
        os.chmod(partial,0o600);os.replace(partial,target);os.chmod(target,0o600);downloaded.append(name)
       newest=max(names,default=None)
       if not newest or is_stale(newest,datetime.now(timezone.utc),timedelta(hours=int(c.get("stale_hours",36)))):raise RuntimeError("no fresh completed backup")
       atomic_json(result,{"ok":True,"downloaded":downloaded,"newest":newest,"at":datetime.now(timezone.utc).isoformat()})
    finally:os.umask(old)
def main():
 p=argparse.ArgumentParser();p.add_argument("--config",required=True);a=p.parse_args();c=select_config(json.loads(Path(a.config).read_text()))
 try:pull(c)
 except Exception as e:atomic_json(Path(c["result_file"]).resolve(),{"ok":False,"error":str(e),"at":datetime.now(timezone.utc).isoformat()});return 1
 return 0
if __name__=="__main__":sys.exit(main())
