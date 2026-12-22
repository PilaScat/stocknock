import json
import logging
import sys

import apprise


def outcome(request):
    plugin = apprise.Apprise.instantiate(request["url"], suppress_exceptions=True)
    if plugin is None:
        return False, "Apprise does not recognise this address"
    if "body" not in request:
        return True, None
    if "overflow=" not in request["url"]:
        plugin.overflow_mode = apprise.OverflowMode.SPLIT
    target = apprise.Apprise()
    target.add(plugin)
    with apprise.LogCapture(level=logging.WARNING) as captured:
        sent = target.notify(title=request["title"], body=request["body"], body_format=apprise.NotifyFormat.TEXT)
        return bool(sent), None if sent else captured.getvalue().strip()[-500:] or None


ok, error = outcome(json.load(sys.stdin.buffer))
json.dump({"ok": ok, "error": error}, sys.stdout)
