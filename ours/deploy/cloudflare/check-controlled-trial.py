import datetime, json, os, pathlib, re, sys

# OURS (2026-12-15): first-five attempts must be an explicit reviewed var.
CODE_CAP = "OURS_TRIAL_CODE_CAP"
HOSTED_GUARD = "OURS_HOSTED_TRIAL_GUARD"
# OURS (2026-12-17): separate reviewed runtime opt-in and fresh dispatch confirmation.
PILOT = "OURS_TRIAL_PILOT_APPROVED"
STANDARD = "OURS_SCHEDULER_STANDARD_MODE"
# OURS (2026-12-19): hosted Standard stages (ours/docs/stripe-rollout.md). Each
# stage is one exact combination of these vars. Opening sales also needs the
# matching confirmation variable, set at deploy time on both deploy paths.
TEST_SALES = "OURS_STANDARD_TEST_SALES"
LIVE_SALES = "OURS_STANDARD_LIVE_SALES"
ALLOW_LIVE = "OURS_STRIPE_ALLOW_LIVE"
REVIEW_EMAIL = "OURS_BILLING_REVIEW_EMAIL"
STANDARD_SETTINGS = {STANDARD, TEST_SALES, LIVE_SALES, ALLOW_LIVE}
STANDARD_STAGES = [
    ("closed", {}, "true"),
    ("standard-recognise", {STANDARD: "test"}, "true"),
    ("standard-recognise", {STANDARD: "live", ALLOW_LIVE: "true"}, "true"),
    ("standard-test-sales", {STANDARD: "test", TEST_SALES: "true"}, "false"),
    ("standard-live-sales", {STANDARD: "live", ALLOW_LIVE: "true", LIVE_SALES: "true"}, "false"),
]
SALES_CONFIRMED = {
    "standard-test-sales": "STANDARD_TEST_SALES_CONFIRMED",
    "standard-live-sales": "STANDARD_LIVE_SALES_CONFIRMED",
}
KEY_PREFIXES = {"test": ("sk_test_", "rk_test_"), "live": ("sk_live_", "rk_live_")}
# Worker secrets, checked by name only. One is put before the first deploy that
# recognises Standard in that mode, and deleted only after Stripe shows no
# Standard subscription left in that mode. While one is held, every deploy
# must recognise exactly that mode, so recognition is never dropped silently.
LOCKS = {"test": "OURS_STANDARD_LOCK_TEST", "live": "OURS_STANDARD_LOCK_LIVE"}
STRIPE_SECRETS = {"OURS_STRIPE_SECRET_KEY", "OURS_STRIPE_WEBHOOK_SECRET"}
# Never on hosted, from any source.
NEVER = {"OURS_STRIPE_STANDARD_PRICE_ID", "OURS_SCHEDULER_TEST_ONLY"}
# A stored Worker secret must never stand in for one of these vars.
SHADOWED = STANDARD_SETTINGS | NEVER | {"OURS_TRIAL_ONLY", "OURS_BILLING_MODE", "FRONTEND_URL"}
TRIAL_STAGES = {("true", "1"): "controlled", ("true", "2"): "pilot", ("true", "6"): "first-five"}
# OURS (2026-12-19): first-five admission can run beside one Standard stage
# ("first-five+standard-test-sales"). It keeps every first-five rule and adds
# that Standard stage's rules, lock and sales confirmation. Both deploy paths.
LOCAL_TRIAL_STAGES = {"first-five"}
MODES = ([], ["--before-inventory"], ["--locks"], ["--build"])
GATE_SKIPPED = ("Deployment blocked. The release gate did not run for this configuration. "
                "Deploy with pnpm run deploy or the GitHub workflow (README.md).")

# OURS (2026-12-15): no project-funded generation or research approved for this wave.
# Match the app's spelling of ELEVENSLABS. OAuth and owner-connected apps are separate.
PAID_PROVIDER_BINDINGS = {
    "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE", "ANTHROPIC_CUSTOM_HEADERS",
    "OPENAI_API_KEY", "TAVILY_API_KEY", "FAL_KEY", "EVOLINK_API_KEY",
    "ELEVENSLABS_API_KEY", "RUNPOD_API_KEY", "DEEPGRAM_API_KEY",
    "OURS_DATAFORSEO_LOGIN", "OURS_DATAFORSEO_PASSWORD",
}

def refuse():
    sys.exit("Controlled trial configuration refused. Check the reviewed release settings.")

