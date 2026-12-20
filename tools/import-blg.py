"""Import one released BabyLoveGrowth article into the existing static blog, for editorial review only."""
import argparse
import json
import os
import re
import time
from datetime import date
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler

ROOT = Path(__file__).resolve().parents[1]
API = "https://api.babylovegrowth.ai/api/integrations/v1/"
DOMAIN = "restoretheory.net"
# Source-specific official documentation only; never enable reciprocal or arbitrary links.
OFFICIAL = {"tesla.com", "www.tesla.com", "nhtsa.gov", "www.nhtsa.gov",
            "epa.gov", "www.epa.gov", "dmv.ca.gov", "www.dmv.ca.gov"}
HEADERS = {"User-Agent": "RestoreTheory-editorial-review/1.0"}
class GateError(ValueError):
    pass

def require(ok, reason):
    if not ok:
        raise GateError(reason)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

OPENER = build_opener(NoRedirect())

def read_api(endpoint, key, retries=1):
    # One request at a time; 2.2 seconds also keeps us below 30/min.
    time.sleep(2.2)
    try:
        request = Request(API + endpoint, headers={**HEADERS, "X-API-Key": key})
        with OPENER.open(request, timeout=25) as response:
            raw = response.read(2_000_001)
            require(len(raw) <= 2_000_000, "oversized API response")
            return json.loads(raw)
    except HTTPError as exc:
        if exc.code == 429 and retries:
            delay = exc.headers.get("Retry-After", "")
            time.sleep(max(60, min(180, int(delay))) if delay.isdigit() else 60)
            return read_api(endpoint, key, retries - 1)
        raise GateError(f"API HTTP {exc.code}") from None
    except (URLError, TimeoutError, json.JSONDecodeError, UnicodeError):
        raise GateError("API response unavailable or invalid") from None

def words(text):
    return re.findall(r"[a-z0-9]+", text.lower())

def clean(text):
    require(isinstance(text, str), "missing text field")
    require(not re.search(r"[<>]|\{\{|[\x00-\x08\x0b-\x1f\x7f]", text), "unsafe text field")
    return " ".join(text.split())

class ArticleParser(HTMLParser):
    FLOW = {"article", "section", "div", "h1", "h2", "h3", "h4", "p", "ul", "ol", "li",
            "strong", "em", "b", "i", "a", "br", "blockquote", "figure", "figcaption",
            "img", "picture", "source", "details", "summary"}
    BLOCK = {"h1", "h2", "h3", "h4", "p", "li", "blockquote", "summary"}
    VOID = {"br", "img", "source"}
    MEDIA = {"figure", "picture", "figcaption"}
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.sections, self.links = [], [], []
        self.kind, self.buffer, self.anchor, self.schema = None, [], None, None
    def in_media(self):
        return any(tag in self.MEDIA for tag in self.stack)
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script":
            require(not self.kind and not self.in_media() and self.schema is None
                    and attrs == {"type": "application/ld+json"}, "executable or nested script")
            self.schema = ""
            self.stack.append(tag)
            return
        require(tag in self.FLOW, "unsupported or active HTML element")
        require(self.schema is None, "script content")
        require(not any(k.lower().startswith("on") or k.lower() in {"srcdoc", "formaction"} for k in attrs), "active HTML attribute")
        if tag in {"img", "source"}:
            # Never fetch, persist, or render source images or their attributes.
            # Reject executable attributes; discard all passive URL/style/srcset data.
            if tag == "source":
                require(self.in_media(), "unexpected source element")
            return
        if tag in self.MEDIA:
            # Captions and media links are not copied into the article; the site has its own vetted photo.
            require(not self.kind or self.in_media(), "media nested in prose requires review")
            self.stack.append(tag)
            return
        if self.in_media():
            # Drop passive figure descendants and their attributes; no external fetch.
            require(tag not in {"details", "summary"}, "unsupported figure markup")
            if tag not in self.VOID:
                self.stack.append(tag)
            return
        if tag == "a":
            require(set(attrs) <= {"href", "rel", "target", "title", "class", "id"} and attrs.get("href"), "unsafe link attributes")
            require(self.anchor is None and self.kind, "link outside a text block")
            self.anchor = [attrs["href"], []]
        else:
            require(set(attrs) <= {"id", "class"} and all(isinstance(v, str) and re.fullmatch(r"[a-zA-Z0-9_ -]{1,160}", v) for v in attrs.values()), "unexpected HTML attributes")
        if tag == "br":
            self.handle_data(" ")
            return
        if tag in self.BLOCK:
            # A list item or quotation block may contain paragraphs and nested lists.
            if self.kind is None:
                self.kind, self.buffer = tag, []
            else:
                require(self.kind in {"li", "blockquote"} and tag in {"li", "p", "blockquote"}, "unexpected nested content block")
                self.buffer.append(" ")
        self.stack.append(tag)
    def handle_endtag(self, tag):
        require(tag not in self.VOID and bool(self.stack) and self.stack[-1] == tag, "unbalanced HTML")
        media = self.in_media()
        self.stack.pop()
        if media:
            return
        if tag == "script":
            try:
                require(isinstance(json.loads(self.schema), dict), "invalid JSON-LD")
            except json.JSONDecodeError:
                raise GateError("invalid JSON-LD") from None
            self.schema = None
        elif tag == "a":
            url, label = self.anchor
            self.links.append((clean("".join(label)), url))
            self.anchor = None
        elif tag in self.BLOCK:
            if tag == self.kind and not any(parent in self.BLOCK for parent in self.stack):
                text = clean("".join(self.buffer))
                if text:
                    self.sections.append(("h3" if tag == "summary" else tag, text))
                self.kind, self.buffer = None, []
            else:
                self.buffer.append(" ")
    def handle_startendtag(self, tag, attrs):
        require(tag in self.VOID, "unsupported self-closing HTML element")
        self.handle_starttag(tag, attrs)
    def handle_data(self, text):
        if self.schema is not None:
            self.schema += text
        elif self.in_media():
            return
        elif self.kind:
            self.buffer.append(text)
            if self.anchor:
                self.anchor[1].append(text)
        else:
            require(not text.strip(), "unexpected text outside article block")
    def handle_comment(self, data):
        raise GateError("HTML comments are not imported")
    def handle_decl(self, decl):
        raise GateError("HTML declarations are not imported")
    def unknown_decl(self, data):
        raise GateError("unknown HTML declaration")
    def handle_pi(self, data):
        raise GateError("processing instructions are not imported")

