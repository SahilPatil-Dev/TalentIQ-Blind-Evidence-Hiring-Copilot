"""
Builds the Django DATABASES setting from DATABASE_URL.

Render gives every Postgres database two addresses:
  internal  dpg-abc123-a                                  (only works for services in the SAME region)
  external  dpg-abc123-a.<region>-postgres.render.com     (works from anywhere, needs SSL)

If the web service and the database are in different regions, the internal address fails with
"failed to resolve host ... Name or service not known". Set DATABASE_REGION (e.g. "virginia")
and this module turns the short internal host into the external one and requires SSL, so the
same DATABASE_URL keeps working.
"""
import re
from urllib.parse import urlsplit, urlunsplit

import dj_database_url

INTERNAL_HOST = re.compile(r"^dpg-[a-z0-9]+-a$")


def normalize_database_url(url, region=""):
    """Return `url` with a Render internal host swapped for the external one when a region is given."""
    region = (region or "").strip().lower()
    if not url or not region:
        return url
    parts = urlsplit(url)
    host = parts.hostname or ""
    if not INTERNAL_HOST.match(host):
        return url
    netloc = parts.netloc.replace(host, f"{host}.{region}-postgres.render.com", 1)
    return urlunsplit(parts._replace(netloc=netloc))


def database_settings(url, region="", base_dir=None):
    if not url:
        return {"ENGINE": "django.db.backends.sqlite3", "NAME": base_dir / "db.sqlite3"}
    url = normalize_database_url(url, region)
    config = dj_database_url.parse(url, conn_max_age=600)
    host = config.get("HOST", "")
    # Remote Render databases require SSL; the short internal host does not need it.
    if host.endswith(".render.com"):
        config.setdefault("OPTIONS", {})["sslmode"] = "require"
    # A dead connection (database restarted/expired) is checked before reuse.
    config["CONN_HEALTH_CHECKS"] = True
    return config