def read_inventory():
    if sys.stdin.isatty():
        refuse()
    secrets = json.load(sys.stdin, object_pairs_hook=no_duplicates)
    if not isinstance(secrets, list):
        refuse()
    names = []
    for secret in secrets:
        name = secret["name"]
        if secret.get("type", "secret_text") != "secret_text":
            refuse()
        if not re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]*", name) or name in names:
            refuse()
        names.append(name)
    return names

# OURS (2026-12-19): one exact combination of vars per stage, or refuse.
def standard_stage(settings):
    present = {k: settings[k] for k in STANDARD_SETTINGS if k in settings}
    stages = [stage for stage, want, trial_only in STANDARD_STAGES
              if present == want and settings.get("OURS_TRIAL_ONLY") == trial_only]
    if len(stages) != 1:
        refuse()
    email = settings.get(REVIEW_EMAIL)
    if email is not None and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}", email):
        refuse()
    mode = settings.get(STANDARD)
    key = os.environ.get("WORKER_OURS_STRIPE_SECRET_KEY", "").strip()
    if mode and key and not key.startswith(KEY_PREFIXES[mode]):
        refuse()
    return stages[0]

# OURS (2026-12-19): the stored secret names, on every stage and both paths.
def check_locks(settings):
    stored = set(read_inventory())
    stored |= {k[len("WORKER_"):] for k, v in os.environ.items() if k.startswith("WORKER_") and v}
    if stored & SHADOWED:
        refuse()
    # An empty or partial list must not read as "no lock held".
    if not set(cfg["secrets"]["required"]) <= stored:
        sys.exit("Deployment blocked. The Worker's secret list is missing required names, "
                 "so the Standard lock can't be checked. Rerun once wrangler secret list works.")
    mode = settings.get(STANDARD)
    held = {m for m, lock in LOCKS.items() if lock in stored}
    if held != ({mode} if mode else set()):
        sys.exit(
            "Deployment blocked. Standard recognition does not match the lock on the Worker.\n"
            f"Worker holds: {', '.join(sorted(LOCKS[m] for m in held)) or 'no lock'}. "
            f"This configuration recognises: {mode or 'nothing'}.\n"
            "Dropping or switching recognition while anyone subscribes stops their renewals, "
            "refunds and disputes being applied. Follow ours/docs/stripe-rollout.md "
            "(Before the first real sale).")
    if mode and (not STRIPE_SECRETS <= stored or (REVIEW_EMAIL in settings) == (REVIEW_EMAIL in stored)):
        sys.exit("Deployment blocked. Standard needs OURS_STRIPE_SECRET_KEY and OURS_STRIPE_WEBHOOK_SECRET "
                 "stored on the Worker, and OURS_BILLING_REVIEW_EMAIL set once (a var or a secret).")

def finish(stage):
    if MODE == ["--locks"]:
        check_locks(settings)
    elif MODE == ["--build"]:
        if os.environ.get("OURS_DEPLOY_STAGE") != stage:
            sys.exit(GATE_SKIPPED)
        print(stage)
    else:
        print(stage)
    sys.exit(0)

def no_duplicates(entries):
    result = dict(entries)
    if len(result) != len(entries):
        refuse()
    return result

# OURS (2026-12-14): Wrangler preserves omitted secrets on the Worker.
def check_budgeted_bindings(cfg, forbidden, pilot, standard=frozenset()):
    settings = cfg["vars"]
    private = ("OURS_TRIAL_TEST_", "NEXT_PUBLIC_OURS_TRIAL")
    # OURS (2026-12-19): the Standard vars standard_stage() has already checked.
    allowed = ({"OURS_TRIAL_TEST_UNTIL"} if pilot else set()) | set(standard)
    if any(k.startswith(private) or k in forbidden for k in settings.keys() - allowed):
        refuse()
    incoming = {k[len("WORKER_"):] for k in os.environ if k.startswith("WORKER_")}
    incoming.discard("OURS_TRIAL_TEST_EMAIL_SHA256")
    if any(k.startswith(private) or k in forbidden for k in incoming):
        refuse()
    if not pilot and os.environ.get("WORKER_OURS_TRIAL_TEST_EMAIL_SHA256") != "":
        refuse()
    if os.environ.get("PRIVATE_SETTINGS_PRESENT") != "false":
        refuse()

    # Refuse a truncated inventory or a weakened required list. Never log it.
    required = cfg["secrets"]["required"]
    baseline = {
        "JWT_SECRET", "ENCRYPTION_KEY", "DATABASE_URL", "TEMPORAL_ADDRESS",
        "TEMPORAL_NAMESPACE", "TEMPORAL_API_KEY", "CLOUDFLARE_ACCOUNT_ID",
        "CLOUDFLARE_ACCESS_KEY", "CLOUDFLARE_SECRET_ACCESS_KEY",
    }
    if (not isinstance(required, list) or not baseline.issubset(required)
            or len(set(required)) != len(required)):
        refuse()
    # The workflow omits exactly empty inputs. They never clear retained bindings.
    if (PAID_PROVIDER_BINDINGS.intersection(settings)
            or PAID_PROVIDER_BINDINGS.intersection(required)
            or any(os.environ.get("WORKER_" + k) for k in PAID_PROVIDER_BINDINGS)):
        refuse()
    if MODE in (["--before-inventory"], ["--locks"]):
        # Deliberately not a stage the deploy step can accept.
        finish("inventory-required")
    names = set(read_inventory())
    # OURS (2026-12-19): the lock of the recognised mode; --locks checks it is there.
    lock = LOCKS.get(settings.get(STANDARD))
    for name in names:
        if name != lock and (name in settings or name in forbidden or name == PILOT or name.startswith(private)):
            refuse()
    if not names.issuperset(required) or PAID_PROVIDER_BINDINGS.intersection(names):
        refuse()

