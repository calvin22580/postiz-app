import json, os, pathlib, re, sys

# OURS (2026-12-15): first-five attempts must be an explicit reviewed var.
CODE_CAP = "OURS_TRIAL_CODE_CAP"
HOSTED_GUARD = "OURS_HOSTED_TRIAL_GUARD"
# OURS (2026-12-19): the retired private trial stages' settings. Refused in
# vars and deploy inputs on every stage; a stored Worker secret of these names
# is refused on first-five stages only. The app no longer reads them.
RETIRED = {"OURS_TRIAL_PILOT_APPROVED", "OURS_TRIAL_TEST_UNTIL"}
PRIVATE_PREFIXES = ("OURS_TRIAL_TEST_", "NEXT_PUBLIC_OURS_TRIAL")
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
    "autumn-test-sales": "AUTUMN_TEST_SALES_CONFIRMED",
    "autumn-live-sales": "AUTUMN_LIVE_SALES_CONFIRMED",
}
# OURS (2026-12-21): Autumn stages (ours/docs/autumn-billing.md, "Switching
# on"), with OURS_BILLING_MODE=autumn. The side is test unless both
# OURS_AUTUMN_ALLOW_LIVE and OURS_STRIPE_ALLOW_LIVE are true; sales are open
# when OURS_TRIAL_ONLY is false. None of the Standard settings may be set.
AUTUMN_ALLOW_LIVE = "OURS_AUTUMN_ALLOW_LIVE"
AUTUMN_SETTINGS = {AUTUMN_ALLOW_LIVE}
AUTUMN_STAGES = [
    ("autumn-test", {}, "true"),
    ("autumn-test-sales", {}, "false"),
    ("autumn-live", {AUTUMN_ALLOW_LIVE: "true", ALLOW_LIVE: "true"}, "true"),
    ("autumn-live-sales", {AUTUMN_ALLOW_LIVE: "true", ALLOW_LIVE: "true"}, "false"),
]
AUTUMN_KEY_PREFIXES = {"test": "am_sk_test_", "live": "am_sk_live_"}
# Like the Standard locks: put before the first deploy on that side. The test
# lock is swapped for the live one when going live (autumn-billing.md, step 5).
AUTUMN_LOCKS = {"test": "OURS_AUTUMN_LOCK_TEST", "live": "OURS_AUTUMN_LOCK_LIVE"}
AUTUMN_SECRETS = {"AUTUMN_SECRET_KEY", "OURS_AUTUMN_WEBHOOK_SECRET"}
KEY_PREFIXES = {"test": ("sk_test_", "rk_test_"), "live": ("sk_live_", "rk_live_")}
# Worker secrets, checked by name only. One is put before the first deploy that
# recognises Standard in that mode, and deleted only after Stripe shows no
# Standard subscription left in that mode. While one is held, every deploy
# must recognise exactly that mode, so recognition is never dropped silently.
LOCKS = {"test": "OURS_STANDARD_LOCK_TEST", "live": "OURS_STANDARD_LOCK_LIVE"}
STRIPE_SECRETS = {"OURS_STRIPE_SECRET_KEY", "OURS_STRIPE_WEBHOOK_SECRET"}
# Never on hosted, from any source.
# OURS (2026-12-21): and the Autumn sandbox mirror and scheduler tests.
NEVER = {"OURS_STRIPE_STANDARD_PRICE_ID", "OURS_SCHEDULER_TEST_ONLY", "OURS_AUTUMN_ORG_ID",
         "OURS_SCHEDULER_AUTUMN", "OURS_SCHEDULER_AUTUMN_ORG_ID", "OURS_SCHEDULER_AUTUMN_SECRET_KEY"}
