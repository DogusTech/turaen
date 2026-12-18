"""After npm run build: python scripts/check-discovery.py (loopback only)."""

import json
import os
import re
import socket
import subprocess
import time
from html.parser import HTMLParser
from http.client import HTTPConnection
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

SITE = "https://turaen.com"
AUDIT = [
    "/", "/get-started", "/support", "/blog/free-deployment-server",
    "/blog/ollama-coding-windows-local-terminal", "/blog/local-ai-coding-agent-windows-offline",
    "/blog/fix-ssh-drops-deployment-automation", "/blog/building-secure-ipc-electron-ai-agents",
    "/blog/openai-api-chatgpt", "/blog/native-desktop-ai-vs-browser-llms",
    "/docs/windows-quickstart", "/docs/mcp", "/preview", "/changelog",
]


class Head(HTMLParser):
    def __init__(self):
        super().__init__()
        self.fields = {}
        self.links = set()
        self.title = ""
        self.in_title = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "title":
            self.in_title = True
        if tag == "a":
            self.links.add(attrs.get("href", ""))
        if tag == "link" and attrs.get("rel") == "canonical":
            self.fields.setdefault("canonical", []).append(attrs["href"])
        if tag == "meta":
            key = attrs.get("name") or attrs.get("property")
            self.fields.setdefault(key, []).append(attrs.get("content", ""))

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, text):
        if self.in_title:
            self.title += text


def check(port):
    def get(path, status=200):
        conn = HTTPConnection("127.0.0.1", port, timeout=20)
        try:
            conn.request("GET", path, headers={"Host": "turaen.com"})
            response = conn.getresponse()
            assert response.status == status, (path, response.status)
            assert "noindex" not in response.getheader("X-Robots-Tag", "").lower(), path
            return response.read().decode()
        finally:
            conn.close()

    robots = get("/robots.txt")
    assert "User-agent: *" in robots and "Sitemap: " + SITE + "/sitemap.xml" in robots
    rules = re.findall(r"^Disallow: (\S+)", robots, re.M)

    def blocked(path):
        return any(path == rule[:-1] if rule.endswith("$") else path.startswith(rule) for rule in rules)

    assert all(blocked(path) for path in ["/api/test", "/dashboard", "/redeem", "/ai-admin", "/app/work"])
    assert not any(blocked(path) for path in ["/mcp", "/docs/mcp", "/_next/static/chunk.js", "/_next/image"])
    get("/pricing", 308)
    ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
    root = ET.fromstring(get("/sitemap.xml"))
    assert root.tag == ns + "urlset"
    urls = [entry.findtext(ns + "loc") for entry in root.findall(ns + "url")]
    assert len(urls) == len(set(urls))
    paths = {urlsplit(url).path for url in urls}
    required = set(AUDIT) | {"/blog", "/blog/the-ai-coding-paradox", "/about", "/security", "/docs",
                              "/privacy-policy", "/terms-of-service", "/terms-of-use"}
    required.update("/blog/" + f.stem for f in Path("content/articles").glob("*.md"))
    assert required <= paths, required - paths
    # Catch a new self-canonical prerendered page that was not added to the sitemap.
    build = Path(".next/server/app")
    for f in build.rglob("*.html"):
        route = "/" + f.relative_to(build).with_suffix("").as_posix()
        route = "/" if route == "/index" else route
        head = Head()
        head.feed(f.read_text(encoding="utf-8"))
        if head.fields.get("canonical") == [SITE + route] and "noindex" not in ",".join(head.fields.get("robots", [])):
            assert route in paths, route
    rows = {}
    for url in urls:
        path = urlsplit(url).path
        assert url == SITE + path and (path == "/" or not path.endswith("/")), url
        assert not blocked(path), url
        head = Head()
        head.feed(get(path))
        canonical, = head.fields["canonical"]
        assert (canonical if canonical != SITE else canonical + "/") == url, (url, canonical)
        directives = ", ".join(head.fields.get("robots", []) + head.fields.get("googlebot", []))
        assert not re.search(r"\b(noindex|none)\b", directives, re.I), (url, directives)
        if path in AUDIT:
            if path in {"/get-started", "/docs/windows-quickstart", "/support"}:
                required_links = {"/get-started", "/docs/windows-quickstart"} - {path}
                if path == "/support":
                    required_links.add("/docs/mcp")
                assert required_links <= head.links, (url, required_links - head.links)
            og, = head.fields["og:url"]
            description, = head.fields["description"]
            assert (og if og != SITE else og + "/") == url
            assert 50 <= len(head.title) <= 60 and 140 <= len(description) <= 155, (url, head.title, description)
            assert "\u2014" not in head.title + description
            rows[path] = dict(canonical=canonical, title=head.title, titleChars=len(head.title),
                              description=description, descriptionChars=len(description), og=og, robots=directives)
    for field in ["title", "description"]:
        assert len({row[field] for row in rows.values()}) == len(AUDIT), field
    print(json.dumps({"sitemapCount": len(urls), "pages": [rows[p] for p in AUDIT]}, indent=2))


if __name__ == "__main__":
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1",
                               "-p", str(port)], stdout=subprocess.DEVNULL, env={**os.environ, "NEXT_TELEMETRY_DISABLED": "1"})
    try:
        for _ in range(100):
            if server.poll() is not None:
                raise RuntimeError("Next.js exited before it was ready")
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                    break
            except OSError:
                time.sleep(0.1)
        check(port)
    finally:
        server.terminate()
        server.wait(timeout=10)
