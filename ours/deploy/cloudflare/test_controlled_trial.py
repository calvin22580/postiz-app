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
COMMITTED_SOURCE = (HERE / "wrangler.jsonc").read_text()
COMMITTED = json.loads(re.sub(r"(?m)^[ \t]*//.*$", "", COMMITTED_SOURCE))
# OURS (2026-12-19): the tests start from the committed file with no Standard
# settings and admission closed (the "closed" stage), whichever stage the file
# is in today. test_committed_config checks the file itself.
CONFIG = {**COMMITTED, "vars": {**{k: v for k, v in COMMITTED["vars"].items() if k not in {
    "OURS_SCHEDULER_STANDARD_MODE", "OURS_STANDARD_TEST_SALES", "OURS_STANDARD_LIVE_SALES", "OURS_STRIPE_ALLOW_LIVE",
    "OURS_TRIAL_CODE_CAP", "OURS_AUTUMN_ALLOW_LIVE", "OURS_PHOTO_POSTS",
    "OURS_MONTH", "OURS_REAL_CHANNEL_POSTS", "OURS_PHOTO_EDITS"}}, "OURS_PUBLIC_TRIALS": "false", "OURS_PUBLIC_TRIAL_CAP": "0",
    "OURS_TRIAL_ONLY": "true", "OURS_BILLING_MODE": "stripe"}}
SOURCE = json.dumps(CONFIG, indent=2)
INVENTORY = [{"name": k, "type": "secret_text"} for k in CONFIG["secrets"]["required"]]
DIGEST = "WORKER_OURS_TRIAL_TEST_EMAIL_SHA256"
CLOSED = {"FIRST_FIVE_CONFIRMED": "false", "PRIVATE_SETTINGS_PRESENT": "false"}
PUBLIC = {**CLOSED, "FIRST_FIVE_CONFIRMED": "true"}
# OURS (2026-12-19): what a dispatch of a retired private stage sent. It
# now deploys nothing.
RETIRED_ENV = {**CLOSED, "PRIVATE_TEST_CONFIRMED": "true", DIGEST: "a" * 64}


def config(cap="6", **settings):
    # Synthetic fixtures only. The deployed configuration remains closed.
    if cap == "6":
        settings.setdefault("OURS_TRIAL_CODE_CAP", "2")
    return {**CONFIG, "vars": {**CONFIG["vars"], "OURS_PUBLIC_TRIALS": "true",
                                "OURS_PUBLIC_TRIAL_CAP": cap, **settings}}


def deadline(minutes):
    end = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=minutes)
    return end.strftime("%Y-%m-%dT%H:%M:%SZ")


# OURS (2026-12-19): the retired private stages, as their settings were.
def controlled():
    return config("1", OURS_TRIAL_TEST_UNTIL=deadline(50))


def pilot():
    return config("2", OURS_TRIAL_TEST_UNTIL=deadline(50), OURS_TRIAL_CODE_CAP="8",
                  OURS_TRIAL_PILOT_APPROVED="true")


# OURS (2026-12-19): synthetic hosted Standard stages. Production stays closed.
REFUSED = "Controlled trial configuration refused. Check the reviewed release settings.\n"
# OURS (2026-12-19): a sales confirmation that doesn't fit the settings has its own message.
UNCONFIRMED = re.compile(r"\ADeployment blocked\. STANDARD_(TEST|LIVE)_SALES_CONFIRMED=true is needed exactly when ")
STANDARD = "OURS_SCHEDULER_STANDARD_MODE"
LOCKS = {"test": "OURS_STANDARD_LOCK_TEST", "live": "OURS_STANDARD_LOCK_LIVE"}
STRIPE = [{"name": "OURS_STRIPE_SECRET_KEY"}, {"name": "OURS_STRIPE_WEBHOOK_SECRET"},
          {"name": "OURS_BILLING_REVIEW_EMAIL"}]
STANDARD_NAMES = [STANDARD, "OURS_STANDARD_TEST_SALES", "OURS_STANDARD_LIVE_SALES", "OURS_STRIPE_ALLOW_LIVE"]
NEVER = ["OURS_STRIPE_STANDARD_PRICE_ID", "OURS_SCHEDULER_TEST_ONLY"]


def standard(trial_only="true", **settings):
    merged = {**CONFIG["vars"], "OURS_TRIAL_ONLY": trial_only, **settings}
    return {**CONFIG, "vars": {k: v for k, v in merged.items() if v is not None}}


RECOGNISE_TEST = standard(OURS_SCHEDULER_STANDARD_MODE="test")
RECOGNISE_LIVE = standard(OURS_SCHEDULER_STANDARD_MODE="live", OURS_STRIPE_ALLOW_LIVE="true")
TEST_SALES = standard("false", OURS_SCHEDULER_STANDARD_MODE="test", OURS_STANDARD_TEST_SALES="true")
LIVE_SALES = standard("false", OURS_SCHEDULER_STANDARD_MODE="live", OURS_STRIPE_ALLOW_LIVE="true",
                      OURS_STANDARD_LIVE_SALES="true")
TEST_OK = {**CLOSED, "STANDARD_TEST_SALES_CONFIRMED": "true"}
LIVE_OK = {**CLOSED, "STANDARD_LIVE_SALES_CONFIRMED": "true"}
# (stage, configuration, deploy-time confirmation, recognised mode)
STAGES = [
    ("standard-recognise", RECOGNISE_TEST, CLOSED, "test"),
    ("standard-recognise", RECOGNISE_LIVE, CLOSED, "live"),
    ("standard-test-sales", TEST_SALES, TEST_OK, "test"),
    ("standard-live-sales", LIVE_SALES, LIVE_OK, "live"),
]


def stored(mode):
    return INVENTORY + STRIPE + ([{"name": LOCKS[mode]}] if mode else [])


# OURS (2026-12-19): first-five admission beside each Standard stage.
def first_five(cfg, **settings):
    return {**cfg, "vars": {**cfg["vars"], "OURS_PUBLIC_TRIALS": "true", "OURS_PUBLIC_TRIAL_CAP": "6",
                            "OURS_TRIAL_CODE_CAP": "2", **settings}}


# OURS (2026-12-19): sign-up never runs beside test sales.
FIRST_FIVE_STAGES = [("first-five+" + name, first_five(cfg), {**env, "FIRST_FIVE_CONFIRMED": "true"}, mode)
                     for name, cfg, env, mode in STAGES if name != "standard-test-sales"]


# OURS (2026-12-21): synthetic Autumn stages (OURS_BILLING_MODE=autumn).
def autumn(trial_only="true", **settings):
    return standard(trial_only, **{"OURS_BILLING_MODE": "autumn", **settings})


AUTUMN_LIVE_VARS = {"OURS_AUTUMN_ALLOW_LIVE": "true", "OURS_STRIPE_ALLOW_LIVE": "true"}
AUTUMN_TEST = autumn()
AUTUMN_TEST_SALES = autumn("false")
AUTUMN_LIVE = autumn(**AUTUMN_LIVE_VARS)
AUTUMN_LIVE_SALES = autumn("false", **AUTUMN_LIVE_VARS)
AUTUMN_TEST_OK = {**CLOSED, "AUTUMN_TEST_SALES_CONFIRMED": "true"}
AUTUMN_LIVE_OK = {**CLOSED, "AUTUMN_LIVE_SALES_CONFIRMED": "true"}
AUTUMN_LOCKS = {"test": "OURS_AUTUMN_LOCK_TEST", "live": "OURS_AUTUMN_LOCK_LIVE"}
AUTUMN_SECRETS = [{"name": "AUTUMN_SECRET_KEY"}, {"name": "OURS_AUTUMN_WEBHOOK_SECRET"}]
AUTUMN_NEVER = ["OURS_AUTUMN_ORG_ID", "OURS_SCHEDULER_AUTUMN", "OURS_SCHEDULER_AUTUMN_ORG_ID",
                "OURS_SCHEDULER_AUTUMN_SECRET_KEY"]
AUTUMN_UNCONFIRMED = re.compile(r"\ADeployment blocked\. (AUTUMN|STANDARD)_(TEST|LIVE)_SALES_CONFIRMED=true is needed exactly when ")
# (stage, configuration, deploy-time confirmation, side)
AUTUMN_STAGES = [
    ("autumn-test", AUTUMN_TEST, CLOSED, "test"),
    ("autumn-test-sales", AUTUMN_TEST_SALES, AUTUMN_TEST_OK, "test"),
    ("autumn-live", AUTUMN_LIVE, CLOSED, "live"),
    ("autumn-live-sales", AUTUMN_LIVE_SALES, AUTUMN_LIVE_OK, "live"),
]


def autumn_stored(side):
    return INVENTORY + STRIPE + AUTUMN_SECRETS + ([{"name": AUTUMN_LOCKS[side]}] if side else [])


# Sign-up runs beside Autumn's live side only, once payments are open: the
# free trial starts with a card (2026-12-22).
AUTUMN_FIRST_FIVE = [("first-five+" + name, first_five(cfg), {**env, "FIRST_FIVE_CONFIRMED": "true"}, side)
                     for name, cfg, env, side in AUTUMN_STAGES if name == "autumn-live-sales"]


# OURS (2026-12-27): photo posts beside any stage.
PHOTO_POSTS_OK = {"PHOTO_POSTS_CONFIRMED": "true"}
PHOTO_POSTS_KEY = [{"name": "ANTHROPIC_API_KEY"}]
PHOTO_POSTS_UNCONFIRMED = re.compile(r"\ADeployment blocked\. PHOTO_POSTS_CONFIRMED=true is needed exactly when ")


def photo_posts(cfg, **settings):
    return {**cfg, "vars": {**cfg["vars"], "OURS_PHOTO_POSTS": "true", **settings}}


