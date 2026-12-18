import datetime, json, os, pathlib, re, sys

# OURS (2026-12-15): first-five attempts must be an explicit reviewed var.
CODE_CAP = "OURS_TRIAL_CODE_CAP"
HOSTED_GUARD = "OURS_HOSTED_TRIAL_GUARD"
# OURS (2026-12-17): separate reviewed runtime opt-in and fresh dispatch confirmation.
PILOT = "OURS_TRIAL_PILOT_APPROVED"
STANDARD = "OURS_SCHEDULER_STANDARD_MODE"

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

def no_duplicates(entries):
    result = dict(entries)
    if len(result) != len(entries):
        refuse()
    return result

# OURS (2026-12-14): Wrangler preserves omitted secrets on the Worker.
def check_budgeted_bindings(cfg, forbidden, pilot):
    settings = cfg["vars"]
    private = ("OURS_TRIAL_TEST_", "NEXT_PUBLIC_OURS_TRIAL")
    allowed = {"OURS_TRIAL_TEST_UNTIL"} if pilot else set()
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
    if sys.argv[1:] == ["--before-inventory"]:
        # Deliberately not a stage the deploy step can accept.
        print("inventory-required")
        sys.exit(0)
    if sys.stdin.isatty():
        refuse()
    secrets = json.load(sys.stdin, object_pairs_hook=no_duplicates)
    if not isinstance(secrets, list):
        refuse()
    names = set()
    for secret in secrets:
        name = secret["name"]
        if secret.get("type", "secret_text") != "secret_text":
            refuse()
        if not re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]*", name) or name in names:
            refuse()
        if name in settings or name in forbidden or name == PILOT or name.startswith(private):
            refuse()
        names.add(name)
    if not names.issuperset(required) or PAID_PROVIDER_BINDINGS.intersection(names):
        refuse()

try:
    if sys.argv[1:] not in ([], ["--before-inventory"]):
        refuse()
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
        "OURS_TRIAL_ONLY": "true",
        "OURS_BILLING_MODE": "stripe",
        "SANDBOX_CHANNEL_ENABLED": "true",
        "DISABLE_X_ANALYTICS": "true",
        "FRONTEND_URL": "https://app.kanosena.com",
        "NEXT_PUBLIC_BACKEND_URL": "https://app.kanosena.com/api",
    }
    if any(settings.get(k) != v for k, v in required.items()):
        refuse()
    forbidden = {
        HOSTED_GUARD, STANDARD, "OURS_OWNER_INVITE", "OURS_STRIPE_ALLOW_LIVE", "OURS_REAL_CHANNEL_POSTS",
        "OURS_ALLOW_DIRECT_POSTING", "OURS_SEARCH_REPORT", "OURS_BLOG_POSTS",
        "OURS_TRIAL_DAYS", "NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS",
        "OURS_TRIAL_TEST_EMAIL_SHA256", "OURS_TRIAL_TEST_EMAIL",
        "OURS_TRIAL_SOURCE_LIMIT", "OURS_TRIAL_EMAIL_LIMIT", "OURS_TRIAL_HOURLY_LIMIT",
    }
    if forbidden.intersection(settings) or any(k.startswith("NEXT_PUBLIC_OURS_TRIAL") for k in settings):
        refuse()
    if any("WORKER_" + k in os.environ for k in (set(settings) | forbidden | {"OURS_TRIAL_TEST_UNTIL"}) - {"OURS_TRIAL_TEST_EMAIL_SHA256"}):
        refuse()
    mode = (settings.get("OURS_PUBLIC_TRIALS"), settings.get("OURS_PUBLIC_TRIAL_CAP"))
    first_five = os.environ.get("FIRST_FIVE_CONFIRMED", "false")
    if first_five not in {"true", "false"}:
        refuse()
    pilot = mode == ("true", "2")
    private = pilot or mode == ("true", "1")
    if sys.argv[1:] and not (private or first_five == "true"):
        refuse()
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
    if any(k in os.environ for k in (CODE_CAP, HOSTED_GUARD, STANDARD, "WORKER_" + CODE_CAP, PILOT, "WORKER_" + PILOT)):
        refuse()
    if any(k in cfg["secrets"]["required"] for k in (CODE_CAP, HOSTED_GUARD, STANDARD, PILOT)):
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
        } | ({"OURS_SCHEDULER_TEST_ONLY"} if pilot else set()), pilot)
        print("pilot" if pilot else "first-five")
    elif mode == ("false", "0") and "OURS_TRIAL_TEST_UNTIL" not in settings:
        if os.environ.get("PRIVATE_TEST_CONFIRMED", "false") != "false":
            refuse()
        print("closed")
    elif private:
        print("controlled")
    else:
        refuse()
except (KeyError, ValueError, TypeError, AttributeError, OSError, IndexError):
    refuse()
