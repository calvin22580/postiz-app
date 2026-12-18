"""OURS (2026-12-14): offline release checks. Run with python3 -B test_controlled_trial.py."""
import datetime
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest

HERE = Path(__file__).resolve().parent
WORKFLOW = (HERE.parents[2] / ".github/workflows/ours-deploy-cloudflare.yml").read_text()
SCRIPT = textwrap.dedent(WORKFLOW.split("      - name: Build, push and deploy\n")[1].split("        run: |\n")[1])
SOURCE = (HERE / "wrangler.jsonc").read_text()
CONFIG = json.loads(re.sub(r"(?m)^[ \t]*//.*$", "", SOURCE))
INVENTORY = [{"name": k, "type": "secret_text"} for k in CONFIG["secrets"]["required"]]
DIGEST = "WORKER_OURS_TRIAL_TEST_EMAIL_SHA256"
CLOSED = {"FIRST_FIVE_CONFIRMED": "false", "PRIVATE_TEST_CONFIRMED": "false",
          "PRIVATE_SETTINGS_PRESENT": "false", DIGEST: ""}
PUBLIC = {**CLOSED, "FIRST_FIVE_CONFIRMED": "true"}
PRIVATE = {**CLOSED, "PRIVATE_TEST_CONFIRMED": "true", DIGEST: "a" * 64}


def config(cap="6", **settings):
    # Synthetic fixtures only. The deployed configuration remains closed.
    if cap == "6":
        settings.setdefault("OURS_TRIAL_CODE_CAP", "2")
    return {**CONFIG, "vars": {**CONFIG["vars"], "OURS_PUBLIC_TRIALS": "true",
                                "OURS_PUBLIC_TRIAL_CAP": cap, **settings}}


def deadline(minutes):
    end = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=minutes)
    return end.strftime("%Y-%m-%dT%H:%M:%SZ")


