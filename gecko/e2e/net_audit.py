"""Network audit of Velo on Gecko: starts it with a fresh profile, without automation (so with its real
defaults), leaves it idle, and lists every host it tries to reach on its own. Each connection goes
through a local proxy that writes the host down and lets nothing out. Fails on Google and on any host
that is not expected (gecko/build/velo-prefs.js turns the others off). The Electron Velo has the same
check (scripts/net-audit.mjs).

    VELO_BIN=/path/to/velo python gecko/e2e/net_audit.py [seconds]
"""

import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time

BIN = os.environ["VELO_BIN"]
SECONDS = int(sys.argv[1]) if len(sys.argv) > 1 else 60

# Who Velo may talk to on its own.
ALLOWED = [
    # Mozilla's security services: revoked certificates and extensions, signed settings (remote settings),
    # updates of the media components (OpenH264's list).
    r"^firefox\.settings\.services\.mozilla\.com$",
    r"^firefox-settings-attachments\.cdn\.mozilla\.net$",
    r"^content-signature-2\.cdn\.mozilla\.net$",
    r"^aus5\.mozilla\.org$",
    r"^ciscobinary\.openh264\.org$",  # Cisco's H.264 for video calls, offered by Mozilla's list
    r"^versioncheck(-bg)?\.addons\.mozilla\.org$",  # security updates of extensions the person installed
    # Velo's own lists: ads and trackers (Ghostery), phishing and malware (malware-filter mirrors).
    r"^raw\.githubusercontent\.com$",
    r"^malware-filter\.gitlab\.io$", r"^curbengh\.github\.io$", r"^malware-filter\.pages\.dev$",
    # Velo's update notice (once a day) and Velo's GitHub page.
    r"^api\.github\.com$",
    # Certificate checks of the sites above (OCSP of their authorities).
    r"(^|\.)lencr\.org$", r"^ocsp\.", r"(^|\.)digicert\.com$", r"(^|\.)sectigo\.com$",
]
FORBIDDEN = re.compile(r"(google|gstatic|googleapis|gvt1|gvt2|doubleclick|googlesyndication|youtube|ggpht)\.")

hosts = {}
lock = threading.Lock()


def serve(listener):
    while True:
        try:
            conn, _ = listener.accept()
        except OSError:
            return
        threading.Thread(target=handle, args=(conn,), daemon=True).start()


def handle(conn):
    try:
        conn.settimeout(5)
        first = conn.recv(4096).split(b"\r\n", 1)[0].decode("latin-1")
        parts = first.split(" ")
        if len(parts) >= 2:
            target = parts[1]
            host = re.sub(r"^[a-z]+://", "", target).split("/")[0].rsplit(":", 1)[0].strip("[]").lower()
            with lock:
                hosts[host] = hosts.get(host, 0) + 1
        conn.sendall(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
    except OSError:
        pass
    finally:
        conn.close()


def main():
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen(64)
    port = listener.getsockname()[1]
    threading.Thread(target=serve, args=(listener,), daemon=True).start()

    profile = tempfile.mkdtemp(prefix="velo-audit-")
    with open(os.path.join(profile, "user.js"), "w") as f:
        # Only the proxy: everything else as a person who just installed Velo would have it.
        for name, value in [
            ("network.proxy.type", 1), ("network.proxy.http", '"127.0.0.1"'), ("network.proxy.http_port", port),
            ("network.proxy.ssl", '"127.0.0.1"'), ("network.proxy.ssl_port", port),
            ("network.proxy.share_proxy_settings", "true"), ("network.proxy.no_proxies_on", '""'),
            ("network.proxy.allow_hijacking_localhost", "true"), ("network.proxy.socks_remote_dns", "true"),
        ]:
            f.write(f'user_pref("{name}", {value});\n')

    print(f"Velo idle for {SECONDS} s, proxy on port {port}", flush=True)
    process = subprocess.Popen([BIN, "-no-remote", "-profile", profile], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(SECONDS)
    process.terminate()
    try:
        process.wait(15)
    except subprocess.TimeoutExpired:
        process.kill()
    listener.close()
    shutil.rmtree(profile, ignore_errors=True)

    bad = []
    for host, count in sorted(hosts.items()):
        if FORBIDDEN.search(host + "."):
            verdict = "FORBIDDEN (Google)"
        elif any(re.search(p, host) for p in ALLOWED):
            verdict = "ok"
        else:
            verdict = "NOT EXPECTED"
        print(f"  {host} ×{count}: {verdict}")
        if verdict != "ok":
            bad.append(host)
    if not hosts:
        print("  (no connection)")
    if bad:
        print("Network audit failed: " + ", ".join(bad))
        sys.exit(1)
    print("Network audit passed")


if __name__ == "__main__":
    main()