def link(label, url, root=ROOT, check_external=True):
    p = urlsplit(url)
    require(label and not re.search(r"[\s\\<>]", url), "malformed link")
    require(not p.username and not p.password and not p.port and not p.query and not p.fragment, "unreviewed URL parameters")
    if p.hostname in (None, DOMAIN, "www." + DOMAIN):
        require(p.scheme in ("", "https") and p.path.startswith("/") and ".." not in p.path and "%" not in p.path, "unsafe internal route")
        target = (root / p.path.lstrip("/") / "index.html").resolve()
        require(target.is_relative_to(root.resolve()) and target.is_file(), "internal route does not exist")
        return [label, p.path.rstrip("/") + "/"]
    require(p.scheme == "https" and p.hostname in OFFICIAL, "external destination requires editorial review")
    if check_external:
        try:
            with OPENER.open(Request(url, headers=HEADERS), timeout=15) as response:
                require(response.status == 200, "external link not verified")
        except (HTTPError, URLError, TimeoutError):
            raise GateError("external link not verified") from None
    return [label, url]

def grams(text, size=5):
    terms = words(text)
    return {tuple(terms[i:i+size]) for i in range(len(terms)-size+1)}

def duplicate(title, body, existing):
    title_tokens = set(words(title))
    body_grams = grams(body)
    for oldtitle, oldbody in existing:
        t = set(words(oldtitle))
        if t and len(t & title_tokens) / max(1, len(t | title_tokens)) >= .65:
            return True
        g = grams(oldbody)
        if g and body_grams and len(g & body_grams) / min(len(g), len(body_grams)) >= .25:
            return True
    return False

def existing_pages(root):
    # Include all blog, case, guide and existing service pages, not only generator records.
    for path in root.rglob("index.html"):
        html = path.read_text()
        heading = re.search(r"<h1[^>]*>(.*?)</h1>", html, re.S | re.I)
        if heading:
            yield re.sub(r"<[^>]+>", " ", heading[1]), re.sub(r"<[^>]+>", " ", html)

