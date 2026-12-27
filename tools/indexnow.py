"""Notify IndexNow only for newly deployed, changed public canonical HTML pages."""
import argparse
import json
import os
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

HOST = "restoretheory.net"
ORIGIN = "https://" + HOST
KEY = "4d4be9417f7345f0bd88fead68a93b1f"
KEY_URL = f"{ORIGIN}/{KEY}.txt"
ENDPOINT = "https://api.indexnow.org/indexnow"
USER_AGENT = "RestoreTheory-IndexNow/1.0"
EXCLUDED = {"privacy", "terms", "tools", "tracking", "tests", "docs"}
PAGES_WORKFLOW = "pages build and deployment"
MAX_READ = 4 * 1024 * 1024


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request(url, *, payload=None, headers=None):
    headers = {"User-Agent": USER_AGENT, **(headers or {})}
    if payload is not None:
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=payload, headers=headers)
    opener = urllib.request.build_opener(NoRedirect())
    try:
        with opener.open(req, timeout=20) as response:
            body = response.read(MAX_READ + 1)
            if len(body) > MAX_READ:
                raise ValueError("Unexpectedly large response")
            return response.status, response.headers, body
    except urllib.error.HTTPError as exc:
        return exc.code, exc.headers, b""


def git(*args):
    return subprocess.check_output(["git", *args], text=True)


def path_url(path):
    """Only clean directory-index routes; sitemap membership is required separately."""
    if path == "index.html":
        return ORIGIN + "/"
    if not re.fullmatch(r"(?:[a-z0-9-]+/)+index\.html", path):
        return None
    folder = path[:-len("index.html")]
    if set(folder.strip("/").split("/")) & EXCLUDED:
        return None
    return ORIGIN + "/" + folder


def sitemap_urls(raw):
    root = ET.fromstring(raw)
    return {node.text.strip() for node in root.findall(
        "{http://www.sitemaps.org/schemas/sitemap/0.9}url/{http://www.sitemaps.org/schemas/sitemap/0.9}loc"
    ) if node.text}


class Signals(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.canonicals = []
        self.blocked = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "link" and "canonical" in (attrs.get("rel") or "").lower().split():
            self.canonicals.append(attrs.get("href"))
        elif tag == "meta":
            name = (attrs.get("name") or "").lower()
            content = (attrs.get("content") or "").lower()
            if name in {"robots", "bingbot", "yandexbot"} and re.search(r"\b(noindex|none)\b", content):
                self.blocked = True
            if (attrs.get("http-equiv") or "").lower() == "refresh":
                self.blocked = True


def indexable(raw, url, headers=None):
    header = (headers or {}).get("X-Robots-Tag", "")
    if re.search(r"\b(noindex|none)\b", header.lower()):
        return False
    parser = Signals()
    parser.feed(raw.decode("utf-8"))
    return parser.canonicals == [url] and not parser.blocked


def changed_pages(paths, sitemap, read_local):
    found = {}
    for path in paths:
        url = path_url(path)
        if not url or url not in sitemap:
            continue
        raw = read_local(path)
        if indexable(raw, url):
            found[url] = raw
    return found


def wait_for_deployment(repo, sha, token, *, fetch=request, sleep=time.sleep, tries=40):
    """The repository uses the native GitHub Pages build/deploy workflow."""
    if repo.lower() != "amoshny/restoretheroy-website" or not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError("Unexpected repository or SHA")
    if not token:
        raise ValueError("Read-only GitHub token is required")
    url = f"https://api.github.com/repos/{repo}/actions/runs?head_sha={sha}&per_page=100"
    for _ in range(tries):
        status, _, body = fetch(url, headers={"Authorization": "Bearer " + token,
                                               "Accept": "application/vnd.github+json"})
        if status != 200:
            raise RuntimeError(f"GitHub deployment lookup returned HTTP {status}")
        runs = json.loads(body)["workflow_runs"]
        matching = [run for run in runs if run["name"] == PAGES_WORKFLOW
                    and run["head_branch"] == "main" and run["head_sha"] == sha]
        if any(run["conclusion"] == "success" for run in matching):
            return
        sleep(15)
    raise RuntimeError("No successful Pages deployment of this exact commit; nothing submitted")


def verify_live(candidates, *, fetch=request):
    """Fail closed on stale content and omit noncanonical, redirected or blocked routes."""
    status, _, raw = fetch(KEY_URL)
    if status != 200 or raw.decode("utf-8").strip() != KEY:
        raise RuntimeError("IndexNow public key file is not live")
    status, _, raw = fetch(ORIGIN + "/sitemap.xml")
    if status != 200:
        raise RuntimeError("Live sitemap unavailable")
    live_sitemap = sitemap_urls(raw)
    status, _, raw = fetch(ORIGIN + "/robots.txt")
    if status != 200:
        raise RuntimeError("Live robots.txt unavailable")
    robots = urllib.robotparser.RobotFileParser()
    robots.parse(raw.decode("utf-8").splitlines())
    verified = []
    for url, expected in sorted(candidates.items()):
        if url not in live_sitemap or not all(robots.can_fetch(bot, url) for bot in ("*", "Bingbot", "YandexBot")):
            raise RuntimeError(f"URL not published or crawlable: {url}")
        status, headers, raw = fetch(url)
        if (status != 200 or not headers.get("Content-Type", "").lower().startswith("text/html")
                or raw != expected or not indexable(raw, url, headers)):
            raise RuntimeError(f"URL not yet live as the exact indexable deployment: {url}")
        verified.append(url)
    return verified


def submit(urls, *, fetch=request):
    if not urls:
        print("No changed canonical HTML pages; no IndexNow request.")
        return None
    payload = json.dumps({"host": HOST, "key": KEY, "keyLocation": KEY_URL,
                          "urlList": urls}).encode("utf-8")
    status, _, _ = fetch(ENDPOINT, payload=payload)
    if status not in (200, 202):
        raise RuntimeError(f"IndexNow rejected request: HTTP {status}")
    print(f"IndexNow HTTP {status}; {len(urls)} changed URL(s) received or pending verification.")
    for url in urls:
        print(url)
    return status


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--before", required=True)
    parser.add_argument("--after", required=True)
    args = parser.parse_args()
    if not all(re.fullmatch(r"[0-9a-f]{40}", value) for value in (args.before, args.after)):
        raise ValueError("Expected full commit SHAs")
    if args.after != git("rev-parse", "HEAD").strip():
        raise ValueError("Checkout does not match target commit")
    subprocess.check_call(["git", "merge-base", "--is-ancestor", args.before, args.after])
    paths = git("diff", "--no-renames", "--name-only", "-z", "--diff-filter=AM", args.before, args.after).split("\0")
    candidates = changed_pages(paths, sitemap_urls(Path("sitemap.xml").read_bytes()),
                               lambda path: Path(path).read_bytes())
    if not candidates:
        submit([])
        return
    wait_for_deployment(os.environ["GITHUB_REPOSITORY"], args.after, os.environ["GH_TOKEN"])
    for attempt in range(8):
        try:
            urls = verify_live(candidates)
            break
        except (RuntimeError, urllib.error.URLError) as exc:
            if attempt == 7:
                raise
            print(f"Waiting for live site: {exc}")
            time.sleep(15)
    submit(urls)


if __name__ == "__main__":
    main()