# OURS (2026-12-27): photos into posts (ours/docs/photo-posts.md, "Switching
# on"). It needs our own Anthropic key stored, or customers are told it can't
# run, and the deploy confirms it, because every batch written costs us money.
PHOTO_POSTS = "OURS_PHOTO_POSTS"
# What it costs us: free to set as vars, so a review sees them.
PHOTO_POSTS_LIMITS = {"OURS_PHOTO_POSTS_CUSTOMER_MAX_USD", "OURS_PHOTO_POSTS_MODEL", "OURS_PHOTO_POSTS_CHECK_MODEL"}
PHOTO_POSTS_CONFIRMED = "PHOTO_POSTS_CONFIRMED"
PHOTO_POSTS_KEY = "ANTHROPIC_API_KEY"
# OURS (2026-12-27): the free posts page (ours/docs/three-posts.md, "Switching
# it on"). Anybody can use it and we pay, so it needs a key of its own, the
# robot check, and the deploy's word. "demo" is for tests and never goes live.
THREE_POSTS = "OURS_THREE_POSTS"
THREE_POSTS_LIMITS = {"OURS_THREE_POSTS_DAILY", "OURS_THREE_POSTS_MONTHLY"}
THREE_POSTS_CONFIRMED = "THREE_POSTS_CONFIRMED"
THREE_POSTS_KEY = "OURS_THREE_POSTS_ANTHROPIC_KEY"
TURNSTILE_SITE = "OURS_TURNSTILE_SITE_KEY"
TURNSTILE_SECRET = "OURS_TURNSTILE_SECRET_KEY"
LEGAL = "../../../apps/frontend/src/ours/legal/legal.defaults.json"
# A stored Worker secret must never stand in for one of these vars.
# OURS (2026-12-22): and OURS_PHOTO_EDITS, which a stored secret would switch on at any stage.
SHADOWED = STANDARD_SETTINGS | AUTUMN_SETTINGS | NEVER | {"OURS_TRIAL_ONLY", "OURS_BILLING_MODE", "FRONTEND_URL",
                                                         "OURS_PHOTO_EDITS", PHOTO_POSTS, *PHOTO_POSTS_LIMITS,
                                                         THREE_POSTS, *THREE_POSTS_LIMITS, TURNSTILE_SITE}
# OURS (2026-12-19): sign-up is closed ("false", "0") or open ("true", and a
# lifetime number of places). The private stages (caps 1 and 2) are retired.
# OURS (2026-12-21): six places, or more when the deploy names the same number
# (TRIAL_PLACES_CONFIRMED). The app has the same minimum (trial.signup.service.ts).
PLACES = 6
PLACES_CONFIRMED = "TRIAL_PLACES_CONFIRMED"
# OURS (2026-12-19): first-five admission can run beside one Standard stage
# ("first-five+standard-test-sales"). It keeps every first-five rule and adds
# that Standard stage's rules, lock and sales confirmation. Both deploy paths.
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
    # OURS (2026-12-22): photo touch-ups (Google Gemini) are not approved for this wave either.
    "OURS_GEMINI_API_KEY",
    # OURS (2026-12-27): nor the free posts page's, unless it is switched on.
    THREE_POSTS_KEY,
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

# OURS (2026-12-21): which side Autumn bills on, or None outside autumn mode.
def autumn_side(settings):
    if settings.get("OURS_BILLING_MODE") != "autumn":
        return None
    return "live" if settings.get(AUTUMN_ALLOW_LIVE) == "true" else "test"

# OURS (2026-12-21): the billing stage: Stripe's (closed or Standard) or Autumn's.
def billing_stage(settings):
    mode = settings.get("OURS_BILLING_MODE")
    if mode == "stripe":
        if AUTUMN_SETTINGS.intersection(settings):
            refuse()
        return standard_stage(settings)
    if mode != "autumn" or (STANDARD_SETTINGS - {ALLOW_LIVE}).intersection(settings):
        refuse()
    present = {k: settings[k] for k in AUTUMN_SETTINGS | {ALLOW_LIVE} if k in settings}
    stages = [stage for stage, want, trial_only in AUTUMN_STAGES
              if present == want and settings.get("OURS_TRIAL_ONLY") == trial_only]
    if len(stages) != 1:
        refuse()
    review_email(settings)
    side = autumn_side(settings)
    for name, prefixes in [("WORKER_OURS_STRIPE_SECRET_KEY", KEY_PREFIXES[side]),
                           ("WORKER_AUTUMN_SECRET_KEY", AUTUMN_KEY_PREFIXES[side])]:
        raw = os.environ.get(name, "")
        # an empty slot sends nothing; a blank one would be sent as it is
        if raw and not raw.strip().startswith(prefixes):
            refuse()
    return stages[0]

def review_email(settings):
    email = settings.get(REVIEW_EMAIL)
    if email is not None and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}", email):
        refuse()

# OURS (2026-12-19): one exact combination of vars per stage, or refuse.
def standard_stage(settings):
    present = {k: settings[k] for k in STANDARD_SETTINGS if k in settings}
    stages = [stage for stage, want, trial_only in STANDARD_STAGES
              if present == want and settings.get("OURS_TRIAL_ONLY") == trial_only]
    if len(stages) != 1:
        refuse()
    review_email(settings)
    mode = settings.get(STANDARD)
    key = os.environ.get("WORKER_OURS_STRIPE_SECRET_KEY", "").strip()
    if mode and key and not key.startswith(KEY_PREFIXES[mode]):
        refuse()
    return stages[0]

