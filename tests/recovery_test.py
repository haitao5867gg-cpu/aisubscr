import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest


RECOVERY = Path(__file__).resolve().parents[1] / "scripts/recovery.py"


class RecoveryTest(unittest.TestCase):
    def test_live_sqlite_backup_and_restore(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "source"
            source.mkdir()
            (source / "uploads" / "products").mkdir(parents=True)
            (source / "uploads" / "products" / "test.webp").write_bytes(b"test image")
            (source / ".env").write_text("SESSION_SECRET=fixture-only\n")
            (source / "release.env").write_text("GIT_COMMIT=" + "a" * 40 + "\n")

            identity, recipients = root / "restore-key", root / "recipients"
            subprocess.run(["age-keygen", "-o", str(identity)], capture_output=True, check=True)
            with recipients.open("w") as out:
                subprocess.run(["age-keygen", "-y", str(identity)], stdout=out, check=True)

            connection = sqlite3.connect(source / "production.db")
            try:
                connection.execute("PRAGMA journal_mode=WAL")
                connection.execute("CREATE TABLE orders (status TEXT NOT NULL)")
                connection.execute("INSERT INTO orders VALUES ('PAID')")
                connection.commit()
                backup = self.run_cli(
                    "backup", "--environment", "production", "--shared-dir", source,
                    "--output-dir", root / "backups", "--recipients", recipients,
                )
            finally:
                connection.close()

            self.assertEqual(backup.returncode, 0, backup.stderr)
            archive = Path(backup.stdout.strip())
            restored = root / "restored"
            wrong = self.run_cli(
                "restore", "--environment", "staging", "--identity", identity, "--destination", restored, archive,
            )
            self.assertNotEqual(wrong.returncode, 0)
            self.assertFalse(restored.exists())

            good = self.run_cli(
                "restore", "--environment", "production", "--identity", identity, "--destination", restored, archive,
            )
            self.assertEqual(good.returncode, 0, good.stderr)
            with sqlite3.connect(restored / "production.db") as database:
                self.assertEqual(database.execute("SELECT status FROM orders").fetchall(), [("PAID",)])
            self.assertEqual((restored / "uploads/products/test.webp").read_bytes(), b"test image")
            self.assertFalse((restored / ".env").exists())
            self.assertEqual(json.loads((restored / "manifest.json").read_text())["commit"], "a" * 40)

            same = self.run_cli(
                "restore", "--environment", "production", "--identity", identity, "--destination", restored, archive,
            )
            self.assertNotEqual(same.returncode, 0)
            self.assertIn("already exists", same.stderr)
            self.assertTrue((restored / "production.db").is_file())

            archive.write_bytes(archive.read_bytes()[:-32])
            damaged = self.run_cli(
                "restore", "--environment", "production", "--identity", identity,
                "--destination", root / "damaged", archive,
            )
            self.assertNotEqual(damaged.returncode, 0)
            self.assertFalse((root / "damaged").exists())

    @staticmethod
    def run_cli(*args):
        return subprocess.run([sys.executable, str(RECOVERY), *map(str, args)], capture_output=True, text=True)


if __name__ == "__main__":
    unittest.main()