# OURS (2026-12-17): synthetic reviewed private second place.
def pilot():
    return config("2", OURS_TRIAL_TEST_UNTIL=deadline(50), OURS_TRIAL_CODE_CAP="8",
                  OURS_TRIAL_PILOT_APPROVED="true")


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.source = self.root / "wrangler.jsonc"
        shutil.copy(HERE / "check-controlled-trial.py", self.root)

    def check(self, cfg, env=PUBLIC, inventory=INVENTORY, expected=None):
        self.source.write_text(cfg if isinstance(cfg, str) else json.dumps(cfg))
        result = subprocess.run(
            [sys.executable, "-B", "check-controlled-trial.py"], cwd=self.root, env=env,
            input=inventory if isinstance(inventory, str) else json.dumps(inventory),
            capture_output=True, text=True, check=False,
        )
        self.assertEqual(result.stdout, expected + "\n" if expected else "")
        self.assertEqual(result.returncode, 0 if expected else 1)
        self.assertEqual(result.stderr, "" if expected else
                         "Controlled trial configuration refused. Check the reviewed release settings.\n")

    def test_closed_and_private(self):
        self.check(SOURCE, CLOSED, "", "closed")
        self.check(SOURCE, {**CLOSED, DIGEST: "obsolete"}, "", "closed")
        self.check(SOURCE, PUBLIC)
        self.check(SOURCE, PRIVATE)
        self.check(SOURCE, {**CLOSED, "PRIVATE_TEST_CONFIRMED": "invalid"})
        private = config("1", OURS_TRIAL_TEST_UNTIL=deadline(50))
        self.check(private, PRIVATE, "", "controlled")
        self.check(private, CLOSED)
        self.check(private, {**PRIVATE, "FIRST_FIVE_CONFIRMED": "true"})
        for digest in ["", "A" * 64, "a" * 63, "a" * 65]:
            self.check(private, {**PRIVATE, DIGEST: digest})
        self.check(config("1"), PRIVATE)
        for until in ["", "invalid", deadline(-1), deadline(44), deadline(61)]:
            self.check(config("1", OURS_TRIAL_TEST_UNTIL=until), PRIVATE)

    def test_private_second_place(self):
        self.check(pilot(), PRIVATE, INVENTORY, "pilot")
        for env in [CLOSED, PUBLIC, {**PRIVATE, "PRIVATE_SETTINGS_PRESENT": "true"},
                    {**PRIVATE, "FIRST_FIVE_CONFIRMED": "true"}, {**PRIVATE, DIGEST: ""},
                    {**PRIVATE, "WORKER_OPENAI_API_KEY": "fixture"}]:
            self.check(pilot(), env)
        for name in ["OURS_TRIAL_CODE_CAP", "OURS_TRIAL_TEST_UNTIL", "OURS_TRIAL_PILOT_APPROVED"]:
            cfg = pilot()
            del cfg["vars"][name]
            self.check(cfg, PRIVATE)
        for name, value in [
            ("OURS_TRIAL_TEST_UNTIL", deadline(42)), ("OURS_TRIAL_TEST_UNTIL", deadline(62)),
            ("OURS_TRIAL_PILOT_APPROVED", "false"), ("OURS_TRIAL_CODE_CAP", "01"),
            ("OURS_SCHEDULER_STANDARD_MODE", ""), ("OURS_SCHEDULER_STANDARD_MODE", "test"),
            ("OURS_TRIAL_TEST_OTHER", ""), ("OURS_SCHEDULER_TEST_ONLY", "true"),
            ("OURS_TRIAL_TEST_EMAIL_SHA256", "a" * 64), ("ANTHROPIC_API_KEY", ""),
        ]:
            cfg = pilot()
            cfg["vars"][name] = value
            self.check(cfg, PRIVATE)
        standard = "OURS_SCHEDULER_STANDARD_MODE"
        self.check(pilot(), {**PRIVATE, "WORKER_" + standard: "test"})
        self.check(pilot(), {**PRIVATE, standard: ""})
        cfg = pilot()
        cfg["secrets"] = {"required": [*CONFIG["secrets"]["required"], standard]}
        self.check(cfg, PRIVATE, INVENTORY + [{"name": standard}])
        self.check(pilot(), PRIVATE, INVENTORY[:-1])
        for name in ["OURS_SCHEDULER_STANDARD_MODE", "OURS_TRIAL_TEST_EMAIL_SHA256", "OURS_TRIAL_TEST_UNTIL", "ANTHROPIC_API_KEY",
                     "OURS_DATAFORSEO_PASSWORD", "OURS_TRIAL_CODE_CAP", "OURS_TRIAL_PILOT_APPROVED"]:
            self.check(pilot(), PRIVATE, INVENTORY + [{"name": name}])
        self.check(config(OURS_TRIAL_PILOT_APPROVED="true"))

    def test_hosted_entrypoint_enforces_guard(self):
        # OURS (2026-12-17): run both real scripts with local service and CLI recorders.
        folder = self.root / "ours/deploy/cloudflare"
        folder.mkdir(parents=True)
        shutil.copy(HERE / "prisma-push.sh", folder)
        shutil.copy(HERE.parents[2] / "package.json", self.root)
        (self.root / "bash").symlink_to("/bin/bash")
        (self.root / "node").symlink_to(shutil.which("node"))
        for name, script in {
            "redis-server": "echo redis >> calls",
            "nginx": "echo nginx >> calls",
            "pm2": '[[ "$OURS_HOSTED_TRIAL_GUARD" = true ]] && echo "pm2 $*" >> calls',
        }.items():
            stub = self.root / name
            stub.write_text(f"#!/bin/bash\n{script}\n")
            stub.chmod(0o700)
        cli = self.root / "node_modules/prisma/build/index.js"
        cli.parent.mkdir(parents=True)
        cli.write_text(r"""
            const args = process.argv.slice(2);
            const env = process.env;
            if (env.OURS_HOSTED_TRIAL_GUARD !== "true" ||
                env.PRISMA_GENERATE_SKIP_AUTOINSTALL !== "1" ||
                env.CHECKPOINT_DISABLE !== "1") process.exit(18);
            require("fs").appendFileSync("calls", args.join(" ") + "\n");
            if (env.FAIL === args[0]) process.exit(17);
        """)
        schema = "./libraries/nestjs-libraries/src/database/prisma/schema.prisma"
        steps = ["redis", "nginx", f"generate --schema {schema}",
                 f"db push --skip-generate --schema {schema}"] + [
            f"pm2 start pnpm --cwd /app/apps/{app} --name {app} -- start"
            for app in ["frontend", "backend", "orchestrator"]
        ] + ["pm2 logs"]
        calls = self.root / "calls"

        def start(**env):
            return subprocess.run(
                ["/bin/bash", str(HERE / "start.sh")], cwd=self.root, capture_output=True,
                text=True, env={"PATH": str(self.root), "OURS_HOSTED_TRIAL_GUARD": "false", **env},
            )

        # OURS (2026-12-18): the production Worker supplies no boot ID. A
        # restarted container runs the same start again.
        for fail, status, count in [("", 0, len(steps)), ("generate", 17, 3), ("db", 17, 4),
                                    ("prisma", 1, 2), ("@prisma/client", 1, 2)]:
            with self.subTest(fail=fail):
                calls.write_text("")
                for name in ["prisma", "@prisma/client"]:
                    package = self.root / "node_modules" / name / "package.json"
                    package.parent.mkdir(parents=True, exist_ok=True)
                    version = "6.5.1" if name == fail else "6.5.0"
                    package.write_text(json.dumps({"name": name, "version": version}))
                result = start(FAIL=fail)
                self.assertEqual(result.returncode, status, result.stderr)
                if fail in ("prisma", "@prisma/client"):
                    self.assertIn(f"Expected pinned and installed {fail}", result.stderr)
                self.assertEqual(calls.read_text().splitlines(), steps[:count])

    def test_unprovisioned_controller_blocks_deployment(self):
        # OURS (2026-12-18): the prototype stays in the tree but out of the
        # deploy path. Wiring any part of it back in must block all three routes.
        guard = "node check-maintenance.mjs"
        self.assertLess(WORKFLOW.index("run: " + guard), WORKFLOW.index("- name: Install pnpm"))
        self.assertEqual(CONFIG["build"]["command"], guard)
        deploy = json.loads((HERE / "package.json").read_text())["scripts"]["deploy"]
        self.assertTrue(deploy.startswith(guard + " && "))
        files = ["check-maintenance.mjs", "wrangler.jsonc", "start.sh", "src/index.ts"]
        (self.root / "src").mkdir()
        entry = (HERE / "src/maintenance.worker.ts").read_text()
        for name, text in [
            (None, None),
            ("src/index.ts", entry),
            ("src/index.ts", "const authority = env.SETTLEMENT;"),
            ("wrangler.jsonc", SOURCE.replace('"src/index.ts"', '"src/maintenance.worker.ts"')),
            ("wrangler.jsonc", SOURCE.replace('"vars": {', '"vars": {\n"OURS_MANAGED_BOOT": "1",', 1)),
            ("start.sh", ': "${OURS_MANAGED_BOOT:?Requires controlled launch}"'),
            ("start.sh", "pm2 start pnpm --no-autorestart -- start"),
        ]:
            with self.subTest(name=name, text=text and text[:40]):
                for file in files:
                    shutil.copy(HERE / file, self.root / file)
                if name:
                    (self.root / name).write_text(text)
                result = subprocess.run([shutil.which("node"), "check-maintenance.mjs"], cwd=self.root,
                                        env={"SETTLEMENT": "fixture"}, capture_output=True, text=True)
                self.assertEqual(result.returncode, 1 if name else 0, result.stderr)
                if name:
                    self.assertIn("Deployment blocked", result.stderr)

    def test_code_cap_is_required_only_for_the_wave(self):
        key = "OURS_TRIAL_CODE_CAP"
        missing = config()
        del missing["vars"][key]
        self.check(missing)
        for value in [None, False, 1, "", "0", "-1", "+1", "01", " 1", "1 ", "1\n",
                      "١", "1.0", "1e2", "Infinity", "2147483648", "9" * 100]:
            with self.subTest(value=value):
                self.check(config(**{key: value}))
        for value in ["1", "2147483647"]:
            self.check(config(**{key: value}), expected="first-five")
        self.check(json.dumps(config()).replace('"2"', '"2", "OURS_TRIAL_CODE_CAP": "1"'))
        self.check(config(), inventory=INVENTORY + [{"name": key}])
        self.check({**config(), "secrets": {"required": [*CONFIG["secrets"]["required"], key]}})
        private = config("1", OURS_TRIAL_TEST_UNTIL=deadline(50))
        for cfg, env in [(CONFIG, CLOSED), (private, PRIVATE), (config(), PUBLIC)]:
            for source in [key, "WORKER_" + key, "OURS_HOSTED_TRIAL_GUARD",
                           "WORKER_OURS_HOSTED_TRIAL_GUARD"]:
                for value in ["", "2"]:
                    self.check(cfg, {**env, source: value})
            if env != PUBLIC:
                self.check({**cfg, "vars": {**cfg["vars"], key: "2"}}, env)

    def test_explicit_confirmation_and_exact_lifetime_cap(self):
        self.check(config(), expected="first-five")
        for key in PUBLIC:
            with self.subTest(key=key):
                self.check(config(), {k: v for k, v in PUBLIC.items() if k != key})
                self.check(config(), {**PUBLIC, key: "invalid"})
        self.check(config(), CLOSED)
        self.check(config(), {**PUBLIC, "PRIVATE_TEST_CONFIRMED": "true"})
        self.check(config(), {**PUBLIC, "PRIVATE_SETTINGS_PRESENT": "true"})
        self.check(config(), {**PUBLIC, DIGEST: "a" * 64})
        for cap in [None, 6, True, "", "0", "1", "5", "7", "6 ", "06", "6.0"]:
            with self.subTest(cap=cap):
                self.check(config(cap))
        missing = config()
        del missing["vars"]["OURS_PUBLIC_TRIAL_CAP"]
        self.check(missing)
        self.check(json.dumps(config()).replace('"6"', '"6", "OURS_PUBLIC_TRIAL_CAP": "6"'))

    def test_conflicting_settings_in_all_sources(self):
        for name in [
            "OURS_TRIAL_TEST_UNTIL", "OURS_TRIAL_TEST_EMAIL", "OURS_TRIAL_TEST_EMAIL_SHA256",
            "OURS_HOSTED_TRIAL_GUARD", "OURS_TRIAL_TEST_OTHER", "NEXT_PUBLIC_OURS_TRIAL_HINT", "OURS_PUBLIC_TRIALS",
            "OURS_PUBLIC_TRIAL_CAP", "OURS_TRIAL_ONLY", "DISABLE_REGISTRATION",
            "OURS_OWNER_INVITE", "OURS_STRIPE_ALLOW_LIVE", "OURS_BILLING_MODE",
            "OURS_REAL_CHANNEL_POSTS", "OURS_ALLOW_DIRECT_POSTING", "DISABLE_X_ANALYTICS",
            "SANDBOX_CHANNEL_ENABLED", "OURS_TRIAL_HOURLY_LIMIT", "NOT_SECURED",
            "POSTIZ_GENERIC_OAUTH", "POSTIZ_OAUTH_CLIENT_ID",
            "OURS_PUBLIC_TRIAL_X", "OURS_CAPTION_WEEK_BUDGET",
        ]:
            with self.subTest(name=name):
                self.check(config(**{name: ""}))
                self.check(config(), {**PUBLIC, "WORKER_" + name: "conflict"})
                self.check(config(), inventory=INVENTORY + [{"name": name}])

    # OURS (2026-12-15): exercise each source independently, including omitted inputs.
    def test_first_five_provider_bindings(self):
        names = [
            "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE", "ANTHROPIC_CUSTOM_HEADERS",
            "OPENAI_API_KEY", "TAVILY_API_KEY", "FAL_KEY", "EVOLINK_API_KEY",
            "ELEVENSLABS_API_KEY", "RUNPOD_API_KEY", "DEEPGRAM_API_KEY",
            "OURS_DATAFORSEO_LOGIN", "OURS_DATAFORSEO_PASSWORD",
        ]
        empty = {"WORKER_" + k: "" for k in names}
        incoming = dict.fromkeys(empty, "1")
        self.check(config(), {**PUBLIC, **empty}, INVENTORY + [
            {"name": "OPENAI_OAUTH_CLIENT_ID"}, {"name": "OPENAI_APP_CHALLANGE"},
        ], "first-five")
        for name in names:
            with self.subTest(name=name):
                self.check(config(**{name: ""}))
                self.check(config(), {**PUBLIC, "WORKER_" + name: "1"})
                self.check(config(), {**PUBLIC, **empty}, INVENTORY + [{"name": name}])
        self.check(SOURCE, {**CLOSED, **incoming}, "", "closed")
        private = config("1", OURS_TRIAL_TEST_UNTIL=deadline(50))
        self.check(private, {**PRIVATE, **incoming}, "", "controlled")

    def test_target_and_inventory(self):
        for change in [
            {"name": "other"}, {"keep_vars": True}, {"workers_dev": True}, {"env": {}},
            {"containers": []}, {"routes": []}, {"secrets": {"required": ["JWT_SECRET", "DATABASE_URL"]}},
        ]:
            self.check({**config(), **change})
        for name in ["FRONTEND_URL", "NEXT_PUBLIC_BACKEND_URL", "MAIN_URL"]:
            self.check(config(**{name: "https://other.example.invalid"}))
        for bad in [
            "", "not JSON", None, {}, [], INVENTORY[:-1], INVENTORY + INVENTORY,
            [{**INVENTORY[0], "type": "plain_text"}, *INVENTORY[1:]],
            json.dumps(INVENTORY)[:-1] + ',{"name":"one","name":"two"}]',
            *[INVENTORY + [item] for item in [None, {}, "raw", {"name": 3}, {"name": ""},
                                              {"name": " X"}, {"name": "bad\nname"}]],
        ]:
            self.check(config(), inventory=bad)

    def test_dispatch(self):
        self.assertIn("github.ref == 'refs/heads/main'", WORKFLOW)
        for flag in ["confirm_first_five", "confirm_controlled_access"]:
            block = WORKFLOW.split("      " + flag + ":\n")[1].split("        default:")[0]
            self.assertIn("type: boolean", block)
            self.assertIn(block + "        default: false", WORKFLOW)
            self.assertIn("${{ inputs." + flag + " }}", WORKFLOW)
        self.assertIn("WORKER_OURS_TRIAL_TEST_EMAIL_SHA256: ${{ secrets.OURS_TRIAL_TEST_EMAIL_SHA256 }}", WORKFLOW)
        for name in ["OURS_TRIAL_TEST_EMAIL", "OURS_TRIAL_TEST_UNTIL"]:
            self.assertIn(f"secrets.{name} != ''", WORKFLOW)
            self.assertIn(f"vars.{name} != ''", WORKFLOW)
        self.assertIn("vars.OURS_TRIAL_TEST_EMAIL_SHA256 != ''", WORKFLOW)

    def test_workflow_shell(self):
        # Only these local programs are on PATH. No package manager or cloud client.
        for name in ["jq", "mktemp", "rm", "rmdir", "python3"]:
            (self.root / name).symlink_to(shutil.which(name))
        fake = self.root / "pnpm"
        fake.write_text("""#!/bin/bash
set -eu
case "$*" in
  'exec wrangler secret list --format json')
    echo list >> actions
    printf '%s' "$INVENTORY"
    exit "$LIST_STATUS" ;;
  'exec wrangler deploy --secrets-file '*)
    echo deploy >> actions
    jq -cS . "$5" > transmitted
    exit "$DEPLOY_STATUS" ;;
  *) exit 99 ;;
esac
""")
        fake.chmod(0o700)
        temp = self.root / "temp"
        temp.mkdir()
        self.source.write_text(json.dumps(config()))
        for source, flags in [
            (config(), {"WORKER_ANTHROPIC_API_KEY": " "}),
            ({**config(), "secrets": {"required": [*CONFIG["secrets"]["required"], "OPENAI_API_KEY"]}}, {}),
            (config(), {"WORKER_OURS_TRIAL_CODE_CAP": "2"}),
            (config(OURS_TRIAL_CODE_CAP="0"), {}),
            (config(), {"GITHUB_RUN_ATTEMPT": "2"}),
            (pilot(), {**PRIVATE, "GITHUB_RUN_ATTEMPT": "2"}),
            (config(), {"PRIVATE_TEST_CONFIRMED": "true"}),
            (config(), {"PRIVATE_SETTINGS_PRESENT": "true"}),
            (CONFIG, {}),
        ]:
            self.source.write_text(json.dumps(source))
            rejected = subprocess.run(
                ["/bin/bash", "-c", SCRIPT], cwd=self.root, capture_output=True, text=True,
                env={**PUBLIC, "PATH": str(self.root), "GITHUB_RUN_ATTEMPT": "1", **flags},
            )
            self.assertEqual(rejected.returncode, 1)
            self.assertFalse((self.root / "actions").exists())
        # Empty workflow slots must still reach the name check and cannot mask a retained key.
        self.source.write_text(json.dumps(config()))
        slots = {"WORKER_ANTHROPIC_API_KEY": "", "WORKER_OURS_DATAFORSEO_LOGIN": "",
                 "WORKER_OURS_DATAFORSEO_PASSWORD": ""}
        rejected = subprocess.run(
            ["/bin/bash", "-c", SCRIPT], cwd=self.root, capture_output=True, text=True,
            env={**PUBLIC, **slots, "PATH": str(self.root), "GITHUB_RUN_ATTEMPT": "1",
                 "RUNNER_TEMP": str(temp), "WORKER_EXAMPLE": "1", "DEPLOY_STATUS": "0",
                 "INVENTORY": json.dumps(INVENTORY + [{"name": "ANTHROPIC_API_KEY"}]), "LIST_STATUS": "0"},
        )
        self.assertEqual(rejected.returncode, 1)
        self.assertEqual((self.root / "actions").read_text().splitlines(), ["list"])
        self.assertNotIn("ANTHROPIC_API_KEY", rejected.stdout + rejected.stderr)
        for stage, cfg, env, read, deploy in [
            ("closed", SOURCE, {**CLOSED, DIGEST: "obsolete"}, 0, 0),
            ("controlled", config("1", OURS_TRIAL_TEST_UNTIL=deadline(50)), PRIVATE, 0, 0),
            ("first-five", config(), PUBLIC, 0, 0),
            ("pilot", pilot(), PRIVATE, 0, 0),
            ("pilot", pilot(), PRIVATE, 7, 0),
            ("read failure with plausible output", config(), PUBLIC, 7, 0),
            ("deploy failure", config(), PUBLIC, 0, 8),
        ]:
            with self.subTest(stage=stage):
                self.source.write_text(cfg if isinstance(cfg, str) else json.dumps(cfg))
                actions = self.root / "actions"
                actions.write_text("")
                result = subprocess.run(
                    ["/bin/bash", "-c", SCRIPT], cwd=self.root, capture_output=True, text=True,
                    env={**env, **slots, "PATH": str(self.root), "RUNNER_TEMP": str(temp), "GITHUB_RUN_ATTEMPT": "1",
                         "WORKER_EXAMPLE": "fictional", "INVENTORY": json.dumps(INVENTORY),
                         "LIST_STATUS": str(read), "DEPLOY_STATUS": str(deploy)},
                )
                self.assertEqual(result.returncode, read or deploy, result.stderr)
                self.assertEqual(list(temp.iterdir()), [])
                expected = ["list"] if env == PUBLIC or stage == "pilot" else []
                if not read:
                    expected.append("deploy")
                    sent = {"EXAMPLE": "fictional"}
                    if stage in ("controlled", "pilot"):
                        sent["OURS_TRIAL_TEST_EMAIL_SHA256"] = PRIVATE[DIGEST]
                    self.assertEqual(json.loads((self.root / "transmitted").read_text()), sent)
                self.assertEqual(actions.read_text().splitlines(), expected)
                for marker in ["fictional", PRIVATE[DIGEST], "JWT_SECRET"]:
                    self.assertNotIn(marker, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
