import sys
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


if __name__ == "__main__":
    unittest.main()