# OURS (2026-12-24): the month of posts beside any stage.
MONTH_OK = {"MONTH_CONFIRMED": "true"}
MONTH_KEY = [{"name": "ANTHROPIC_API_KEY"}]
MONTH_UNCONFIRMED = re.compile(r"\ADeployment blocked\. MONTH_CONFIRMED=true is needed exactly when ")


def month(cfg, **settings):
    merged = {**cfg["vars"], "OURS_MONTH": "true", "OURS_REAL_CHANNEL_POSTS": "true", **settings}
    return {**cfg, "vars": {k: v for k, v in merged.items() if v is not None}}


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.source = self.root / "wrangler.jsonc"
        shutil.copy(HERE / "check-controlled-trial.py", self.root)

    def run_check(self, cfg, env, inventory=INVENTORY, *args):
        self.source.write_text(cfg if isinstance(cfg, str) else json.dumps(cfg))
        return subprocess.run(
            [sys.executable, "-B", "check-controlled-trial.py", *args], cwd=self.root, env=env,
            input=inventory if isinstance(inventory, str) else json.dumps(inventory),
            capture_output=True, text=True, check=False,
        )

    def check(self, cfg, env=PUBLIC, inventory=INVENTORY, expected=None, *args, refused=REFUSED):
        result = self.run_check(cfg, env, inventory, *args)
        self.assertEqual(result.stdout, expected + "\n" if expected else "")
        self.assertEqual(result.returncode, 0 if expected else 1)
        if expected or isinstance(refused, str):
            self.assertEqual(result.stderr, "" if expected else refused)
        else:
            self.assertRegex(result.stderr, refused)

    # OURS (2026-12-19): --locks prints nothing when the stored names fit the stage.
    def locks(self, cfg, env, inventory, refused=None):
        result = self.run_check(cfg, env, inventory, "--locks")
        self.assertEqual(result.stdout, "")
        self.assertEqual(result.returncode, 1 if refused else 0, result.stderr)
        if refused:
            self.assertIn(refused, result.stderr)
        else:
            self.assertEqual(result.stderr, "")

    def test_closed(self):
        self.check(SOURCE, CLOSED, "", "closed")
        self.check(SOURCE, PUBLIC)
        self.check(SOURCE, {**CLOSED, "FIRST_FIVE_CONFIRMED": "invalid"})
        # OURS (2026-12-19): a tester digest is refused from every source,
        # even empty: no stage sends one any more.
        for digest in ["", "obsolete", "a" * 64]:
            self.check(SOURCE, {**CLOSED, DIGEST: digest})
            self.check(SOURCE, {**CLOSED, DIGEST: digest}, "", None, "--before-inventory")

    # OURS (2026-12-19): the controlled (cap 1) and pilot (cap 2) stages are
    # retired. Their settings deploy nothing, in any mode or beside any stage.
    def test_private_stages_are_retired(self):
        for cfg in [controlled(), pilot(), config("1"), config("2"), config("2", OURS_TRIAL_CODE_CAP="8")]:
            for env in [RETIRED_ENV, CLOSED, PUBLIC, {**RETIRED_ENV, DIGEST: ""}]:
                with self.subTest(cap=cfg["vars"]["OURS_PUBLIC_TRIAL_CAP"], env=sorted(env)):
                    self.check(cfg, env, INVENTORY)
                    self.check(cfg, env, INVENTORY, None, "--before-inventory")
                    result = self.run_check(cfg, env, INVENTORY, "--locks")
                    self.assertEqual((result.returncode, result.stderr), (1, REFUSED))
                    for label in ["controlled", "pilot", "first-five"]:
                        built = {**env, "GITHUB_ACTIONS": "true", "OURS_DEPLOY_STAGE": label}
                        self.check(cfg, built, "", None, "--build")
            for _, standard_cfg, standard_env, mode in STAGES:
                merged = {**cfg, "vars": {**standard_cfg["vars"], **{k: v for k, v in cfg["vars"].items()
                                                                       if k != "OURS_TRIAL_ONLY"}}}
                self.check(merged, {**RETIRED_ENV, **{k: v for k, v in standard_env.items() if k.startswith("STANDARD_")}},
                           stored(mode), refused=re.compile(r"\A(Controlled trial configuration refused|Deployment blocked)"))
        # Their settings never ride along with an allowed stage either.
        for name, value in [("OURS_TRIAL_PILOT_APPROVED", "true"), ("OURS_TRIAL_PILOT_APPROVED", ""),
                            ("OURS_TRIAL_TEST_UNTIL", deadline(50)), ("OURS_TRIAL_TEST_UNTIL", ""),
                            ("OURS_TRIAL_TEST_OTHER", "")]:
            with self.subTest(name=name, value=value):
                self.check(config(**{name: value}))
                self.check({**CONFIG, "vars": {**CONFIG["vars"], name: value}}, CLOSED)
                self.check(standard(**{**RECOGNISE_TEST["vars"], name: value}), CLOSED)
        for name in ["OURS_TRIAL_PILOT_APPROVED", "OURS_TRIAL_TEST_UNTIL"]:
            for env, cfg in [(PUBLIC, config()), (CLOSED, CONFIG), (CLOSED, RECOGNISE_TEST)]:
                self.check(cfg, {**env, name: ""})
                self.check(cfg, {**env, "WORKER_" + name: "x"})
                self.check({**cfg, "secrets": {"required": [*CONFIG["secrets"]["required"], name]}}, env)
            # First-five also refuses the stored name.
            self.check(config(), PUBLIC, INVENTORY + [{"name": name}])
        self.check(config(), {**PUBLIC, DIGEST: ""})
        self.check(config(), PUBLIC, INVENTORY + [{"name": "OURS_TRIAL_TEST_EMAIL_SHA256"}])

    def test_hosted_entrypoint_enforces_guard(self):
        # OURS (2026-12-17): run both real scripts with local service and CLI recorders.
        folder = self.root / "ours/deploy/cloudflare"
        folder.mkdir(parents=True)
        shutil.copy(HERE / "prisma-push.sh", folder)
        shutil.copy(HERE.parents[2] / "package.json", self.root)
        (self.root / "bash").symlink_to("/bin/bash")
        for name in ["node", "mkdir", "tee"]:
            (self.root / name).symlink_to(shutil.which(name))
        for name, script in {
            "sleep": 'echo "sleep $*" >> calls',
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
                text=True, env={"PATH": str(self.root), "PM2_HOME": str(self.root / "pm2-home"),
                                "OURS_HOSTED_TRIAL_GUARD": "false", **env},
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
                    # OURS (2026-12-23): also kept for the Worker to read.
                    for output in [result.stdout, (self.root / "pm2-home/logs/schema-push.log").read_text()]:
                        self.assertIn(f"Expected pinned and installed {fail}", output)
                # A failed push waits, so that its output can be read.
                waited = ["sleep 10"] if fail else []
                self.assertEqual(calls.read_text().splitlines(), steps[:count] + waited)

    def test_every_deploy_route_runs_the_release_gate(self):
        # OURS (2026-12-19): the build command and pnpm run deploy run the release gate.
        self.assertEqual(CONFIG["build"]["command"], "python3 -B check-controlled-trial.py --build")
        deploy = json.loads((HERE / "package.json").read_text())["scripts"]["deploy"]
        self.assertEqual(deploy, "bash deploy.sh")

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
        for cfg, env in [(CONFIG, CLOSED), (config(), PUBLIC)]:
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
        self.check(config(), {**PUBLIC, "PRIVATE_SETTINGS_PRESENT": "true"})
        self.check(config(), {**PUBLIC, DIGEST: "a" * 64})
        for cap in [None, 6, True, "", "0", "1", "5", "6 ", "06", "6.0"]:
            with self.subTest(cap=cap):
                self.check(config(cap, OURS_TRIAL_CODE_CAP="2"))
        missing = config()
        del missing["vars"]["OURS_PUBLIC_TRIAL_CAP"]
        self.check(missing)
        self.check(json.dumps(config()).replace('"6"', '"6", "OURS_PUBLIC_TRIAL_CAP": "6"'))

    # OURS (2026-12-21): more than six places only when the deploy names them.
    def test_more_places_need_the_same_number_named(self):
        named = re.compile(r"\ADeployment blocked\. Opening more than 6 trial places needs TRIAL_PLACES_CONFIRMED ")
        for cap in ["7", "50", "2147483647"]:
            cfg = config(cap, OURS_TRIAL_CODE_CAP="100")
            with self.subTest(cap=cap):
                self.check(cfg, {**PUBLIC, "TRIAL_PLACES_CONFIRMED": cap}, expected="first-five")
                self.check(cfg, refused=named)
                for other in ["", "6", "true", cap + "0", " " + cap]:
                    self.check(cfg, {**PUBLIC, "TRIAL_PLACES_CONFIRMED": other}, refused=named)
        # named, but the settings open six or none
        for number in ["6", "50"]:
            self.check(config(), {**PUBLIC, "TRIAL_PLACES_CONFIRMED": number}, refused=named)
        self.check(CONFIG, {**CLOSED, "TRIAL_PLACES_CONFIRMED": "50"}, refused=named)
        # every other first-five rule still holds, and too large a number is refused
        self.check(config("50", OURS_TRIAL_CODE_CAP="100"), {**CLOSED, "TRIAL_PLACES_CONFIRMED": "50"})
        self.check(config("50"), {**PUBLIC, "TRIAL_PLACES_CONFIRMED": "50"})
        self.check(config("2147483648", OURS_TRIAL_CODE_CAP="100"),
                   {**PUBLIC, "TRIAL_PLACES_CONFIRMED": "2147483648"})
        # beside live sales, on every run of the gate
        wide = first_five(AUTUMN_LIVE_SALES, OURS_PUBLIC_TRIAL_CAP="50")
        env = {**PUBLIC, **AUTUMN_LIVE_OK, "FIRST_FIVE_CONFIRMED": "true"}
        name, inventory = "first-five+autumn-live-sales", autumn_stored("live")
        ok = {**env, "TRIAL_PLACES_CONFIRMED": "50"}
        self.check(wide, ok, inventory, name)
        self.check(wide, ok, "", "inventory-required", "--before-inventory")
        self.locks(wide, ok, inventory)
        self.check(wide, {**ok, "OURS_DEPLOY_STAGE": name}, "", name, "--build")
        for wrong in [env, {**env, "TRIAL_PLACES_CONFIRMED": "51"}]:
            for mode in ["--before-inventory", "--locks", "--build"]:
                with self.subTest(mode=mode, wrong=wrong.get("TRIAL_PLACES_CONFIRMED")):
                    built = {**wrong, "OURS_DEPLOY_STAGE": name} if mode == "--build" else wrong
                    self.check(wide, built, inventory, None, mode, refused=named)

    def test_conflicting_settings_in_all_sources(self):
        for name in [
            "OURS_TRIAL_TEST_UNTIL", "OURS_TRIAL_TEST_EMAIL", "OURS_TRIAL_TEST_EMAIL_SHA256",
            "OURS_TRIAL_PILOT_APPROVED", "OURS_HOSTED_TRIAL_GUARD", "OURS_TRIAL_TEST_OTHER", "NEXT_PUBLIC_OURS_TRIAL_HINT", "OURS_PUBLIC_TRIALS",
            "OURS_PUBLIC_TRIAL_CAP", "OURS_TRIAL_ONLY", "DISABLE_REGISTRATION",
            "OURS_OWNER_INVITE", "OURS_STRIPE_ALLOW_LIVE", "OURS_BILLING_MODE",
            "OURS_REAL_CHANNEL_POSTS", "OURS_ALLOW_DIRECT_POSTING", "DISABLE_X_ANALYTICS",
            "SANDBOX_CHANNEL_ENABLED", "OURS_TRIAL_HOURLY_LIMIT", "NOT_SECURED",
            "POSTIZ_GENERIC_OAUTH", "POSTIZ_OAUTH_CLIENT_ID",
            "OURS_PUBLIC_TRIAL_X", "OURS_CAPTION_WEEK_BUDGET",
            "COPILOTKIT_TELEMETRY_DISABLED", "MASTRA_TELEMETRY_DISABLED", "OURS_PHOTO_EDITS",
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
            "OURS_DATAFORSEO_LOGIN", "OURS_DATAFORSEO_PASSWORD", "OURS_FIRECRAWL_API_KEY",
            "OURS_GEMINI_API_KEY",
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

    # OURS (2026-12-27): photo posts go on confirmed, with their key stored.
    def test_photo_posts(self):
        for name, cfg, env, side in [("autumn-live-sales", AUTUMN_LIVE_SALES, AUTUMN_LIVE_OK, "live"), *AUTUMN_FIRST_FIVE]:
            on, sure, names = photo_posts(cfg), {**env, **PHOTO_POSTS_OK}, autumn_stored(side)
            with self.subTest(stage=name):
                self.check(on, sure, names + PHOTO_POSTS_KEY, name)
                self.locks(on, sure, names + PHOTO_POSTS_KEY)
                self.locks(on, sure, names, "Photo posts need ANTHROPIC_API_KEY stored")
                self.check(on, {**sure, "OURS_DEPLOY_STAGE": name}, "", name, "--build")
                # exactly as written, and confirmed exactly when it is on
                for value in ["false", "TRUE", "1", ""]:
                    self.check(photo_posts(cfg, OURS_PHOTO_POSTS=value), sure, names + PHOTO_POSTS_KEY)
                self.check(on, env, names + PHOTO_POSTS_KEY, refused=PHOTO_POSTS_UNCONFIRMED)
                self.check(cfg, sure, names, refused=PHOTO_POSTS_UNCONFIRMED)
                self.check(on, {**env, "PHOTO_POSTS_CONFIRMED": "yes"}, names + PHOTO_POSTS_KEY, refused=PHOTO_POSTS_UNCONFIRMED)
                # its settings are vars, never a stored secret or a workflow input
                limits = {"OURS_PHOTO_POSTS_CUSTOMER_MAX_USD": "4", "OURS_PHOTO_POSTS_MODEL": "claude-opus-5-6",
                          "OURS_PHOTO_POSTS_CHECK_MODEL": "claude-sonnet-5-6"}
                self.check(photo_posts(cfg, **limits), sure, names + PHOTO_POSTS_KEY, name)
                self.locks(photo_posts(cfg, **limits), sure, names + PHOTO_POSTS_KEY)
                for setting in ["OURS_PHOTO_POSTS", *limits]:
                    self.locks(cfg, env, names + [{"name": setting}], "Controlled trial configuration refused")
                    self.locks(on, sure, names + PHOTO_POSTS_KEY + [{"name": setting}], "Controlled trial configuration refused")
                    self.locks(cfg, {**env, "WORKER_" + setting: "true"}, names, "Controlled trial configuration refused")
                self.check(on, {**sure, "WORKER_OURS_PHOTO_POSTS": "true"}, names + PHOTO_POSTS_KEY)
        on, env = photo_posts(first_five(AUTUMN_LIVE_SALES)), {**AUTUMN_FIRST_FIVE[0][2], **PHOTO_POSTS_OK}
        names = autumn_stored("live") + PHOTO_POSTS_KEY
        self.check(photo_posts(on, ANTHROPIC_API_KEY="1"), env, names)
        # only this key: every other paid one stays out while sign-up is open
        for other in ["OPENAI_API_KEY", "FAL_KEY", "OURS_GEMINI_API_KEY"]:
            self.check(on, env, names + [{"name": other}])
        self.check(first_five(AUTUMN_LIVE_SALES), AUTUMN_FIRST_FIVE[0][2], names)

    # OURS (2026-12-24): the month goes on as a whole, confirmed, with its key.
    def test_month_of_posts(self):
        for name, cfg, env, side in [("autumn-live-sales", AUTUMN_LIVE_SALES, AUTUMN_LIVE_OK, "live"), *AUTUMN_FIRST_FIVE]:
            env, names = {**env, **MONTH_OK}, autumn_stored(side)
            for on in [month(cfg), month(cfg, OURS_PHOTO_EDITS="true")]:
                with self.subTest(stage=name, photos="OURS_PHOTO_EDITS" in on["vars"]):
                    self.check(on, env, names + MONTH_KEY, name)
                    self.locks(on, env, names + MONTH_KEY)
                    self.locks(on, env, names, "The month of posts needs ANTHROPIC_API_KEY stored")
                    self.check(on, {**env, "OURS_DEPLOY_STAGE": name}, "", name, "--build")
            with self.subTest(stage=name):
                # each needs the other, exactly as written
                for settings in [{"OURS_REAL_CHANNEL_POSTS": None}, {"OURS_REAL_CHANNEL_POSTS": "false"},
                                 {"OURS_MONTH": "false"}, {"OURS_PHOTO_EDITS": "false"}]:
                    self.check(month(cfg, **settings), env, names + MONTH_KEY)
                off = {k: v for k, v in env.items() if k not in MONTH_OK}
                for setting in ["OURS_REAL_CHANNEL_POSTS", "OURS_PHOTO_EDITS"]:
                    self.check(month(cfg, **{"OURS_MONTH": None, "OURS_REAL_CHANNEL_POSTS": None, setting: "true"}), off, names)
                self.check(month(cfg), off, names + MONTH_KEY, refused=MONTH_UNCONFIRMED)
                self.check(cfg, env, names, refused=MONTH_UNCONFIRMED)
                self.check(month(cfg), {**env, "MONTH_CONFIRMED": "yes"}, names + MONTH_KEY, refused=MONTH_UNCONFIRMED)
                # never from a stored secret, on any stage, and the key never as a var
                for setting in ["OURS_MONTH", "OURS_REAL_CHANNEL_POSTS", "OURS_PHOTO_EDITS"]:
                    self.locks(cfg, off, names + [{"name": setting}], "Controlled trial configuration refused")
                    self.locks(month(cfg), env, names + MONTH_KEY + [{"name": setting}], "Controlled trial configuration refused")
                    self.check(month(cfg), {**env, "WORKER_" + setting: "true"}, names + MONTH_KEY)
                # what it costs us and who gets it: in vars, never from a stored secret
                limits = {"OURS_MONTH_MAX_USD": "3", "OURS_MONTH_CUSTOMER_MAX_USD": "8", "OURS_MONTH_IN_TRIAL": "true",
                          "OURS_BUSINESS_LEARNING": "true", "OURS_LEARNING_FIRST_READ": "true"}
                self.check(month(cfg, **limits), env, names + MONTH_KEY, name)
                self.locks(month(cfg, **limits), env, names + MONTH_KEY)
                for setting, value in limits.items():
                    self.locks(month(cfg), env, names + MONTH_KEY + [{"name": setting}], "Controlled trial configuration refused")
                    self.locks(cfg, {**off, "WORKER_" + setting: value}, names, "Controlled trial configuration refused")
        on, env = month(first_five(AUTUMN_LIVE_SALES)), {**AUTUMN_FIRST_FIVE[0][2], **MONTH_OK}
        names = autumn_stored("live") + MONTH_KEY
        self.check(month(on, ANTHROPIC_API_KEY="1"), env, names)
        # only this key: every other paid one stays out while sign-up is open
        for other in ["OPENAI_API_KEY", "FAL_KEY", "OURS_GEMINI_API_KEY"]:
            self.check(on, env, names + [{"name": other}])
        self.check(first_five(AUTUMN_LIVE_SALES), AUTUMN_FIRST_FIVE[0][2], names)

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
        for flag in ["confirm_first_five", "confirm_standard_test_sales", "confirm_standard_live_sales",
                     "confirm_autumn_test_sales", "confirm_autumn_live_sales"]:
            block = WORKFLOW.split("      " + flag + ":\n")[1].split("        default:")[0]
            self.assertIn("type: boolean", block)
            self.assertIn(block + "        default: false", WORKFLOW)
            self.assertIn("${{ inputs." + flag + " }}", WORKFLOW)
        # OURS (2026-12-19): the retired private stages take no input and send
        # no digest. A stray private setting still blocks first-five.
        for gone in ["confirm_controlled_access", "PRIVATE_TEST_CONFIRMED", "WORKER_OURS_TRIAL_TEST_EMAIL_SHA256",
                     "controlled|pilot"]:
            self.assertNotIn(gone, WORKFLOW)
        for name in ["OURS_TRIAL_TEST_EMAIL", "OURS_TRIAL_TEST_UNTIL", "OURS_TRIAL_TEST_EMAIL_SHA256"]:
            self.assertIn(f"secrets.{name} != ''", WORKFLOW)
            self.assertIn(f"vars.{name} != ''", WORKFLOW)
        self.assertIn("STANDARD_TEST_SALES_CONFIRMED: ${{ inputs.confirm_standard_test_sales }}", WORKFLOW)
        self.assertIn("STANDARD_LIVE_SALES_CONFIRMED: ${{ inputs.confirm_standard_live_sales }}", WORKFLOW)
        self.assertIn("AUTUMN_TEST_SALES_CONFIRMED: ${{ inputs.confirm_autumn_test_sales }}", WORKFLOW)
        self.assertIn("AUTUMN_LIVE_SALES_CONFIRMED: ${{ inputs.confirm_autumn_live_sales }}", WORKFLOW)

    def test_workflow_shell(self):
        # Only these local programs are on PATH. No package manager or cloud client.
        for name in ["jq", "mktemp", "rm", "rmdir", "python3", "node"]:
            (self.root / name).symlink_to(shutil.which(name))
        # OURS (2026-12-19): the fake deploy runs Wrangler's real build command as Wrangler does.
        fake = self.root / "pnpm"
        fake.write_text("""#!/bin/bash
set -eu
case "$*" in
  'exec wrangler secret list --format json')
    echo list >> actions
    printf '%s' "$INVENTORY"
    exit "$LIST_STATUS" ;;
  'exec wrangler deploy --secrets-file '*)
    WRANGLER_COMMAND=deploy /bin/bash -c "$BUILD" > built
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
            (pilot(), RETIRED_ENV), (controlled(), RETIRED_ENV),
            (config(), {DIGEST: ""}),
            (config(), {"PRIVATE_SETTINGS_PRESENT": "true"}),
            (config("50", OURS_TRIAL_CODE_CAP="100"), {}),
            (CONFIG, {}),
        ]:
            self.source.write_text(json.dumps(source))
            rejected = subprocess.run(
                ["/bin/bash", "-c", SCRIPT], cwd=self.root, capture_output=True, text=True,
                env={**PUBLIC, "PATH": str(self.root), "GITHUB_RUN_ATTEMPT": "1", **flags},
            )
            self.assertEqual(rejected.returncode, 1)
            self.assertFalse((self.root / "actions").exists())
        # OURS (2026-12-19): sales without a fresh confirmation never reach Cloudflare.
        for source, flags in [
            (TEST_SALES, {**CLOSED}), (LIVE_SALES, TEST_OK), (LIVE_SALES, {**LIVE_OK, "GITHUB_RUN_ATTEMPT": "2"}),
            (RECOGNISE_TEST, TEST_OK), (CONFIG, LIVE_OK), (TEST_SALES, {**TEST_OK, "STANDARD_LIVE_SALES_CONFIRMED": "true"}),
            (AUTUMN_TEST_SALES, CLOSED), (AUTUMN_LIVE_SALES, {**AUTUMN_LIVE_OK, "GITHUB_RUN_ATTEMPT": "2"}),
            (AUTUMN_LIVE_SALES, AUTUMN_TEST_OK),
        ]:
            self.source.write_text(json.dumps(source))
            rejected = subprocess.run(
                ["/bin/bash", "-c", SCRIPT], cwd=self.root, capture_output=True, text=True,
                env={"PATH": str(self.root), "GITHUB_RUN_ATTEMPT": "1", **flags},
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
        lock = "Standard recognition does not match the lock on the Worker"
        for stage, cfg, env, read, deploy, inventory, refused in [
            ("closed", SOURCE, CLOSED, 0, 0, INVENTORY, None),
            ("first-five", config(), PUBLIC, 0, 0, INVENTORY, None),
            ("first-five", config(), PUBLIC, 7, 0, INVENTORY, None),
            ("read failure with plausible output", config(), PUBLIC, 7, 0, INVENTORY, None),
            ("deploy failure", config(), PUBLIC, 0, 8, INVENTORY, None),
            *[(name, cfg, env, 0, 0, stored(mode), None) for name, cfg, env, mode in STAGES + FIRST_FIVE_STAGES],
            # OURS (2026-12-21): the Autumn stages, and Standard's lock held into one.
            *[(name, cfg, env, 0, 0, autumn_stored(side), None) for name, cfg, env, side in AUTUMN_STAGES + AUTUMN_FIRST_FIVE],
            ("autumn-test", AUTUMN_TEST, CLOSED, 0, 0, autumn_stored("test") + stored("test")[-1:], lock),
            ("closed", SOURCE, CLOSED, 0, 0, stored("test"), lock),
            ("first-five+standard-live-sales", first_five(LIVE_SALES), {**LIVE_OK, "FIRST_FIVE_CONFIRMED": "true"},
             0, 0, stored("test"), lock),
            ("first-five+standard-recognise", first_five(RECOGNISE_TEST), PUBLIC, 0, 0, stored(None), lock),
            ("first-five", config(), PUBLIC, 0, 0, stored("test"), lock),
            ("standard-live-sales", LIVE_SALES, LIVE_OK, 0, 0, stored("live") + [{"name": LOCKS["test"]}], lock),
        ]:
            with self.subTest(stage=stage, refused=refused):
                self.source.write_text(cfg if isinstance(cfg, str) else json.dumps(cfg, indent=2))
                actions = self.root / "actions"
                actions.write_text("")
                result = subprocess.run(
                    ["/bin/bash", "-c", SCRIPT], cwd=self.root, capture_output=True, text=True,
                    env={**env, **slots, "PATH": str(self.root), "RUNNER_TEMP": str(temp), "GITHUB_RUN_ATTEMPT": "1",
                         "WORKER_EXAMPLE": "fictional", "INVENTORY": json.dumps(inventory),
                         "LIST_STATUS": str(read), "DEPLOY_STATUS": str(deploy), "GITHUB_ACTIONS": "true",
                         "BUILD": CONFIG["build"]["command"]},
                )
                self.assertEqual(result.returncode, 1 if refused else read or deploy, result.stderr)
                self.assertEqual(list(temp.iterdir()), [])
                # OURS (2026-12-19): every stage reads the stored names before building.
                expected = ["list"]
                if refused:
                    self.assertIn(refused, result.stderr)
                    self.assertEqual(actions.read_text().splitlines(), expected)
                    continue
                if not read:
                    expected.append("deploy")
                    built = "first-five" if stage == "deploy failure" else stage
                    self.assertEqual((self.root / "built").read_text(), built + "\n")
                    self.assertEqual(json.loads((self.root / "transmitted").read_text()), {"EXAMPLE": "fictional"})
                self.assertEqual(actions.read_text().splitlines(), expected)
                for marker in ["fictional", "JWT_SECRET"]:
                    self.assertNotIn(marker, result.stdout + result.stderr)

    # OURS (2026-12-19): the closed stage the other tests start from.
    def test_closed_config(self):
        self.assertFalse(set(STANDARD_NAMES + NEVER + list(LOCKS.values())).intersection(CONFIG["vars"]))
        self.assertEqual(CONFIG["vars"]["OURS_TRIAL_ONLY"], "true")
        self.check(SOURCE, CLOSED, "", "closed")
        self.check(SOURCE, {}, "", "closed")
        self.check(SOURCE, CLOSED, "", "closed", "--before-inventory")
        self.locks(SOURCE, CLOSED, INVENTORY)
        self.locks(SOURCE, CLOSED, INVENTORY + STRIPE)
        self.locks(SOURCE, CLOSED, INVENTORY + [{"name": "OURS_PHOTO_EDITS"}], "Controlled trial configuration refused")
        self.check(SOURCE, {**CLOSED, "OURS_DEPLOY_STAGE": "closed"}, "", "closed", "--build")

    # OURS (2026-12-19): upstream's AI helper must not report usage to
    # CopilotKit, Segment or Mastra's PostHog.
    def test_ai_helper_telemetry_stays_off(self):
        self.check(SOURCE, CLOSED, "", "closed")
        for name in ["COPILOTKIT_TELEMETRY_DISABLED", "MASTRA_TELEMETRY_DISABLED"]:
            with self.subTest(name=name):
                self.assertEqual(COMMITTED["vars"][name], "true")
                missing = json.loads(SOURCE)
                del missing["vars"][name]
                self.check(missing, CLOSED, "")
                for value in ["false", "1", "", "TRUE", " true"]:
                    self.check({**CONFIG, "vars": {**CONFIG["vars"], name: value}}, CLOSED, "")

    # OURS (2026-12-19): the committed file is what production runs.
    def test_committed_config(self):
        # OURS (2026-12-24): billing through Autumn's live side, as go-live.md
        # opens it: recognised (C3), sold (D2), then with sign-up open (D6).
        committed = COMMITTED["vars"]
        if committed["OURS_BILLING_MODE"] == "autumn":
            env, expected, name = CLOSED, AUTUMN_LIVE, "autumn-live"
            if committed["OURS_TRIAL_ONLY"] == "false":
                env, expected, name = AUTUMN_LIVE_OK, AUTUMN_LIVE_SALES, "autumn-live-sales"
            if committed["OURS_PUBLIC_TRIALS"] == "true":
                cap = committed["OURS_PUBLIC_TRIAL_CAP"]
                expected = first_five(expected, OURS_PUBLIC_TRIAL_CAP=cap, OURS_TRIAL_CODE_CAP=committed["OURS_TRIAL_CODE_CAP"])
                env, name = {**env, "FIRST_FIVE_CONFIRMED": "true"}, "first-five+" + name
                if cap != "6":
                    env["TRIAL_PLACES_CONFIRMED"] = cap
            names = autumn_stored("live")
            # OURS (2026-12-27): with photo posts, once they are switched on
            if "OURS_PHOTO_POSTS" in committed:
                limits = {k: v for k, v in committed.items() if k.startswith("OURS_PHOTO_POSTS_")}
                env, expected, names = {**env, **PHOTO_POSTS_OK}, photo_posts(expected, **limits), names + PHOTO_POSTS_KEY
            # OURS (2026-12-24): with the month of posts, once it is switched on
            if "OURS_MONTH" in committed:
                photos = {k: v for k, v in committed.items() if k == "OURS_PHOTO_EDITS"}
                env, expected, names = {**env, **MONTH_OK}, month(expected, **photos), names + [k for k in MONTH_KEY if k not in names]
            self.assertEqual(committed, expected["vars"])
            self.check(COMMITTED_SOURCE, env, names, name)
            self.locks(COMMITTED_SOURCE, env, names)
            # the locks and keys of the test side, or of the old path
            self.locks(COMMITTED_SOURCE, env, autumn_stored("test") + PHOTO_POSTS_KEY, "does not match the lock")
            self.locks(COMMITTED_SOURCE, env, stored("live") + PHOTO_POSTS_KEY, "does not match the lock")
            self.locks(COMMITTED_SOURCE, env, autumn_stored("test") + MONTH_KEY, "does not match the lock")
            self.locks(COMMITTED_SOURCE, env, stored("live") + MONTH_KEY, "does not match the lock")
            return
        # OURS (2026-12-19): the rehearsal's first step commits admission
        # beside test recognition (stripe-rollout.md); otherwise it is closed.
        if COMMITTED["vars"].get("OURS_PUBLIC_TRIALS") == "true":
            cap = COMMITTED["vars"]["OURS_TRIAL_CODE_CAP"]
            self.assertEqual(COMMITTED["vars"], first_five(RECOGNISE_TEST, OURS_TRIAL_CODE_CAP=cap)["vars"])
            self.check(COMMITTED_SOURCE, PUBLIC, stored("test"), "first-five+standard-recognise")
            self.check(COMMITTED_SOURCE, PUBLIC, "", "inventory-required", "--before-inventory")
            self.check(COMMITTED_SOURCE, CLOSED, stored("test"))
            return
        # OURS (2026-12-19): the rehearsal's test payments (step 3).
        if COMMITTED["vars"].get("OURS_STANDARD_TEST_SALES") == "true":
            self.assertEqual(COMMITTED["vars"], TEST_SALES["vars"])
            self.check(COMMITTED_SOURCE, TEST_OK, "", "standard-test-sales")
            self.check(COMMITTED_SOURCE, CLOSED, "", refused=re.compile("STANDARD_TEST_SALES_CONFIRMED"))
            self.check(COMMITTED_SOURCE, {**TEST_OK, "FIRST_FIVE_CONFIRMED": "true"}, "",
                       refused=re.compile(r"\A(Controlled trial configuration refused|Deployment blocked)"))
            self.locks(COMMITTED_SOURCE, TEST_OK, stored("test"))
            return
        self.assertEqual(COMMITTED["vars"], RECOGNISE_TEST["vars"])
        self.assertEqual(COMMITTED["vars"]["OURS_PUBLIC_TRIALS"], "false")
        self.check(COMMITTED_SOURCE, CLOSED, "", "standard-recognise")
        self.check(COMMITTED_SOURCE, {}, "", "standard-recognise", "--before-inventory")
        self.locks(COMMITTED_SOURCE, CLOSED, stored("test"))
        self.locks(COMMITTED_SOURCE, CLOSED, INVENTORY + STRIPE, "does not match the lock")
        # OURS (2026-12-22): a stored OURS_PHOTO_EDITS would switch photo touch-ups on at this stage
        self.locks(COMMITTED_SOURCE, CLOSED, stored("test") + [{"name": "OURS_PHOTO_EDITS"}],
                   "Controlled trial configuration refused")

    def test_standard_stages(self):
        for name, cfg, env, mode in STAGES:
            with self.subTest(stage=name, mode=mode):
                self.check(cfg, env, "", name)
                self.check(cfg, env, "", name, "--before-inventory")
                self.locks(cfg, env, stored(mode))
                self.check(cfg, {**env, "OURS_DEPLOY_STAGE": name}, "", name, "--build")
                email = standard(**{**cfg["vars"], "OURS_BILLING_REVIEW_EMAIL": "billing@kanosena.com"})
                self.check(email, env, "", name)
                self.locks(email, env, [n for n in stored(mode) if n["name"] != "OURS_BILLING_REVIEW_EMAIL"])

    # OURS (2026-12-19): new businesses can join the trial while Standard is
    # recognised or sold. Each part keeps its own rules and confirmation.
    def test_first_five_beside_standard(self):
        lock = "Standard recognition does not match the lock on the Worker"
        for name, cfg, env, mode in FIRST_FIVE_STAGES:
            with self.subTest(stage=name):
                inventory = stored(mode)
                self.check(cfg, env, inventory, name)
                self.check(cfg, env, inventory, "inventory-required", "--before-inventory")
                self.locks(cfg, env, inventory)
                for held in [None, "live" if mode == "test" else "test"]:
                    self.locks(cfg, env, stored(held), lock)
                self.locks(cfg, env, stored(mode) + stored("live" if mode == "test" else "test")[-1:], lock)
                # The full check alone also refuses the other mode's lock.
                self.check(cfg, env, stored(mode) + stored("live" if mode == "test" else "test")[-1:])
                # Admission needs its own confirmation, whatever Standard does.
                self.check(cfg, {**env, "FIRST_FIVE_CONFIRMED": "false"}, inventory)
                self.check(cfg, {k: v for k, v in env.items() if k != "FIRST_FIVE_CONFIRMED"}, inventory)
                # Sales need theirs, and admission never stands in for it.
                if name.endswith("sales"):
                    plain = {k: v for k, v in env.items() if not k.startswith("STANDARD_")}
                    self.check(cfg, plain, inventory, refused=UNCONFIRMED)
                else:
                    for flag in ["STANDARD_TEST_SALES_CONFIRMED", "STANDARD_LIVE_SALES_CONFIRMED"]:
                        self.check(cfg, {**env, flag: "true"}, inventory, refused=UNCONFIRMED)
                # Every first-five rule still holds.
                for bad_env in [{"PRIVATE_SETTINGS_PRESENT": "true"}, {DIGEST: ""},
                                {DIGEST: "a" * 64}, {"WORKER_ANTHROPIC_API_KEY": "1"}]:
                    self.check(cfg, {**env, **bad_env}, inventory)
                for provider in ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OURS_DATAFORSEO_LOGIN"]:
                    self.check(cfg, env, inventory + [{"name": provider}])
                    self.check(first_five(cfg, **{provider: "x"}), env, inventory)
                for key, value in [("OURS_TRIAL_CODE_CAP", "0"), ("OURS_TRIAL_CODE_CAP", None),
                                   ("OURS_PUBLIC_TRIAL_CAP", "5"), ("OURS_TRIAL_PILOT_APPROVED", "true"),
                                   ("OURS_TRIAL_TEST_UNTIL", deadline(50)), ("MAIN_URL", "https://other.example.invalid")]:
                    changed = first_five(cfg)
                    changed["vars"][key] = value
                    if value is None:
                        del changed["vars"][key]
                    self.check(changed, env, inventory)
                # Stored names the first-five check refuses, beside the lock.
                for stored_name in ["OURS_TRIAL_TEST_EMAIL_SHA256", "OURS_TRIAL_CODE_CAP", "OURS_TRIAL_PILOT_APPROVED"]:
                    self.check(cfg, env, inventory + [{"name": stored_name}])
        # OURS (2026-12-19): sign-up is never open while test payments are.
        test_sales = first_five(TEST_SALES)
        both = {**TEST_OK, "FIRST_FIVE_CONFIRMED": "true"}
        for env in [both, {**both, "FIRST_FIVE_CONFIRMED": "false"}, TEST_OK]:
            self.check(test_sales, env, stored("test"))
            self.check(test_sales, env, stored("test"), None, "--before-inventory")

    def test_sales_need_their_own_confirmation(self):
        values = [None, "true", "false", "", "TRUE", "yes", "1"]
        for name, cfg, env, _ in [("closed", CONFIG, CLOSED, None), *STAGES]:
            for test in values:
                for live in values:
                    with self.subTest(stage=name, test=test, live=live):
                        flags = {k: v for k, v in [("STANDARD_TEST_SALES_CONFIRMED", test),
                                                   ("STANDARD_LIVE_SALES_CONFIRMED", live)] if v is not None}
                        plain = {k: v for k, v in env.items() if not k.startswith("STANDARD_")}
                        off = (test in (None, "false"), live in (None, "false"))
                        ok = {"standard-test-sales": (test == "true", off[1]),
                              "standard-live-sales": (off[0], live == "true")}.get(name, off) == (True, True)
                        self.check(cfg, {**plain, **flags}, "", name if ok else None, refused=UNCONFIRMED)
        # The trial stages never take a sales confirmation either.
        for cfg, env in [(config(), PUBLIC)]:
            for flag in ["STANDARD_TEST_SALES_CONFIRMED", "STANDARD_LIVE_SALES_CONFIRMED"]:
                self.check(cfg, {**env, flag: "true"}, INVENTORY, refused=UNCONFIRMED)
                self.check(cfg, {**env, flag: "true"}, INVENTORY, None, "--before-inventory", refused=UNCONFIRMED)

    def test_forbidden_standard_combinations(self):
        def vary(base, **changes):
            return standard(**{**base["vars"], **changes})
        bad = [
            *[standard(OURS_SCHEDULER_STANDARD_MODE=v) for v in ["", "TEST", "Live", "both", "test ", "off"]],
            standard(None), standard(""), standard("TRUE"), standard("false"),
            standard(OURS_STRIPE_ALLOW_LIVE="true"), standard(OURS_STANDARD_TEST_SALES="true"),
            standard(OURS_STANDARD_LIVE_SALES="true"), standard("false", OURS_STANDARD_TEST_SALES="true"),
            standard("false", OURS_STANDARD_LIVE_SALES="true", OURS_STRIPE_ALLOW_LIVE="true"),
            vary(RECOGNISE_TEST, OURS_STRIPE_ALLOW_LIVE="true"), vary(RECOGNISE_TEST, OURS_TRIAL_ONLY="false"),
            vary(RECOGNISE_LIVE, OURS_STRIPE_ALLOW_LIVE=None), vary(RECOGNISE_LIVE, OURS_STRIPE_ALLOW_LIVE="TRUE"),
            vary(RECOGNISE_LIVE, OURS_TRIAL_ONLY="false"),
            *[vary(RECOGNISE_TEST, **{k: v}) for k in ["OURS_STANDARD_TEST_SALES", "OURS_STANDARD_LIVE_SALES"]
              for v in ["false", ""]],
            vary(TEST_SALES, OURS_TRIAL_ONLY="true"), vary(TEST_SALES, OURS_TRIAL_ONLY=None),
            vary(TEST_SALES, OURS_STRIPE_ALLOW_LIVE="true"), vary(TEST_SALES, OURS_STANDARD_LIVE_SALES="true"),
            vary(TEST_SALES, OURS_STANDARD_LIVE_SALES="false"), vary(TEST_SALES, OURS_SCHEDULER_STANDARD_MODE="live"),
            vary(TEST_SALES, OURS_SCHEDULER_STANDARD_MODE="live", OURS_STRIPE_ALLOW_LIVE="true"),
            vary(TEST_SALES, OURS_SCHEDULER_STANDARD_MODE=None),
            *[vary(TEST_SALES, OURS_STANDARD_TEST_SALES=v) for v in ["TRUE", "1", "", "false", "true "]],
            vary(LIVE_SALES, OURS_STRIPE_ALLOW_LIVE=None), vary(LIVE_SALES, OURS_STRIPE_ALLOW_LIVE="1"),
            vary(LIVE_SALES, OURS_SCHEDULER_STANDARD_MODE="test"), vary(LIVE_SALES, OURS_TRIAL_ONLY="true"),
            vary(LIVE_SALES, OURS_STANDARD_TEST_SALES="true"), vary(LIVE_SALES, OURS_STANDARD_TEST_SALES="false"),
            *[vary(LIVE_SALES, OURS_STANDARD_LIVE_SALES=v) for v in ["yes", "", "false"]],
            # Standard never rides along with a trial stage, and trial stages keep trial-only on.
            config(OURS_TRIAL_ONLY="false"),
            # First-five takes a Standard stage only exactly as that stage is.
            first_five(TEST_SALES, OURS_TRIAL_ONLY="true"), first_five(RECOGNISE_TEST, OURS_TRIAL_ONLY="false"),
            first_five(LIVE_SALES, OURS_STANDARD_TEST_SALES="true"), first_five(TEST_SALES, OURS_STRIPE_ALLOW_LIVE="true"),
            first_five(RECOGNISE_LIVE, OURS_STRIPE_ALLOW_LIVE=None),
            config("1", OURS_TRIAL_TEST_UNTIL=deadline(50), OURS_SCHEDULER_STANDARD_MODE="test"),
            config("1", OURS_TRIAL_TEST_UNTIL=deadline(50), OURS_TRIAL_ONLY="false"),
            config("1", OURS_TRIAL_TEST_UNTIL=deadline(50), OURS_STANDARD_TEST_SALES="true"),
            config("6", OURS_STRIPE_ALLOW_LIVE="true"),
        ]
        for index, cfg in enumerate(bad):
            for env in [CLOSED, TEST_OK, LIVE_OK, PUBLIC, RETIRED_ENV]:
                with self.subTest(index=index, env=sorted(k for k, v in env.items() if v == "true")):
                    self.check(cfg, env, INVENTORY)
                    self.check(cfg, env, INVENTORY, None, "--before-inventory")
                    result = self.run_check(cfg, env, stored("test"), "--locks")
                    self.assertEqual((result.returncode, result.stderr), (1, REFUSED))

    def test_standard_alternate_sources(self):
        for name, cfg, env, mode in [("closed", CONFIG, CLOSED, None), *STAGES]:
            with self.subTest(stage=name):
                for key in STANDARD_NAMES + NEVER + list(LOCKS.values()):
                    self.check(cfg, {**env, key: ""}, INVENTORY)
                    self.check(cfg, {**env, "WORKER_" + key: "x"}, INVENTORY)
                    self.check(standard(**{**cfg["vars"], key: "true"}) if key not in STANDARD_NAMES
                               else {**cfg, "secrets": {"required": [*CONFIG["secrets"]["required"], key]}},
                               env, INVENTORY)
                for key in NEVER + ["OURS_TRIAL_ONLY", "OURS_BILLING_MODE", "FRONTEND_URL", *STANDARD_NAMES]:
                    self.locks(cfg, env, stored(mode) + [{"name": key}], "configuration refused")
                for key in ["OURS_STRIPE_SECRET_KEY", "OURS_STRIPE_WEBHOOK_SECRET"]:
                    self.check(standard(**{**cfg["vars"], key: "fixture"}), env, INVENTORY)
                for value in ["", "billing", "billing@", "a@b", "a b@kanosena.com", "billing@kanosena.com\n"]:
                    self.check(standard(**{**cfg["vars"], "OURS_BILLING_REVIEW_EMAIL": value}), env, INVENTORY)
                # A stale stage from an earlier deploy never stands in for the gate.
                self.check(cfg, {**env, "OURS_DEPLOY_STAGE": name}, INVENTORY)
                self.check(cfg, {**env, "OURS_DEPLOY_STAGE": name}, INVENTORY, None, "--before-inventory")

    def test_stripe_key_mode_when_sent(self):
        key = "WORKER_OURS_STRIPE_SECRET_KEY"
        for name, cfg, env, mode in STAGES:
            other = "live" if mode == "test" else "test"
            for value in [f"sk_{mode}_fixture", f"rk_{mode}_fixture", f" sk_{mode}_fixture "]:
                self.check(cfg, {**env, key: value}, "", name)
            for value in [f"sk_{other}_fixture", f"rk_{other}_fixture", f"pk_{mode}_fixture", "fixture"]:
                self.check(cfg, {**env, key: value}, INVENTORY)
            # A key sent with this deploy counts as stored.
            names = [n for n in stored(mode) if n["name"] != "OURS_STRIPE_SECRET_KEY"]
            self.locks(cfg, {**env, key: f"sk_{mode}_fixture"}, names)
        self.check(SOURCE, {**CLOSED, key: "sk_live_fixture"}, "", "closed")

    # OURS (2026-12-19): an empty or partial secret list is not "no lock held".
    def test_partial_secret_list_fails_closed(self):
        missing = "The Worker's secret list is missing required names"
        for cfg, env in [(CONFIG, CLOSED), (config(), PUBLIC)]:
            self.locks(cfg, env, [], missing)
            self.locks(cfg, env, INVENTORY[1:], missing)

    def test_recognition_locks(self):
        lock = "Standard recognition does not match the lock on the Worker"
        for name, cfg, env, mode in [("closed", CONFIG, CLOSED, None), *STAGES]:
            for held in [[], ["test"], ["live"], ["live", "test"]]:
                with self.subTest(stage=name, mode=mode, held=held):
                    inventory = INVENTORY + STRIPE + [{"name": LOCKS[m]} for m in held]
                    self.locks(cfg, env, inventory, None if held == ([mode] if mode else []) else lock)
        for cfg, env in [(config(), PUBLIC)]:
            self.locks(cfg, env, INVENTORY)
            for held in ["test", "live"]:
                self.locks(cfg, env, INVENTORY + [{"name": LOCKS[held]}], lock)
        need = "Standard needs OURS_STRIPE_SECRET_KEY"
        for name, cfg, env, mode in STAGES:
            with self.subTest(stage=name, mode=mode):
                for missing in ["OURS_STRIPE_SECRET_KEY", "OURS_STRIPE_WEBHOOK_SECRET", "OURS_BILLING_REVIEW_EMAIL"]:
                    self.locks(cfg, env, [n for n in stored(mode) if n["name"] != missing], need)
                both = standard(**{**cfg["vars"], "OURS_BILLING_REVIEW_EMAIL": "billing@kanosena.com"})
                self.locks(both, env, stored(mode), need)
                for bad in ["", "not JSON", {}, [None], stored(mode) + stored(mode),
                            stored(mode) + [{"name": "X", "type": "plain_text"}]]:
                    self.locks(cfg, env, bad, "configuration refused")

    # OURS (2026-12-21): the Autumn stages, each exactly as listed.
    def test_autumn_stages(self):
        for name, cfg, env, side in AUTUMN_STAGES + AUTUMN_FIRST_FIVE:
            with self.subTest(stage=name):
                inventory = autumn_stored(side)
                if name.startswith("first-five"):
                    self.check(cfg, env, inventory, name)
                    self.check(cfg, env, inventory, "inventory-required", "--before-inventory")
                    self.check(cfg, {**env, "OURS_DEPLOY_STAGE": name}, "", name, "--build")
                else:
                    self.check(cfg, env, "", name)
                    self.check(cfg, env, "", name, "--before-inventory")
                    self.check(cfg, {**env, "OURS_DEPLOY_STAGE": name}, "", name, "--build")
                    email = standard(**{**cfg["vars"], "OURS_BILLING_REVIEW_EMAIL": "billing@kanosena.com"})
                    self.check(email, env, "", name)
                    self.locks(email, env, [n for n in inventory if n["name"] != "OURS_BILLING_REVIEW_EMAIL"])
                self.locks(cfg, env, inventory)
        # Sign-up never runs while Autumn bills on its test side, or on its
        # live side with payments closed.
        for cfg, env, side in [(AUTUMN_TEST, CLOSED, "test"), (AUTUMN_TEST_SALES, AUTUMN_TEST_OK, "test"),
                               (AUTUMN_LIVE, CLOSED, "live")]:
            both = {**env, "FIRST_FIVE_CONFIRMED": "true"}
            self.check(first_five(cfg), both, autumn_stored(side))
            self.check(first_five(cfg), both, autumn_stored(side), None, "--before-inventory")

    def test_autumn_sales_need_their_own_confirmation(self):
        flags = ["STANDARD_TEST_SALES_CONFIRMED", "STANDARD_LIVE_SALES_CONFIRMED",
                 "AUTUMN_TEST_SALES_CONFIRMED", "AUTUMN_LIVE_SALES_CONFIRMED"]
        for name, cfg, env, _ in [("closed", CONFIG, CLOSED, None), *STAGES, *AUTUMN_STAGES]:
            mine = [k for k, v in env.items() if k in flags and v == "true"]
            plain = {k: v for k, v in env.items() if k not in flags}
            with self.subTest(stage=name):
                if mine:
                    self.check(cfg, plain, "", refused=AUTUMN_UNCONFIRMED)
                    self.check(cfg, {**plain, mine[0]: "TRUE"}, "", refused=AUTUMN_UNCONFIRMED)
                for flag in flags:
                    if flag not in mine:
                        self.check(cfg, {**env, flag: "true"}, "", refused=AUTUMN_UNCONFIRMED)
                        self.check(cfg, {**env, flag: "false"}, "", name)
                        self.check(cfg, {**env, flag: "yes"}, "", refused=AUTUMN_UNCONFIRMED)

    def test_forbidden_autumn_combinations(self):
        bad = [
            *[autumn(OURS_BILLING_MODE=v) for v in ["Autumn", "", "autumn ", "both", "none"]],
            autumn(None), autumn(""), autumn("TRUE"),
            autumn(OURS_AUTUMN_ALLOW_LIVE="true"), autumn(OURS_STRIPE_ALLOW_LIVE="true"),
            autumn(OURS_AUTUMN_ALLOW_LIVE="TRUE", OURS_STRIPE_ALLOW_LIVE="true"),
            autumn(OURS_AUTUMN_ALLOW_LIVE="false"), autumn("false", OURS_AUTUMN_ALLOW_LIVE="true"),
            # Standard's settings never ride along with Autumn, nor Autumn's with Stripe.
            autumn(OURS_SCHEDULER_STANDARD_MODE="test"), autumn("false", OURS_STANDARD_TEST_SALES="true"),
            autumn(OURS_STANDARD_LIVE_SALES="true", **AUTUMN_LIVE_VARS),
            standard(OURS_AUTUMN_ALLOW_LIVE="true"), standard(OURS_AUTUMN_ALLOW_LIVE="false"),
            standard(OURS_SCHEDULER_STANDARD_MODE="test", OURS_AUTUMN_ALLOW_LIVE="true"),
            # Secrets and never-on-hosted names stay out of vars.
            autumn(AUTUMN_SECRET_KEY="am_sk_test_fixture"), autumn(OURS_AUTUMN_WEBHOOK_SECRET="whsec_fixture"),
            *[autumn(**{name: "x"}) for name in AUTUMN_NEVER + list(AUTUMN_LOCKS.values())],
            first_five(AUTUMN_TEST), first_five(AUTUMN_TEST_SALES),
            first_five(AUTUMN_LIVE, OURS_AUTUMN_ALLOW_LIVE="false"),
        ]
        for index, cfg in enumerate(bad):
            for env in [CLOSED, AUTUMN_TEST_OK, AUTUMN_LIVE_OK, PUBLIC, {**AUTUMN_TEST_OK, "FIRST_FIVE_CONFIRMED": "true"},
                        {**AUTUMN_LIVE_OK, "FIRST_FIVE_CONFIRMED": "true"}]:
                with self.subTest(index=index, env=sorted(k for k, v in env.items() if v == "true")):
                    self.check(cfg, env, autumn_stored("test"), refused=re.compile(
                        r"\A(Controlled trial configuration refused|Deployment blocked)"))
                    result = self.run_check(cfg, env, autumn_stored("test"), "--before-inventory")
                    self.assertEqual(result.returncode, 1)

    def test_autumn_alternate_sources(self):
        for name, cfg, env, side in [("closed", CONFIG, CLOSED, None), *AUTUMN_STAGES]:
            with self.subTest(stage=name):
                for key in ["OURS_AUTUMN_ALLOW_LIVE", "OURS_BILLING_MODE", *AUTUMN_NEVER, *AUTUMN_LOCKS.values()]:
                    self.check(cfg, {**env, key: ""}, INVENTORY)
                    self.check(cfg, {**env, "WORKER_" + key: "x"}, INVENTORY)
                    self.check({**cfg, "secrets": {"required": [*CONFIG["secrets"]["required"], key]}}, env, INVENTORY)
                for key in ["OURS_AUTUMN_ALLOW_LIVE", "OURS_BILLING_MODE", *AUTUMN_NEVER]:
                    self.locks(cfg, env, autumn_stored(side) + [{"name": key}], "configuration refused")

    def test_autumn_keys_when_sent(self):
        for name, cfg, env, side in AUTUMN_STAGES:
            other = "live" if side == "test" else "test"
            for key, good, bad in [("WORKER_AUTUMN_SECRET_KEY", f"am_sk_{side}_fixture", f"am_sk_{other}_fixture"),
                                   ("WORKER_OURS_STRIPE_SECRET_KEY", f"sk_{side}_fixture", f"rk_{other}_fixture")]:
                with self.subTest(stage=name, key=key):
                    self.check(cfg, {**env, key: good}, "", name)
                    self.check(cfg, {**env, key: f" {good} "}, "", name)
                    for value in [bad, "fixture", "am_pk_test_fixture"]:
                        self.check(cfg, {**env, key: value}, INVENTORY)
                    # A key sent with this deploy counts as stored.
                    names = [n for n in autumn_stored(side) if "WORKER_" + n["name"] != key]
                    self.locks(cfg, {**env, key: good}, names)

    # OURS (2026-12-21): Autumn's locks, and the hand-over from Standard's.
    def test_autumn_locks(self):
        autumn_lock = "Autumn billing does not match the lock on the Worker"
        standard_lock = "Standard recognition does not match the lock on the Worker"
        for name, cfg, env, side in [("closed", CONFIG, CLOSED, None), ("standard-recognise", RECOGNISE_TEST, CLOSED, None),
                                     *AUTUMN_STAGES]:
            base = autumn_stored(None) + (stored("test")[-1:] if name == "standard-recognise" else [])
            for held in [[], ["test"], ["live"], ["live", "test"]]:
                with self.subTest(stage=name, held=held):
                    inventory = base + [{"name": AUTUMN_LOCKS[s]} for s in held]
                    self.locks(cfg, env, inventory, None if held == ([side] if side else []) else autumn_lock)
        for name, cfg, env, side in AUTUMN_STAGES:
            with self.subTest(stage=name):
                # Standard's test lock is given up before Autumn starts.
                self.locks(cfg, env, autumn_stored(side) + stored("test")[-1:], standard_lock)
                need = "Autumn needs AUTUMN_SECRET_KEY"
                for missing in ["AUTUMN_SECRET_KEY", "OURS_AUTUMN_WEBHOOK_SECRET", "OURS_STRIPE_SECRET_KEY",
                                "OURS_STRIPE_WEBHOOK_SECRET", "OURS_BILLING_REVIEW_EMAIL"]:
                    self.locks(cfg, env, [n for n in autumn_stored(side) if n["name"] != missing], need)
                both = standard(**{**cfg["vars"], "OURS_BILLING_REVIEW_EMAIL": "billing@kanosena.com"})
                self.locks(both, env, autumn_stored(side), need)
        # First-five beside Autumn live checks the lock in the full check too.
        for name, cfg, env, side in AUTUMN_FIRST_FIVE:
            self.check(cfg, env, autumn_stored(side) + [{"name": AUTUMN_LOCKS["test"]}])
            self.locks(cfg, env, autumn_stored(None), autumn_lock)

    def test_build_command_needs_the_gate(self):
        gate = "The release gate did not run"
        build = {**CLOSED, "WRANGLER_COMMAND": "deploy"}
        # `wrangler types` (pnpm run check) runs the build command too.
        for cfg in [CONFIG, TEST_SALES, config()]:
            result = self.run_check(cfg, {"WRANGLER_COMMAND": "types"}, "", "--build")
            self.assertEqual((result.returncode, result.stdout, result.stderr), (0, "", ""))
        for command in ["deploy", "versions upload", "dev", None]:
            env = {k: v for k, v in {**CLOSED, "WRANGLER_COMMAND": command}.items() if v is not None}
            result = self.run_check(SOURCE, env, "", "--build")
            self.assertEqual(result.returncode, 1)
            self.assertIn(gate, result.stderr)
            self.check(SOURCE, {**env, "OURS_DEPLOY_STAGE": "closed"}, "", "closed", "--build")
        for name, cfg, env, mode in STAGES:
            with self.subTest(stage=name, mode=mode):
                self.check(cfg, {**env, "WRANGLER_COMMAND": "deploy", "OURS_DEPLOY_STAGE": name}, "", name, "--build")
                for stale in ["closed", "standard-recognise", "standard-live-sales", "first-five"]:
                    if stale != name:
                        result = self.run_check(cfg, {**env, "OURS_DEPLOY_STAGE": stale}, "", "--build")
                        self.assertEqual(result.returncode, 1)
                        self.assertIn(gate, result.stderr)
                if name.endswith("sales"):
                    self.check(cfg, {**build, "OURS_DEPLOY_STAGE": name}, "", None, "--build", refused=UNCONFIRMED)
        # First-five is built inside the workflow after its full check, or after
        # pnpm run deploy's (OURS 2026-12-19), with its confirmation.
        for label, cfg, env in [("first-five", config(), PUBLIC), *[(n, c, e) for n, c, e, _ in FIRST_FIVE_STAGES]]:
            env = {k: v for k, v in env.items() if not k.startswith("WORKER_")}
            self.check(cfg, {**env, "GITHUB_ACTIONS": "true", "OURS_DEPLOY_STAGE": label}, "", label, "--build")
            self.check(cfg, {**env, "OURS_DEPLOY_STAGE": label}, "", label, "--build")
            for changed in [{"GITHUB_ACTIONS": "false", "FIRST_FIVE_CONFIRMED": "false"},
                            {"OURS_DEPLOY_STAGE": "closed"}, {"OURS_DEPLOY_STAGE": "first-five"}]:
                if changed.get("OURS_DEPLOY_STAGE") == label:
                    continue
                result = self.run_check(cfg, {**env, "GITHUB_ACTIONS": "true", "OURS_DEPLOY_STAGE": label, **changed},
                                        "", "--build")
                self.assertEqual(result.returncode, 1)
                self.assertIn(gate, result.stderr)
        # A first-five stage beside Standard is built only under its own name.
        result = self.run_check(first_five(RECOGNISE_TEST), {**PUBLIC, "OURS_DEPLOY_STAGE": "first-five"}, "", "--build")
        self.assertEqual(result.returncode, 1)
        self.assertIn(gate, result.stderr)

    def test_local_deploy_path(self):
        # OURS (2026-12-19): run deploy.sh with Wrangler faked and the real build command.
        for name in ["python3", "node", "dirname"]:
            (self.root / name).symlink_to(shutil.which(name))
        shutil.copy(HERE / "deploy.sh", self.root / "deploy.sh")
        fake = self.root / "pnpm"
        fake.write_text("""#!/bin/bash
set -eu
case "$*" in
  'exec wrangler secret list --format json')
    echo list >> actions
    printf '%s' "$INVENTORY"
    exit "${LIST_STATUS:-0}" ;;
  'exec wrangler deploy')
    WRANGLER_COMMAND=deploy /bin/bash -c "$BUILD" > built
    echo deploy >> actions ;;
  *) exit 99 ;;
