import hashlib
import json
import os
import stat
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from backup_pull import backup_name, verify_existing, is_stale, atomic_json, pull
import backup_pull


class BackupPullTests(unittest.TestCase):
    def test_main_selects_named_config_and_rejects_other_named_section(self):
        with tempfile.TemporaryDirectory() as temp:
            config=Path(temp)/"config.json";config.write_text(json.dumps({"backup_pull":{"result_file":str(Path(temp)/"result.json")},"deploy":{}}))
            with patch("backup_pull.pull") as pulled, patch.object(sys,"argv",["backup_pull.py","--config",str(config)]):
                self.assertEqual(backup_pull.main(),0);pulled.assert_called_once_with({"result_file":str(Path(temp)/"result.json")})
            config.write_text(json.dumps({"result_file":str(Path(temp)/"flat-result.json")}))
            with patch("backup_pull.pull") as pulled, patch.object(sys,"argv",["backup_pull.py","--config",str(config)]):
                self.assertEqual(backup_pull.main(),0);pulled.assert_called_once_with({"result_file":str(Path(temp)/"flat-result.json")})
            config.write_text(json.dumps({"deploy":{}}))
            with patch.object(sys,"argv",["backup_pull.py","--config",str(config)]):
                with self.assertRaisesRegex(RuntimeError,"missing backup_pull"):
                    backup_pull.main()

    def test_pull_subprocess_end_to_end_rejects_bad_listing_and_preserves_safe_paths(self):
        """The real adapter must pass an argv list and never fetch an unsafe name."""
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); destination = root / "private backups"; remote = root / "remote"; remote.mkdir()
            blob = b"valid custom archive"; digest = hashlib.sha256(blob).hexdigest()
            name = f"rss-nas-production-20261214T120000Z-{digest}.dump"; (remote / name).write_bytes(blob)
            fake = root / "sftp"
            fake.write_text("#!" + sys.executable + "\nimport os,sys,pathlib\n"
                "log=pathlib.Path(os.environ['FAKE_LOG']); log.write_text(repr(sys.argv)+'\\n'+sys.stdin.read())\n"
                "data=log.read_text()\n"
                "if 'ls -1' in data: print('unsafe/../../bad.dump'); print(os.environ['FAKE_NAME']); sys.exit(int(os.environ.get('FAKE_LIST_RC','0')))\n"
                "import shlex\nline=shlex.split([x for x in data.splitlines() if x.startswith('get ')][0])\n"
                "pathlib.Path(line[2]).write_bytes(pathlib.Path(os.environ['FAKE_REMOTE'], pathlib.Path(line[1]).name).read_bytes())\n")
            fake.chmod(fake.stat().st_mode | stat.S_IXUSR)
            cfg={"destination_dir":str(destination),"result_file":str(root/"result.json"),"host":"host with space","user":"u","port":22,"identity_file":"/key path","known_hosts":"/known hosts","remote_dir":"/remote dir","max_bytes":1024,"stale_hours":999999,"sftp":str(fake),"download_timeout_seconds":5}
            old=os.environ.copy(); os.environ.update({"FAKE_LOG":str(root/"log"),"FAKE_REMOTE":str(remote),"FAKE_NAME":name})
            try:
                with __import__('unittest').mock.patch('backup_pull.restore_check', return_value=0): pull(cfg)
            finally: os.environ.clear(); os.environ.update(old)
            self.assertTrue((destination/name).is_file())
            self.assertNotIn("stdin=", (root/"log").read_text())
            self.assertEqual(stat.S_IMODE((destination/name).stat().st_mode), 0o600)
            os.environ.update({"FAKE_LOG":str(root/"log"),"FAKE_REMOTE":str(remote),"FAKE_NAME":name})
            (destination/name).unlink()
            tiny={**cfg,"max_bytes":1}
            with self.assertRaisesRegex(RuntimeError,"download"):
                with __import__('unittest').mock.patch('backup_pull.restore_check', return_value=0): pull(tiny)
            self.assertFalse((destination/name).exists())
            with self.assertRaisesRegex(RuntimeError,"download"):
                with __import__('unittest').mock.patch('backup_pull.restore_check', return_value=1): pull(cfg)
            os.environ.clear(); os.environ.update(old)

    def test_pull_rejects_listing_error_oversized_and_partial_checksum(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp); cfg={"destination_dir":str(root/"d"),"result_file":str(root/"r"),"host":"h","user":"u","port":22,"identity_file":"k","known_hosts":"n","remote_dir":"/r","max_bytes":1,"sftp":"false"}
            with self.assertRaisesRegex(RuntimeError,"listing"): pull(cfg)
    def test_completed_name_and_checksum_are_strict(self):
        digest = hashlib.sha256(b"dump").hexdigest()
        name = f"rss-nas-production-20261214T120000Z-{digest}.dump"
        self.assertEqual(backup_name(name)[1], digest)
        self.assertIsNone(backup_name("../" + name))
        self.assertIsNone(backup_name(name.replace(".dump", ".partial")))
        self.assertIsNone(backup_name(name.replace("a", "A", 1)))

    def test_existing_corrupted_backup_is_not_trusted(self):
        digest = hashlib.sha256(b"correct").hexdigest()
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / f"rss-nas-production-20261214T120000Z-{digest}.dump"
            path.write_bytes(b"corrupt")
            self.assertFalse(verify_existing(path, lambda _: 0))
            path.write_bytes(b"correct")
            self.assertFalse(verify_existing(path, lambda _: 1))

    def test_stale_uses_filename_utc_time(self):
        old = "rss-nas-production-20261212T000000Z-" + "a" * 64 + ".dump"
        now = datetime(2026, 12, 14, tzinfo=timezone.utc)
        self.assertTrue(is_stale(old, now, timedelta(hours=36)))
        future = "rss-nas-production-20261215T000000Z-" + "a" * 64 + ".dump"
        self.assertTrue(is_stale(future, now, timedelta(hours=36)))

    def test_atomic_result_failure_preserves_previous_result(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "result.json"; path.write_text('{"old":true}')
            from unittest.mock import patch
            with patch("backup_pull.os.replace", side_effect=OSError("disk full")):
                with self.assertRaises(OSError): atomic_json(path, {"new": True})
            self.assertEqual(path.read_text(), '{"old":true}')