# OURS (2026-12-27): exactly "true" and confirmed, or absent and not confirmed.
def photo_posts_settings(settings):
    on = PHOTO_POSTS in settings
    if on and settings[PHOTO_POSTS] != "true":
        refuse()
    confirmed = os.environ.get(PHOTO_POSTS_CONFIRMED, "false")
    if confirmed not in {"true", "false"} or (confirmed == "true") != on:
        sys.exit(f"Deployment blocked. {PHOTO_POSTS_CONFIRMED}=true is needed exactly when the settings switch "
                 "photo posts on, and refused otherwise. See ours/docs/photo-posts.md.")
    return {PHOTO_POSTS} if on else set()

# OURS (2026-12-27): exactly "ai", with the robot check, its privacy words on,
# and confirmed. The robot check's secret is never a var.
def three_posts_settings(settings):
    on = THREE_POSTS in settings
    if TURNSTILE_SECRET in settings or (on and (settings[THREE_POSTS] != "ai" or not settings.get(TURNSTILE_SITE))):
        refuse()
    confirmed = os.environ.get(THREE_POSTS_CONFIRMED, "false")
    if confirmed not in {"true", "false"} or (confirmed == "true") != on:
        sys.exit(f"Deployment blocked. {THREE_POSTS_CONFIRMED}=true is needed exactly when the settings switch "
                 "the free posts page on, and refused otherwise. See ours/docs/three-posts.md.")
    if on and json.loads(pathlib.Path(LEGAL).read_text(encoding="utf-8")).get("threePosts") is not True:
        sys.exit("Deployment blocked. The free posts page needs its privacy words: set threePosts in "
                 "legal.defaults.json. See ours/docs/three-posts.md.")
    return {THREE_POSTS} if on else set()

# The paid keys a setting that is on may have stored.
def paid_keys(settings):
    return {key for setting, key in [(PHOTO_POSTS, PHOTO_POSTS_KEY), (THREE_POSTS, THREE_POSTS_KEY)] if setting in settings}

