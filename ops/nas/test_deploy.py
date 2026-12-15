import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import deploy as deploy_module

from deploy import (BASELINE, PolicyError, replace_app_section, validate_sha,
                    workflow_is_approved, schema_contract_unchanged, StateStore)


class DeployTests(unittest.TestCase):
    def test_operational_project_root_and_container_targets_use_production_name(self):
        self.assertEqual(deploy_module.PROJECT, "rss_scraper_production")
        self.assertEqual(deploy_module.ROOT, Path("/volume2/docker/rss_scraper_production"))
        self.assertEqual(
            deploy_module.compose_args(Path("/candidate/docker-compose.yaml")),
            ["docker", "compose", "--project-name", "rss_scraper_production",
             "--project-directory", "/volume2/docker/rss_scraper_production",
             "-f", "/candidate/docker-compose.yaml"],
        )
        self.assertEqual(
            deploy_module.PROJECT + "-backup-1",
            "rss_scraper_production-backup-1",
        )
        self.assertEqual(
            deploy_module.PROJECT + "-app-1",
            "rss_scraper_production-app-1",
        )

    def test_documented_controller_network_and_fixture_are_test_only(self):
        root = Path(__file__).parents[2]
        operations = (root / "docs" / "nas-operations.md").read_text()
        fixture = (Path(__file__).parent / "fixtures" / "production-compose.yaml").read_text()
        self.assertIn("--network rss_scraper_production_default", operations)
        self.assertIn("http://app:3000", operations)
        self.assertIn("inspecteer eerst het werkelijk gebruikte netwerk", operations.lower())
        self.assertTrue(fixture.startswith("# TEST INPUT ONLY"))

    def test_real_compose_fixture_changes_only_managed_revision_tokens(self):
        fixture=Path(__file__).parent / "fixtures" / "production-compose.yaml"
        original=fixture.read_text(); sha="a"*40
        candidate=deploy_module.render_candidate(original, sha)
        self.assertIn("rss_scraper-"+sha+"/backend/src", candidate)
        self.assertIn('LABEL org.opencontainers.image.revision="'+sha+'"', candidate)
        self.assertIn('ports:\n      - "192.168.2.24:3080:3000"', candidate)
        self.assertIn('entrypoint: ["sh", "-ec"]', candidate)
        self.assertIn('backup-sftp:', candidate)
        self.assertEqual(deploy_module.non_app_bytes(original), deploy_module.non_app_bytes(candidate))

    def test_readiness_requires_explicit_healthy_status_and_payloads(self):
        config={"api_checks":{"base_url":"http://test","central_bank_cache":"/cache"}}
        cache={"profileId":"central_bank","state":"ready","generatedAt":"2026-12-14T12:00:00Z","error":None,"total":3635,"items":[{"id":"article-1"}],"nextCursor":None}
        with patch.object(deploy_module, "http_json", side_effect=[{"status":"healthy"}, [{"rssUrl":"x","isActive":True}], [{"id":1}], cache]), patch.object(deploy_module, "datetime") as clock:
            clock.now.return_value=__import__('datetime').datetime(2026,12,14,12,1,tzinfo=__import__('datetime').timezone.utc)
            clock.fromisoformat.side_effect=__import__('datetime').datetime.fromisoformat
            self.assertTrue(deploy_module.api_ready(config))
        for bad in ({**cache,"state":"building"},{**cache,"error":"upstream failed"},{**cache,"generatedAt":"2026-12-12T00:00:00Z"},{**cache,"items":[]},{**cache,"items":["wrong"]},{"articles":[{"id":"obsolete-shape"}]}):
            with patch.object(deploy_module, "http_json", side_effect=[{"status":"healthy"}, [{"rssUrl":"x","isActive":True}], [{"id":1}], bad]):
                self.assertFalse(deploy_module.api_ready(config))
        with patch.object(deploy_module, "http_json", return_value={"status":"error"}):
            self.assertFalse(deploy_module.api_ready(config))
    def test_rejects_unsafe_sha_and_bad_release_provenance(self):
        self.assertEqual(validate_sha("A" * 40), None)
        self.assertEqual(validate_sha("a" * 39), None)
        self.assertFalse(workflow_is_approved({"conclusion": "success"}, "a" * 40))
        run = {"status": "completed", "conclusion": "success", "head_sha": "a" * 40,
               "head_branch": "main", "event": "push",
               "head_repository": {"full_name": "raymondploeger/rss_scraper"}}
        self.assertTrue(workflow_is_approved(run, "a" * 40))

    def test_only_exact_app_section_can_change(self):
        original = "pre\n# NAS APP BEGIN\nimage: old\n# NAS APP END\npost\n"
        candidate = replace_app_section(original, "image: rss-scraper-nas:" + "a" * 40 + "\n")
        self.assertEqual(candidate, "pre\n# NAS APP BEGIN\nimage: rss-scraper-nas:" + "a" * 40 + "\n# NAS APP END\npost\n")
        with self.assertRaises(PolicyError):
            replace_app_section(original.replace("# NAS APP END", ""), "x\n")

    def test_schema_or_dockerfile_change_is_blocked(self):
        baseline = {"backend/prisma": "1" * 40, "backend/Dockerfile": "2" * 40}
        self.assertTrue(schema_contract_unchanged(baseline, baseline))
        self.assertFalse(schema_contract_unchanged(baseline, {**baseline, "backend/Dockerfile": "3" * 40}))

    def test_failed_state_records_candidate_sha(self):
        with tempfile.TemporaryDirectory() as temp:
            state = StateStore(Path(temp) / "state.json")
            state.fail("a" * 40, "build failed")
            self.assertEqual(state.load()["failed"], "a" * 40)

    def test_build_failure_leaves_production_writer_untouched(self):
        with tempfile.TemporaryDirectory() as temp:
            compose = Path(temp) / "docker-compose.yaml"
            original = (Path(__file__).parent / "fixtures" / "production-compose.yaml").read_text()
            compose.write_text(original)
            config = {"build_timeout_seconds": 1}
            with patch.object(deploy_module, "COMPOSE", compose), patch.object(deploy_module, "ROOT", Path(temp)):
                with self.assertRaisesRegex(RuntimeError, "build failed"):
                    deploy_module.deployment(config, "a" * 40, lambda *_: SimpleNamespace(returncode=1, stdout=""))
            self.assertEqual(compose.read_text(), original)

    def test_postreplace_exception_restores_old_compose_without_database_rollback(self):
        with tempfile.TemporaryDirectory() as temp:
            compose = Path(temp) / "docker-compose.yaml"; original = (Path(__file__).parent / "fixtures" / "production-compose.yaml").read_text(); compose.write_text(original)
            calls=[]
            def fake(args, timeout=0):
                calls.append(args)
                if args[:3] == ["docker", "image", "inspect"]: return SimpleNamespace(returncode=0, stdout="sha256:" + "b"*64 + " " + "a"*40 + "\n")
                if args[:3] == ["docker", "inspect", "--format"]: return SimpleNamespace(returncode=0, stdout="sha256:" + "c"*64 + "\n")
                if args[:3] == ["docker", "exec", "rss_scraper_production-backup-1"]: return SimpleNamespace(returncode=0, stdout="rss-nas-production-20261214T120000Z-" + "a" * 64 + ".dump\n")
                return SimpleNamespace(returncode=0, stdout="")
            config={"rollback_timeout_seconds":1}
            with patch.object(deploy_module,"COMPOSE",compose), patch.object(deploy_module,"ROOT",Path(temp)), patch.object(deploy_module,"approved_head",return_value="a"*40), patch.object(deploy_module,"verified_runtime",side_effect=RuntimeError("transient probe exception")), patch.object(deploy_module,"api_ready",return_value=True):
                with self.assertRaisesRegex(RuntimeError,"transient probe exception"):
                    deploy_module.deployment(config,"a"*40,fake)
            self.assertEqual(compose.read_text(),original)
            self.assertTrue(any(c[:3] == ["docker", "exec", "rss_scraper_production-backup-1"] for c in calls))
            self.assertTrue(any(c == ["docker", "inspect", "--format", "{{.Image}}", "rss_scraper_production-app-1"] for c in calls))
            self.assertFalse(any(c[:3] == ["docker", "exec", "rss_scraper_production-postgres-1"] for c in calls))

    def test_rollback_failure_is_critical(self):
        with tempfile.TemporaryDirectory() as temp:
            compose=Path(temp)/"docker-compose.yaml";compose.write_text((Path(__file__).parent / "fixtures" / "production-compose.yaml").read_text())
            def fake(args, timeout=0):
                if args[:3]==["docker","image","inspect"]:return SimpleNamespace(returncode=0,stdout="sha256:"+"b"*64+" "+"a"*40+"\n")
                if args[:3]==["docker","inspect","--format"]:return SimpleNamespace(returncode=0,stdout="sha256:"+"c"*64+"\n")
                if args[:3]==["docker","exec","rss_scraper_production-backup-1"]:return SimpleNamespace(returncode=0,stdout="rss-nas-production-20261214T120000Z-"+"a"*64+".dump\n")
                return SimpleNamespace(returncode=0,stdout="")
            with patch.object(deploy_module,"COMPOSE",compose), patch.object(deploy_module,"approved_head",return_value="a"*40), patch.object(deploy_module,"verified_runtime",return_value=False), patch.object(deploy_module,"rollback",side_effect=RuntimeError("critical rollbackfailed: compose")):
                with self.assertRaisesRegex(RuntimeError,"critical rollbackfailed"):
                    deploy_module.deployment({},"a"*40,fake)

    def test_main_latches_actual_failed_candidate_but_allows_new_sha_and_records_noop_good(self):
        with tempfile.TemporaryDirectory() as temp:
            config=Path(temp)/"config.json";config.write_text(json.dumps({"deploy":{}}));state_dir=Path(temp)/"state";old="a"*40;new="b"*40;newer="c"*40
            state=StateStore(state_dir/"state.json");state_dir.mkdir();state.fail(old,"build failed")
            with patch.object(deploy_module,"STATE_DIR",state_dir), patch.object(deploy_module,"approved_head",return_value=old), patch.object(deploy_module,"deployment") as deploy, patch.object(sys,"argv",["deploy.py","--config",str(config),"--once"]):
                self.assertEqual(deploy_module.main(),1);deploy.assert_not_called()
            with patch.object(deploy_module,"STATE_DIR",state_dir), patch.object(deploy_module,"approved_head",return_value=new), patch.object(deploy_module,"current_revision",return_value=new), patch.object(deploy_module,"api_ready",return_value=True), patch.object(deploy_module,"deployment") as deploy, patch.object(sys,"argv",["deploy.py","--config",str(config),"--once"]):
                self.assertEqual(deploy_module.main(),0);deploy.assert_not_called()
            self.assertEqual(StateStore(state_dir/"state.json").load()["lastGood"],new)
            self.assertEqual(StateStore(state_dir/"state.json").load()["failed"],old)
            with patch.object(deploy_module,"STATE_DIR",state_dir), patch.object(deploy_module,"approved_head",return_value=newer), patch.object(deploy_module,"current_revision",return_value=new), patch.object(deploy_module,"deployment") as deploy, patch.object(sys,"argv",["deploy.py","--config",str(config),"--once"]):
                self.assertEqual(deploy_module.main(),0);deploy.assert_called_once()

    def test_main_config_selection_rejects_wrong_nested_section(self):
        with tempfile.TemporaryDirectory() as temp:
            config=Path(temp)/"config.json";config.write_text(json.dumps({"backup_pull":{}}))
            with patch.object(sys,"argv",["deploy.py","--config",str(config),"--once"]):
                with self.assertRaisesRegex(PolicyError,"missing deploy"):
                    deploy_module.main()

    def test_main_accepts_flat_config(self):
        with tempfile.TemporaryDirectory() as temp:
            config=Path(temp)/"config.json";config.write_text("{}")
            with patch.object(deploy_module,"STATE_DIR",Path(temp)/"state"), patch.object(deploy_module,"approved_head",return_value="a"*40), patch.object(deploy_module,"current_revision",return_value="a"*40), patch.object(deploy_module,"api_ready",return_value=True), patch.object(sys,"argv",["deploy.py","--config",str(config),"--once"]):
                self.assertEqual(deploy_module.main(),0)
