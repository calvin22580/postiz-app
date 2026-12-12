import datetime, json, os, pathlib, re, sys

def refuse():
    sys.exit("Controlled trial configuration refused. Check the reviewed release settings.")

def no_duplicates(entries):
    result = dict(entries)
    if len(result) != len(entries):
        refuse()
    return result

try:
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
        "OURS_OWNER_INVITE", "OURS_STRIPE_ALLOW_LIVE", "OURS_REAL_CHANNEL_POSTS",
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
    if mode == ("false", "0") and "OURS_TRIAL_TEST_UNTIL" not in settings:
        print("closed")
    elif mode == ("true", "1"):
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
        print("controlled")
    else:
        refuse()
except (KeyError, ValueError, TypeError, AttributeError, OSError, IndexError):
    refuse()