esac
""")
        fake.chmod(0o700)
        actions = self.root / "actions"

        def deploy(cfg, env, inventory=INVENTORY, **extra):
            if actions.exists():
                actions.unlink()
            self.source.write_text(cfg if isinstance(cfg, str) else json.dumps(cfg, indent=2))
            env = {k: v for k, v in env.items() if not k.startswith("WORKER_")}
            return subprocess.run(
                ["/bin/bash", "deploy.sh"], cwd=self.root, capture_output=True, text=True,
                env={**env, "PATH": str(self.root), "INVENTORY": json.dumps(inventory),
                     "BUILD": CONFIG["build"]["command"], **extra},
            )

        def done():
            return actions.read_text().splitlines() if actions.exists() else []

        for name, cfg, env, inventory in [("closed", SOURCE, {}, INVENTORY), ("closed", SOURCE, CLOSED, INVENTORY),
                                          *[(n, c, e, stored(m)) for n, c, e, m in STAGES + FIRST_FIVE_STAGES],
                                          *[(n, c, e, autumn_stored(m)) for n, c, e, m in AUTUMN_STAGES + AUTUMN_FIRST_FIVE],
                                          # OURS (2026-12-19): only the confirmation is needed on the command line.
                                          ("first-five", config(), {"FIRST_FIVE_CONFIRMED": "true"}, INVENTORY),
                                          ("first-five+standard-live-sales", first_five(LIVE_SALES),
                                           {"FIRST_FIVE_CONFIRMED": "true", "STANDARD_LIVE_SALES_CONFIRMED": "true"},
                                           stored("live")),
                                          # OURS (2026-12-21): more places, named on the command line
                                          ("first-five+autumn-live-sales", first_five(AUTUMN_LIVE_SALES, OURS_PUBLIC_TRIAL_CAP="50"),
                                           {"FIRST_FIVE_CONFIRMED": "true", "AUTUMN_LIVE_SALES_CONFIRMED": "true",
                                            "TRIAL_PLACES_CONFIRMED": "50"}, autumn_stored("live")),
                                          # OURS (2026-12-27): with photo posts
                                          ("first-five+autumn-live-sales", photo_posts(first_five(AUTUMN_LIVE_SALES)),
                                           {"FIRST_FIVE_CONFIRMED": "true", "AUTUMN_LIVE_SALES_CONFIRMED": "true", **PHOTO_POSTS_OK},
                                           autumn_stored("live") + PHOTO_POSTS_KEY),
                                          # OURS (2026-12-24): with the month of posts
                                          ("first-five+autumn-live-sales", month(first_five(AUTUMN_LIVE_SALES)),
                                           {"FIRST_FIVE_CONFIRMED": "true", "AUTUMN_LIVE_SALES_CONFIRMED": "true", **MONTH_OK},
                                           autumn_stored("live") + MONTH_KEY),
                                          # OURS (2026-12-27): with both, which share the one key
                                          ("first-five+autumn-live-sales", month(photo_posts(first_five(AUTUMN_LIVE_SALES))),
                                           {"FIRST_FIVE_CONFIRMED": "true", "AUTUMN_LIVE_SALES_CONFIRMED": "true",
                                            **PHOTO_POSTS_OK, **MONTH_OK}, autumn_stored("live") + MONTH_KEY)]:
            with self.subTest(stage=name):
                result = deploy(cfg, env, inventory)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("Release gate passed: " + name, result.stdout)
                self.assertEqual(done(), ["list", "deploy"])
                self.assertEqual((self.root / "built").read_text(), name + "\n")
                # OURS (2026-12-19): no git here, so no commit is recorded for the Source code link.
                self.assertEqual((self.root / "source-commit.txt").read_text(), "\n")
                self.assertIn("Not a clean git tree at a pushed commit", result.stderr)
        # Refused before Cloudflare is called.
        for index, (cfg, env, extra) in enumerate([
            (TEST_SALES, CLOSED, {}), (LIVE_SALES, TEST_OK, {}), (LIVE_SALES, {**LIVE_OK, **TEST_OK}, {}),
            (SOURCE, TEST_OK, {}), (SOURCE, CLOSED, {"WORKER_OURS_STRIPE_SECRET_KEY": "sk_test_fixture"}),
            (SOURCE, CLOSED, {"OURS_DEPLOY_STAGE": "closed"}), (SOURCE, CLOSED, {STANDARD: "test"}),
            (pilot(), RETIRED_ENV, {}), (config(), CLOSED, {}), (config(OURS_TRIAL_PILOT_APPROVED="true"), PUBLIC, {}),
            (first_five(TEST_SALES), PUBLIC, {}), (first_five(TEST_SALES), TEST_OK, {}),
            (first_five(LIVE_SALES), {**PUBLIC, **TEST_OK}, {}), (first_five(RECOGNISE_TEST, OURS_TRIAL_CODE_CAP="0"), PUBLIC, {}),
            (controlled(), RETIRED_ENV, {}),
            (AUTUMN_TEST_SALES, CLOSED, {}), (AUTUMN_LIVE_SALES, AUTUMN_TEST_OK, {}), (first_five(AUTUMN_TEST), PUBLIC, {}),
            (AUTUMN_TEST, CLOSED, {"WORKER_AUTUMN_SECRET_KEY": "am_sk_test_fixture"}),
            (config("50", OURS_TRIAL_CODE_CAP="100"), PUBLIC, {}),
            (config("50", OURS_TRIAL_CODE_CAP="100"), PUBLIC, {"TRIAL_PLACES_CONFIRMED": "51"}),
            (SOURCE, CLOSED, {"TRIAL_PLACES_CONFIRMED": "50"}),
            (photo_posts(CONFIG), CLOSED, {}), (SOURCE, CLOSED, PHOTO_POSTS_OK),
            (month(CONFIG), CLOSED, {}), (SOURCE, CLOSED, MONTH_OK),
        ]):
            with self.subTest(refused=index):
                result = deploy(cfg, env, stored("test"), **extra)
                self.assertEqual(result.returncode, 1)
                self.assertEqual(done(), [])
        # Refused after reading the stored names, before building.
        lock = "Standard recognition does not match the lock on the Worker"
        for cfg, env, inventory in [(SOURCE, CLOSED, stored("test")), (TEST_SALES, TEST_OK, stored(None)),
                                    (LIVE_SALES, LIVE_OK, stored("test")), (RECOGNISE_LIVE, CLOSED, stored("test")),
                                    (config(), PUBLIC, stored("test")),
                                    *[(c, e, stored(None)) for _, c, e, _ in FIRST_FIVE_STAGES],
                                    # OURS (2026-12-21): Standard's test lock held into Autumn
                                    (AUTUMN_TEST, CLOSED, autumn_stored("test") + stored("test")[-1:])]:
            result = deploy(cfg, env, inventory)
            self.assertEqual(result.returncode, 1)
            self.assertIn(lock, result.stderr)
            self.assertEqual(done(), ["list"])
        # OURS (2026-12-19): no project-funded provider key stored for first-five beside Standard.
        for name, cfg, env, mode in FIRST_FIVE_STAGES:
            result = deploy(cfg, env, stored(mode) + [{"name": "ANTHROPIC_API_KEY"}])
            self.assertEqual(result.returncode, 1)
            self.assertEqual(done(), ["list"])
        result = deploy(SOURCE, CLOSED, INVENTORY, LIST_STATUS="7")
        self.assertEqual((result.returncode, done()), (7, ["list"]))


if __name__ == "__main__":
    unittest.main()