# OURS (2026-12-19): the stored secret names, on every stage and both paths.
def check_locks(settings):
    stored = set(read_inventory())
    stored |= {k[len("WORKER_"):] for k, v in os.environ.items() if k.startswith("WORKER_") and v.strip()}
    if stored & SHADOWED:
        refuse()
    # An empty or partial list must not read as "no lock held".
    if not set(cfg["secrets"]["required"]) <= stored:
        sys.exit("Deployment blocked. The Worker's secret list is missing required names, "
                 "so the Standard lock can't be checked. Rerun once wrangler secret list works.")
    if PHOTO_POSTS in settings and PHOTO_POSTS_KEY not in stored:
        sys.exit(f"Deployment blocked. Photo posts need {PHOTO_POSTS_KEY} stored on the Worker: without it, "
                 "customers can't use them. See ours/docs/photo-posts.md.")
    if THREE_POSTS in settings and not {THREE_POSTS_KEY, TURNSTILE_SECRET} <= stored:
        sys.exit(f"Deployment blocked. The free posts page needs {THREE_POSTS_KEY} and {TURNSTILE_SECRET} stored on "
                 "the Worker: without them it isn't found. See ours/docs/three-posts.md.")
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
    # OURS (2026-12-21): the same for Autumn, which also needs its own secrets.
    side = autumn_side(settings)
    held = {s for s, lock in AUTUMN_LOCKS.items() if lock in stored}
    if held != ({side} if side else set()):
        sys.exit(
            "Deployment blocked. Autumn billing does not match the lock on the Worker.\n"
            f"Worker holds: {', '.join(sorted(AUTUMN_LOCKS[s] for s in held)) or 'no lock'}. "
            f"This configuration bills through Autumn on: {side or 'nothing'}.\n"
            "Dropping or switching Autumn while anyone has a plan there stops their renewals, "
            "refunds and disputes being applied. Follow ours/docs/autumn-billing.md (Switching on).")
    if side and (not (STRIPE_SECRETS | AUTUMN_SECRETS) <= stored
                 or (REVIEW_EMAIL in settings) == (REVIEW_EMAIL in stored)):
        sys.exit("Deployment blocked. Autumn needs AUTUMN_SECRET_KEY, OURS_AUTUMN_WEBHOOK_SECRET, "
                 "OURS_STRIPE_SECRET_KEY and OURS_STRIPE_WEBHOOK_SECRET stored on the Worker, and "
                 "OURS_BILLING_REVIEW_EMAIL set once (a var or a secret).")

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
def check_budgeted_bindings(cfg, forbidden, standard=frozenset()):
    settings = cfg["vars"]
    private = PRIVATE_PREFIXES
    # OURS (2026-12-19): the Standard vars standard_stage() has already checked.
    if any(k.startswith(private) or k in forbidden for k in settings.keys() - set(standard)):
        refuse()
    # A tester digest, even an empty one, is refused like any private setting.
    incoming = {k[len("WORKER_"):] for k in os.environ if k.startswith("WORKER_")}
    if any(k.startswith(private) or k in forbidden for k in incoming):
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
    # OURS (2026-12-27): photo posts' own key may be stored or sent, never a var,
    # and the same for the free posts page's.
    refused = PAID_PROVIDER_BINDINGS - paid_keys(settings)
    if (PAID_PROVIDER_BINDINGS.intersection(settings)
            or PAID_PROVIDER_BINDINGS.intersection(required)
            or any(os.environ.get("WORKER_" + k) for k in refused)):
        refuse()
    if MODE in (["--before-inventory"], ["--locks"]):
        # Deliberately not a stage the deploy step can accept.
        finish("inventory-required")
    names = set(read_inventory())
    # OURS (2026-12-19): the lock of the recognised mode; --locks checks it is there.
    # OURS (2026-12-21): or of the side Autumn bills on.
    locks = {LOCKS.get(settings.get(STANDARD)), AUTUMN_LOCKS.get(autumn_side(settings))}
    for name in names:
        if name not in locks and (name in settings or name in forbidden or name.startswith(private)):
            refuse()
    if not names.issuperset(required) or refused.intersection(names):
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
        "SANDBOX_CHANNEL_ENABLED": "true",
        "DISABLE_X_ANALYTICS": "true",
        # OURS (2026-12-19): upstream's AI helper never reports usage to its makers.
        "COPILOTKIT_TELEMETRY_DISABLED": "true",
        "MASTRA_TELEMETRY_DISABLED": "true",
        "FRONTEND_URL": "https://app.kanosena.com",
        "NEXT_PUBLIC_BACKEND_URL": "https://app.kanosena.com/api",
    }
    if any(settings.get(k) != v for k, v in required.items()):
        refuse()
    # OURS (2026-12-19): OURS_TRIAL_ONLY is checked per stage below.
    # OURS (2026-12-21): OURS_BILLING_MODE (stripe or autumn) too, in billing_stage().
    if (settings.get("OURS_TRIAL_ONLY") not in {"true", "false"}
            or (STRIPE_SECRETS | AUTUMN_SECRETS).intersection(settings)):
        refuse()
    forbidden = {
        HOSTED_GUARD, STANDARD, "OURS_OWNER_INVITE", "OURS_STRIPE_ALLOW_LIVE", "OURS_REAL_CHANNEL_POSTS",
        "OURS_ALLOW_DIRECT_POSTING", "OURS_SEARCH_REPORT", "OURS_BLOG_POSTS",
        # OURS (2026-12-22): photo touch-ups stay off for this wave.
        "OURS_PHOTO_EDITS",
        "OURS_TRIAL_DAYS", "NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS",
        "OURS_TRIAL_TEST_EMAIL_SHA256", "OURS_TRIAL_TEST_EMAIL",
        "OURS_TRIAL_SOURCE_LIMIT", "OURS_TRIAL_EMAIL_LIMIT", "OURS_TRIAL_HOURLY_LIMIT",
        TEST_SALES, LIVE_SALES, *NEVER, *LOCKS.values(), *RETIRED,
        *AUTUMN_SETTINGS, *AUTUMN_LOCKS.values(), PHOTO_POSTS, THREE_POSTS,
    }
    forbidden -= photo_posts_settings(settings) | three_posts_settings(settings)
    # Standard and Autumn settings are allowed only in the exact stages below.
    if ((forbidden - STANDARD_SETTINGS - AUTUMN_SETTINGS).intersection(settings)
            or any(k.startswith(PRIVATE_PREFIXES) for k in settings)):
        refuse()
    if any("WORKER_" + k in os.environ for k in set(settings) | forbidden):
        refuse()
    mode = (settings.get("OURS_PUBLIC_TRIALS"), settings.get("OURS_PUBLIC_TRIAL_CAP"))
    first_five = os.environ.get("FIRST_FIVE_CONFIRMED", "false")
    if first_five not in {"true", "false"}:
        refuse()
    # OURS (2026-12-19): sign-up closed or first-five, each beside one Standard stage.
    places = mode[1] if mode[0] == "true" else None
    if places is None:
        if mode != ("false", "0"):
            refuse()
    elif (not isinstance(places, str) or not re.fullmatch(r"[1-9][0-9]{0,9}", places)
            or not PLACES <= int(places) <= 2147483647):
        refuse()
    if os.environ.get(PLACES_CONFIRMED) != (places if places != str(PLACES) else None):
        sys.exit(f"Deployment blocked. Opening more than {PLACES} trial places needs {PLACES_CONFIRMED} set to "
                 "the same number as OURS_PUBLIC_TRIAL_CAP, and it is refused otherwise. See ours/docs/trial-signup.md.")
    stage = billing_stage(settings)
    trial = "first-five" if places else None
    # OURS (2026-12-19): sign-up is never open while test payments are, or a
    # stranger could take Standard with a test card.
    # OURS (2026-12-21): nor while Autumn bills on its test side: those
    # customers are cleared before Autumn goes live.
    # OURS (2026-12-22): nor on "autumn-live", where payments are closed: the
    # free trial starts with a card, so nobody who signed up could use it.
    if trial == "first-five" and stage in {"standard-test-sales", "autumn-test", "autumn-test-sales", "autumn-live"}:
        refuse()
    if trial == "first-five" and stage != "closed":
        trial += "+" + stage
    for name, variable in SALES_CONFIRMED.items():
        confirmed = os.environ.get(variable, "false")
        if confirmed not in {"true", "false"} or (confirmed == "true") != (stage == name):
            doc = "autumn-billing.md" if name.startswith("autumn") else "stripe-rollout.md"
            sys.exit(f"Deployment blocked. {variable}=true is needed exactly when the settings open "
                     f"{name}, and refused otherwise. See ours/docs/{doc}.")
    # The workflow ran the full check, with the secret inventory, just before.
    # OURS (2026-12-19): pnpm run deploy runs the same full check for first-five.
    if MODE == ["--build"] and trial:
        local = os.environ.get("FIRST_FIVE_CONFIRMED") == "true"
        if (os.environ.get("GITHUB_ACTIONS") != "true" and not local) or os.environ.get("OURS_DEPLOY_STAGE") != trial:
            sys.exit(GATE_SKIPPED)
        print(trial)
        sys.exit(0)
    # Reject alternate sources even when an input is empty or the var absent.
    if any(k in os.environ for k in (CODE_CAP, HOSTED_GUARD, STANDARD, "WORKER_" + CODE_CAP,
                                      *RETIRED, *STANDARD_SETTINGS, *NEVER, *LOCKS.values(),
                                      *AUTUMN_SETTINGS, *AUTUMN_LOCKS.values(), "OURS_BILLING_MODE")):
        refuse()
    if MODE != ["--build"] and "OURS_DEPLOY_STAGE" in os.environ:
        refuse()
    if any(k in cfg["secrets"]["required"] for k in (CODE_CAP, HOSTED_GUARD, *RETIRED, *STANDARD_SETTINGS, *NEVER,
                                                     *AUTUMN_SETTINGS, *AUTUMN_LOCKS.values(), "OURS_BILLING_MODE")):
        refuse()
    if first_five != "true" and CODE_CAP in settings:
        refuse()
    if first_five == "true":
        limit = settings.get(CODE_CAP)
        if (not isinstance(limit, str) or not re.fullmatch(r"[1-9][0-9]{0,9}", limit)
                or int(limit) > 2147483647):
            refuse()
        if places is None or "env" in cfg:
            refuse()
        if settings.get("MAIN_URL") != required["FRONTEND_URL"] or cfg["routes"] != [
            {"pattern": "app.kanosena.com", "custom_domain": True},
            {"pattern": "app.steadylamp.com", "custom_domain": True},
        ]:
            refuse()
        check_budgeted_bindings(cfg, forbidden | {
            "POSTIZ_GENERIC_OAUTH", "POSTIZ_OAUTH_CLIENT_ID", "NOT_SECURED",
            "OURS_PUBLIC_TRIAL_X", "OURS_CAPTION_WEEK_BUDGET",
        }, (STANDARD_SETTINGS | AUTUMN_SETTINGS).intersection(settings))
        finish(trial)
    elif mode == ("false", "0"):
        finish(stage)
    else:
        refuse()
except (KeyError, ValueError, TypeError, AttributeError, OSError, IndexError):
    refuse()