def convert(article, root=ROOT, check_external=True):
    aid = article.get("id")
    require(type(aid) is int and aid > 0, "invalid ID")
    require(article.get("languageCode") in ("en", "en-US"), "requires US English")
    site = urlsplit(article.get("orgWebsite", ""))
    require(site.scheme == "https" and site.hostname in (DOMAIN, "www."+DOMAIN) and site.path in ("", "/") and not site.query and not site.fragment and not site.username and not site.port, "wrong organization")
    slug = article.get("slug")
    require(isinstance(slug, str) and re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug) and len(slug) <= 100, "unsafe slug")
    require(not (root / "blog" / slug).exists(), "existing slug")
    title, desc, summary = (clean(article.get(field)) for field in ("title", "meta_description", "excerpt"))
    require(12 <= len(title) <= 150 and 50 <= len(desc) <= 200 and 20 <= len(summary) <= 450, "metadata needs editing")
    parser = ArticleParser()
    html = article.get("content_html")
    require(isinstance(html, str), "missing article body")
    parser.feed(html)
    parser.close()
    require(not parser.stack, "unclosed HTML")
    sections = []
    for tag, text in parser.sections:
        if tag == "h1":
            require(text == title, "unexpected H1")
        elif tag in ("h2", "h3", "h4"):
            sections.append({"heading": text, "paragraphs": []})
        else:
            if not sections:
                sections.append({"heading": "Overview", "paragraphs": []})
            sections[-1]["paragraphs"].append(text)
    require(" | " not in title, "unsupported metadata separator")
    require(len(sections) >= 2 and all(s["paragraphs"] for s in sections), "article lacks substantive sections")
    body = " ".join(s["heading"] + " " + " ".join(s["paragraphs"]) for s in sections)
    require(300 <= len(words(body)) <= 3000, "length outside editorial range")
    require(not re.search(r"\b(?:guaranteed|100%|walk-in shop|physical shop|best in san diego|certified|award-winning)\b", body, re.I), "unsupported claim")
    require(not re.search(r'["“”]', body), "quotation requires source verification")
    require(all(amount in ("179", "239") for amount in re.findall(r"\$\s*([\d,.]+)", body + " " + title + " " + desc + " " + summary)), "unapproved price")
    require(not duplicate(title, body, existing_pages(root)), "possible duplicate of existing page or case")
    verified = []
    for label, url in parser.links:
        target = link(label, url, root, check_external)
        if target not in verified:
            verified.append(target)
    for label, route in [("Interior Detail inclusions and price", "/interior-detailing/"),
                         ("Full Detail inclusions and price", "/essential-detail/"), ("Request a detail", "/request-a-quote/")]:
        target = link(label, route, root)
        if not any(item[1] == target[1] for item in verified):
            verified.append(target)
    return {"slug": slug, "blgArticleId": aid, "publicationDate": date.today().isoformat(),
            "title": title, "description": desc, "category": "Detailing advice", "summary": summary,
            "image": "/images/results/categories/tesla-equipment-preview.webp",
            "imageDimensions": [600, 800], "imageAlt": "Restore Theory mobile detailing equipment",
            "sections": sections, "links": verified}

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--skip-ids", default="", help="IDs with existing or closed review PRs")
    args = ap.parse_args()
    key = os.environ.get("BABYLOVEGROWTH_API_KEY")
    if not key and os.environ.get("GITHUB_EVENT_NAME") == "schedule":
        print("Skipped scheduled import: BABYLOVEGROWTH_API_KEY is not configured.")
        return
    if not key:
        raise SystemExit("Manual import aborted: BABYLOVEGROWTH_API_KEY is not configured.")
    index_path = ROOT / "blog/articles.json"
    index = json.loads(index_path.read_text())
    ids = {a.get("blgArticleId") for a in index}
    ids.update(int(i) for i in args.skip_ids.split(",") if i)
    received = read_api("articles?limit=50&offset=0", key)
    require(isinstance(received, list) and len(received) <= 50, "invalid released article list")
    require(all(isinstance(item, dict) and type(item.get("id")) is int and item["id"] > 0 for item in received), "invalid article summaries")
    print(f"Released summaries retrieved: {len(received)}; already imported or reviewed: {sum(a['id'] in ids for a in received)}")
    held = 0
    # At most one candidate per run to avoid conflicting edits; try at most five new releases.
    for summary in [a for a in received if a["id"] not in ids][:5]:
        aid = summary["id"]
        article = read_api(f"articles/{aid}", key)
        require(isinstance(article, dict) and article.get("id") == aid, "article identity mismatch")
        require(article.get("slug") == summary.get("slug"), "article slug mismatch")
        require(key not in json.dumps(article, ensure_ascii=False), "secret appeared in article response")
        try:
            record = convert(article)
        except (GateError, ValueError) as exc:
            # Only controlled reasons, never API full text, links, exception payloads or secret.
            held += 1
            print(f"Article {aid}: held by editorial gate ({type(exc).__name__})")
            continue
        index.insert(0, record)
        index_path.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n")
        with open(os.environ["GITHUB_OUTPUT"], "a") as output:
            output.write(f"id={aid}\n")
        print(f"Article {aid}: staged for human editorial review")
        return
    print(f"No new article passed the preliminary gate; {held} candidate(s) held; no site changes.")

if __name__ == "__main__":
    try:
        main()
    except (GateError, ValueError, KeyError, OSError):
        raise SystemExit("Import aborted; no publication. Review configuration and API status.") from None