try:
    MODE = sys.argv[1:]
    if MODE not in MODES:
        refuse()
    # OURS (2026-12-19): Wrangler also runs the build command for `wrangler types`.
    if MODE == ["--build"] and os.environ.get("WRANGLER_COMMAND") == "types":
        sys.exit(0)
    source = pathlib.Path("wrangler.jsonc").read_text(encoding="utf-8")
    cfg = json.loads(re.sub(r"(?m)^[ \t]*//.*$", "", source), object_pairs_hook=no_duplicates)
    settings = cfg["vars"]
    if cfg["name"] != "tidepost-app" or cfg["workers_dev"] is not False:
        refuse()
    if cfg.get("keep_vars", False) is not False:
        refuse()
    if len(cfg["containers"]) != 1 or cfg["containers"][0]["class_name"] != "AppContainer":
        refuse()
    required = {
        "DISABLE_REGISTRATION": "true",
        "OURS_BILLING_MODE": "stripe",
        "SANDBOX_CHANNEL_ENABLED": "true",
        "DISABLE_X_ANALYTICS": "true",
        "FRONTEND_URL": "https://app.kanosena.com",
        "NEXT_PUBLIC_BACKEND_URL": "https://app.kanosena.com/api",
    }
    if any(settings.get(k) != v for k, v in required.items()):
        refuse()
    # OURS (2026-12-19): OURS_TRIAL_ONLY is checked per stage below.
    if settings.get("OURS_TRIAL_ONLY") not in {"true", "false"} or STRIPE_SECRETS.intersection(settings):
        refuse()
    forbidden = {
        HOSTED_GUARD, STANDARD, "OURS_OWNER_INVITE", "OURS_STRIPE_ALLOW_LIVE", "OURS_REAL_CHANNEL_POSTS",
        "OURS_ALLOW_DIRECT_POSTING", "OURS_SEARCH_REPORT", "OURS_BLOG_POSTS",
        "OURS_TRIAL_DAYS", "NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS",
        "OURS_TRIAL_TEST_EMAIL_SHA256", "OURS_TRIAL_TEST_EMAIL",
        "OURS_TRIAL_SOURCE_LIMIT", "OURS_TRIAL_EMAIL_LIMIT", "OURS_TRIAL_HOURLY_LIMIT",
        TEST_SALES, LIVE_SALES, *NEVER, *LOCKS.values(),
    }
    # Standard settings are allowed only in the exact stages below.
    if (forbidden - STANDARD_SETTINGS).intersection(settings) or any(k.startswith("NEXT_PUBLIC_OURS_TRIAL") for k in settings):
        refuse()
    if any("WORKER_" + k in os.environ for k in (set(settings) | forbidden | {"OURS_TRIAL_TEST_UNTIL"}) - {"OURS_TRIAL_TEST_EMAIL_SHA256"}):
        refuse()
    mode = (settings.get("OURS_PUBLIC_TRIALS"), settings.get("OURS_PUBLIC_TRIAL_CAP"))
    first_five = os.environ.get("FIRST_FIVE_CONFIRMED", "false")
    if first_five not in {"true", "false"}:
        refuse()
    pilot = mode == ("true", "2")
    private = pilot or mode == ("true", "1")
    # OURS (2026-12-19): the private trial stages keep Standard off and
    # trial-only on. First-five may run beside one Standard stage.
    if mode in (("false", "0"), ("true", "6")):
        stage = standard_stage(settings)
    elif STANDARD_SETTINGS.intersection(settings) or settings["OURS_TRIAL_ONLY"] != "true":
        refuse()
    else:
        stage = None
    trial = TRIAL_STAGES.get(mode)
    # OURS (2026-12-19): sign-up is never open while test payments are, or a
    # stranger could take Standard with a test card.
    if trial == "first-five" and stage == "standard-test-sales":
        refuse()
    if trial == "first-five" and stage != "closed":
        trial += "+" + stage
    for name, variable in SALES_CONFIRMED.items():
        confirmed = os.environ.get(variable, "false")
        if confirmed not in {"true", "false"} or (confirmed == "true") != (stage == name):
            sys.exit(f"Deployment blocked. {variable}=true is needed exactly when the settings open "
                     f"{name}, and refused otherwise. See ours/docs/stripe-rollout.md.")
    # The workflow ran the full check, with the secret inventory, just before.
    # OURS (2026-12-19): pnpm run deploy runs the same full check for first-five.
    if MODE == ["--build"] and trial:
        local = TRIAL_STAGES[mode] in LOCAL_TRIAL_STAGES and os.environ.get("FIRST_FIVE_CONFIRMED") == "true"
        if (os.environ.get("GITHUB_ACTIONS") != "true" and not local) or os.environ.get("OURS_DEPLOY_STAGE") != trial:
            sys.exit(GATE_SKIPPED)
        print(trial)
        sys.exit(0)
    if (pilot and settings.get(PILOT) != "true") or (not pilot and PILOT in settings):
        refuse()
    if private:
        if os.environ.get("FIRST_FIVE_CONFIRMED") != "false":
            refuse()
        end = settings.get("OURS_TRIAL_TEST_UNTIL", "")
        if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", end):
            refuse()
        end = datetime.datetime.strptime(end, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.timezone.utc)
        seconds = (end - datetime.datetime.now(datetime.timezone.utc)).total_seconds()
        # Reserve time for the image build, a cron tick, startup and the manual check.
        # Recheck at least 15 minutes remain after the app is healthy.
        if not 2700 <= seconds <= 3600:
            refuse()
        if os.environ.get("PRIVATE_TEST_CONFIRMED") != "true":
            refuse()
        if not re.fullmatch(r"[0-9a-f]{64}", os.environ.get("WORKER_OURS_TRIAL_TEST_EMAIL_SHA256", "")):
            refuse()
    # Reject alternate sources even when an input is empty or the var absent.
    if any(k in os.environ for k in (CODE_CAP, HOSTED_GUARD, STANDARD, "WORKER_" + CODE_CAP, PILOT, "WORKER_" + PILOT,
                                      *STANDARD_SETTINGS, *NEVER, *LOCKS.values())):
        refuse()
    if MODE != ["--build"] and "OURS_DEPLOY_STAGE" in os.environ:
        refuse()
    if any(k in cfg["secrets"]["required"] for k in (CODE_CAP, HOSTED_GUARD, PILOT, *STANDARD_SETTINGS, *NEVER)):
        refuse()
    if not pilot and first_five != "true" and CODE_CAP in settings:
        refuse()
    if pilot or first_five == "true":
        limit = settings.get(CODE_CAP)
        if (not isinstance(limit, str) or not re.fullmatch(r"[1-9][0-9]{0,9}", limit)
                or int(limit) > 2147483647):
            refuse()
        if (not pilot and mode != ("true", "6")) or "env" in cfg:
            refuse()
        if not pilot and os.environ.get("PRIVATE_TEST_CONFIRMED") != "false":
            refuse()
        if settings.get("MAIN_URL") != required["FRONTEND_URL"] or cfg["routes"] != [
            {"pattern": "app.kanosena.com", "custom_domain": True},
            {"pattern": "app.steadylamp.com", "custom_domain": True},
        ]:
            refuse()
        check_budgeted_bindings(cfg, forbidden | {
            "POSTIZ_GENERIC_OAUTH", "POSTIZ_OAUTH_CLIENT_ID", "NOT_SECURED",
            "OURS_PUBLIC_TRIAL_X", "OURS_CAPTION_WEEK_BUDGET",
        } | ({"OURS_SCHEDULER_TEST_ONLY"} if pilot else set()), pilot,
            STANDARD_SETTINGS.intersection(settings) if stage else frozenset())
        finish(trial)
    elif mode == ("false", "0") and "OURS_TRIAL_TEST_UNTIL" not in settings:
        if os.environ.get("PRIVATE_TEST_CONFIRMED", "false") != "false":
            refuse()
        finish(stage)
    elif private:
        finish("controlled")
    else:
        refuse()
except (KeyError, ValueError, TypeError, AttributeError, OSError, IndexError):
    refuse()
