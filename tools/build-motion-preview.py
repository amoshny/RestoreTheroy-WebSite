"""Build review-only copies of the exact three public pages and their local assets."""
import argparse
import re
import subprocess
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import urljoin, urlsplit, unquote
from zipfile import ZipFile, ZIP_DEFLATED

PAGES = {"index.html", "essential-detail/index.html", "interior-detailing/index.html"}
EXTENSIONS = {".html", ".css", ".js", ".mjs", ".jpg", ".jpeg", ".png", ".gif", ".svg",
              ".webp", ".avif", ".woff", ".woff2", ".ico", ".mp4"}
CSS_URL = re.compile(r"url\(\s*['\"]?([^)'\"]+)['\"]?\s*\)", re.I)
STATIC_JS_PATH = re.compile(r"""['"](/(?!/)[-a-zA-Z0-9_./]+\.(?:css|js|png|jpg|jpeg|webp|gif|svg|woff2?))['"]""")

def asset_path(source, raw):
    raw = raw.strip()
    if not raw or raw.startswith(("#", "//")):
        return None
    split = urlsplit(raw)
    if split.scheme or split.netloc:
        return None
    absolute = urlsplit(urljoin("/" + source, raw))
    path = PurePosixPath(unquote(absolute.path).lstrip("/"))
    if any(part.startswith(".") for part in path.parts) or path.suffix.lower() not in EXTENSIONS:
        return None
    return str(path)

class PublicHTMLAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.assets = []
    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        for attr in ("src", "poster", "data-full"):
            if values.get(attr):
                self.assets.append(values[attr])
        if values.get("srcset"):
            self.assets.extend(part.strip().split()[0] for part in values["srcset"].split(",") if part.strip())
        if tag == "link" and values.get("href") and set(values.get("rel", "").split()) & {"stylesheet", "icon", "preload", "modulepreload"}:
            self.assets.append(values["href"])

def collect(root):
    todo = [(name, True) for name in PAGES]
    found = set()
    optional_missing = set()
    while todo:
        name, required = todo.pop()
        if name in found:
            continue
        file = (root / name).resolve()
        if not file.is_relative_to(root):
            raise RuntimeError("Non-public local asset: " + name)
        if not file.is_file():
            if required:
                raise RuntimeError("Missing direct page asset: " + name)
            optional_missing.add(name)
            continue
        found.add(name)
        suffix = file.suffix.lower()
        if suffix == ".html":
            parser = PublicHTMLAssets()
            parser.feed(file.read_text())
            raw = parser.assets
        elif suffix == ".css":
            raw = CSS_URL.findall(file.read_text())
        elif suffix in (".js", ".mjs"):
            # Only actual public assets present in this checkout: optional dynamic paths.
            raw = [p for p in STATIC_JS_PATH.findall(file.read_text()) if (root / p.lstrip("/")).is_file()]
        else:
            raw = []
        for value in raw:
            path = asset_path(name, value)
            if path and path not in found:
                todo.append((path, suffix == '.html'))
    return sorted(found), sorted(optional_missing)

def build(root, destination):
    root = root.resolve()
    paths, optional_missing = collect(root)
    sha = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    destination.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(destination, "w", compression=ZIP_DEFLATED, compresslevel=5) as archive:
        for name in paths:
            archive.write(root / name, name)
        archive.writestr("MOTION_REVIEW.txt", f"""Exact public page bundle from Git commit {sha}
Included pages: /, /essential-detail/, /interior-detailing/
Extract to a temporary folder and serve with python3 -m http.server 8080 --bind 127.0.0.1.
This is a non-deployed visual/functional comparison, not a production site.
Block all outbound network requests (including analytics) during QA; do not submit the quote form.
Only public page files and their local assets are included. No repository metadata, credentials, customer records or private configs.
Other internal page links will not resolve in this limited three-page review bundle.
Pre-existing optional CSS/JS assets absent from source (not fabricated): {', '.join(optional_missing) or 'none'}.
""")
    print(sha, len(paths), "files", destination.stat().st_size, "bytes", destination)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(args.root, args.output)
