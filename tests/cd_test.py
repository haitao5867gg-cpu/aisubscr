import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import cd


STAGED = "a" * 40
MAIN = "b" * 40


def production_run(operation="deploy", target=MAIN):
    return {
        "id": 100,
        "run_attempt": 1,
        "head_sha": MAIN,
        "head_repository": {"id": cd.REPO_ID},
        "path": ".github/workflows/production-release.yml@main",
        "head_branch": "main",
        "event": "workflow_dispatch",
        "display_title": f"Production {operation} {target}",
        "status": "in_progress",
        "conclusion": None,
    }


class ProductionReleaseTests(unittest.TestCase):
    def test_rejects_fork_or_other_ref(self):
        run = {**production_run(), "head_repository": {"id": 1}}
        self.assertFalse(cd.valid_run(run, "production-release.yml", "main", "workflow_dispatch"))
        run = {**production_run(), "head_branch": "feature"}
        self.assertFalse(cd.valid_run(run, "production-release.yml", "main", "workflow_dispatch"))

    def test_deploy_requires_the_workflow_commit(self):
        self.assertIsNone(cd.production_request(production_run(target=STAGED)))
        self.assertEqual(cd.production_request(production_run("rollback", STAGED)), ("rollback", STAGED))

    @patch.object(cd, "execute")
    @patch.object(cd, "consumed", return_value=False)
    @patch.object(cd, "github")
    def test_an_environment_approval_is_required(self, api, consumed, execute):
        run = production_run()
        runs = {"workflow_runs": [run]}
        jobs = {"jobs": [{"name": "Authorize production", "conclusion": "success"}]}
        api.side_effect = [runs, jobs, []]
        cd.poll_production()
        execute.assert_not_called()
        api.side_effect = [runs, jobs, [{"state": "approved", "environments": [{"name": "production"}]}]]
        cd.poll_production()
        execute.assert_called_once_with("production", run, "deploy", MAIN)

    @patch.object(cd, "fetch", side_effect=[MAIN, STAGED])
    @patch.object(cd, "health", return_value=STAGED)
    @patch.object(cd, "read_record", return_value={"status": "success", "target": STAGED})
    @patch.object(cd, "git_revision", side_effect=["staging-tree", "main-tree"])
    def test_mismatching_staging_tree_stops_the_release(self, revision, record, health, fetch):
        with self.assertRaisesRegex(cd.ReleaseError, "differs"):
            cd.require_staging_match(MAIN)

    @patch.object(cd, "read_record", return_value={"run": [100, 1], "status": "failed"})
    def test_only_new_runs_or_explicit_retries_are_consumed(self, read_record):
        self.assertTrue(cd.consumed("production", production_run()))
        self.assertFalse(cd.consumed("production", {**production_run(), "run_attempt": 2}))

    @patch.object(cd, "execute")
    @patch.object(cd, "consumed", return_value=False)
    @patch.object(cd, "github")
    def test_old_production_deployments_are_not_replayed_without_local_state(self, api, consumed, execute):
        run = {**production_run(), "status": "completed", "conclusion": "success"}
        api.return_value = {"workflow_runs": [run]}
        cd.poll_production()
        self.assertEqual(api.call_count, 1)
        execute.assert_not_called()


@unittest.skipUnless(sys.platform.startswith("linux") and shutil.which("node") and shutil.which("flock"), "requires Linux deployment tools")
class ReleaseRetentionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="aisubscr-prune-test-")
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name).resolve()
        self.releases = root / "releases"
        self.releases.mkdir()
        self.versions = [self.releases / (character * 40) for character in "abcdef"]
        for position, release in enumerate(self.versions):
            release.mkdir()
            timestamp = 1_700_000_000 + position
            os.utime(release, (timestamp, timestamp))
        self.current = root / "current"
        self.current.symlink_to(self.versions[0], target_is_directory=True)
        self.previous = root / "previous-release"
        self.previous.write_text(f"{self.versions[1]}\n")
        self.unmanaged = self.releases / "unmanaged"
        self.unmanaged.mkdir()
        self.alias = self.releases / ("9" * 40)
        self.alias.symlink_to(self.unmanaged, target_is_directory=True)
        bin_dir = root / "bin"
        bin_dir.mkdir()
        wrappers = {
            "sudo": '#!/bin/sh\nshift\nexec "$@"\n',
            "systemctl": '''#!/bin/sh
case "$3" in
  WorkingDirectory) printf '%s\\n' "$CURRENT_LINK" ;;
  ExecStart) printf '%s/server\\n' "$CURRENT_LINK" ;;
  EnvironmentFiles) printf '%s %s\\n' "$RELEASE_ENV" "$ENV_FILE" ;;
  *) exit 1 ;;
esac
''',
            "curl": '#!/bin/sh\nprintf \'{"ok":true,"db":true,"commit":"%s"}\\n\' "$ACTIVE_TEST_COMMIT"\n',
        }
        for name, source in wrappers.items():
            file = bin_dir / name
            file.write_text(source)
            file.chmod(0o755)
        self.env = {
            **os.environ,
            "PATH": f"{bin_dir}:{os.environ['PATH']}",
            "RELEASES_DIR": str(self.releases),
            "CURRENT_LINK": str(self.current),
            "SHARED_DIR": str(root),
            "PREVIOUS_FILE": str(self.previous),
            "RELEASE_ENV": str(root / "release.env"),
            "ENV_FILE": str(root / ".env"),
            "ACTIVE_TEST_COMMIT": self.versions[0].name,
        }
        self.env.pop("KEEP_RELEASES", None)

    def prune(self, *flags):
        script = Path(__file__).resolve().parents[1] / "scripts" / "deploy.sh"
        return subprocess.run(["bash", script, "--prune-only", *flags], env=self.env, capture_output=True, text=True)

    def test_keeps_current_rollback_and_two_newest_other_releases(self):
        preview = self.prune("--dry-run")
        self.assertEqual(preview.returncode, 0, preview.stderr)
        for release in self.versions[2:4]:
            self.assertIn(f"would prune {release}", preview.stdout)
            self.assertTrue(release.is_dir())

        result = self.prune()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([release.is_dir() for release in self.versions], [True, True, False, False, True, True])
        self.assertTrue(self.unmanaged.is_dir())
        self.assertTrue(self.alias.is_symlink())
        self.assertEqual(self.current.resolve(), self.versions[0])
        self.assertEqual(self.previous.read_text().strip(), str(self.versions[1]))

    def test_leaves_an_old_release_with_real_data_in_place(self):
        timestamp = self.versions[2].stat().st_mtime
        prisma_dir = self.versions[2] / "prisma"
        prisma_dir.mkdir()
        database = prisma_dir / "staging.db"
        database.write_text("isolated test fixture")
        os.utime(self.versions[2], (timestamp, timestamp))
        result = self.prune()
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("contains local configuration or data", result.stderr)
        self.assertTrue(database.is_file())
        self.assertFalse(self.versions[3].exists())


if __name__ == "__main__":
    unittest.main()
