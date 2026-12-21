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
from urllib.parse import parse_qsl, urlsplit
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
    require(not re.search(r"<\s*/?\s*[a-zA-Z!?]|\{\{|[\x00-\x08\x0b-\x1f\x7f]", text), "unsafe text field")
    return " ".join(text.split())

class ArticleParser(HTMLParser):
    FLOW = {"article", "section", "div", "h1", "h2", "h3", "h4", "p", "ul", "ol", "li",
            "strong", "em", "b", "i", "a", "br", "blockquote", "figure", "figcaption",
            "img", "picture", "source", "details", "summary", "span", "sup", "sub",
            "small", "code", "hr", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption"}
    BLOCK = {"h1", "h2", "h3", "h4", "p", "li", "blockquote", "summary", "th", "td", "caption"}
    VOID = {"br", "img", "source", "hr"}
    MEDIA = {"figure", "picture", "figcaption"}
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.sections, self.links = [], [], []
        self.kind, self.buffer, self.anchor, self.schema = None, [], None, None
        self.heading_ids, self.row, self.standalone_anchor = set(), None, False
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
        passive = {"id", "class", "style", "role", "aria-label", "aria-hidden", "align", "width", "height",
                   "colspan", "rowspan", "scope", "title", "open"}
        if tag in {"ol", "ul"}:
            passive |= {"type", "start", "reversed"}
        if tag == "a":
            require(set(attrs) <= passive | {"href", "rel", "target"} and attrs.get("href"), "unsafe link attributes")
            require(self.anchor is None, "nested link")
            if self.kind is None:
                self.kind, self.buffer, self.standalone_anchor = "a", [], True
            self.anchor = [attrs["href"], []]
        else:
            require(set(attrs) <= passive, "unexpected HTML attributes")
        # Attributes are never rendered. Heading IDs are used only to validate local anchors.
        if tag in ("h1", "h2", "h3", "h4") and attrs.get("id"):
            require(re.fullmatch(r"[a-zA-Z0-9_-]{1,160}", attrs["id"]), "invalid heading anchor")
            self.heading_ids.add(attrs["id"])
        if tag in ("br", "hr"):
            if self.kind:
                self.handle_data(" ")
            return
        if tag == "tr":
            require(self.row is None and self.kind is None, "nested table row")
            self.row = []
        if tag in ("th", "td"):
            require(self.row is not None, "table cell outside row")
        if tag in self.BLOCK:
            # A list item or quotation block may contain paragraphs and nested lists.
            if self.kind is None:
                self.kind, self.buffer = tag, []
            else:
                require(self.kind in {"li", "blockquote", "th", "td"} and tag in {"li", "p", "blockquote"}, "unexpected nested content block")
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
            if self.standalone_anchor:
                text = clean("".join(self.buffer))
                if text:
                    self.sections.append(("p", text))
                self.kind, self.buffer, self.standalone_anchor = None, [], False
        elif tag == "tr":
            require(self.row is not None and self.kind is None, "unfinished table row")
            if self.row:
                self.sections.append(("p", ": ".join(self.row) if len(self.row) == 2 else "; ".join(self.row)))
            self.row = None
        elif tag in self.BLOCK:
            if tag == self.kind and not any(parent in self.BLOCK for parent in self.stack):
                text = clean("".join(self.buffer))
                if text:
                    if tag in ("th", "td"):
                        self.row.append(text)
                    else:
                        self.sections.append(("h3" if tag == "summary" else tag, text))
                        if tag in ("h1", "h2", "h3", "h4", "summary"):
                            self.heading_ids.add("-".join(words(text)))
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

def link(label, url, root=ROOT, check_external=True, *, slug=None, anchors=()):
    p = urlsplit(url)
    require(label and not re.search(r"[\s\\<>]", url), "malformed link")
    require(not p.username and not p.password and not p.port, "unreviewed URL credentials")
    # The source's exact vendor footer is deliberately omitted; no outbound link exchange.
    if p.scheme == "https" and p.hostname in {"babylovegrowth.ai", "www.babylovegrowth.ai"} and p.path in ("", "/") and not p.query and not p.fragment and re.fullmatch(r"made with babylovegrowth[’']s tools", label, re.I):
        return None
    if p.hostname in (None, DOMAIN, "www." + DOMAIN):
        require(p.scheme in ("", "https") and ".." not in p.path and "%" not in p.path, "unsafe internal route")
        if p.fragment:
            require(not p.query and (p.path == "" or p.path.rstrip("/") == "/blog/" + str(slug)) and p.fragment in anchors,
                    "unrecognized article fragment")
            # Native blog layout does not preserve source heading IDs. Drop validated TOC anchors.
            return None
        require(p.path.startswith("/"), "unsafe internal route")
        if p.query:
            parameters = parse_qsl(p.query, keep_blank_values=True, strict_parsing=True)
            require(all(k.startswith("utm_") or (p.path.rstrip("/") == "/request-a-quote" and k == "service" and v in {"interior", "essential"}) for k, v in parameters),
                    "unreviewed internal URL parameters")
            # This import does not add campaign tracking; link to existing canonical route.
        target = (root / p.path.lstrip("/") / "index.html").resolve()
        require(target.is_relative_to(root.resolve()) and target.is_file(), "internal route does not exist")
        return [label, p.path.rstrip("/") + "/"]
    require(not p.query and not p.fragment, "unreviewed external URL parameters")
    require(p.scheme == "https" and p.hostname in OFFICIAL, "external destination requires editorial review")
    if check_external:
        try:
            with OPENER.open(Request(url, headers=HEADERS), timeout=15) as response:
                require(response.status == 200, "external link not verified")
        except (HTTPError, URLError, TimeoutError):
            raise GateError("external link not verified") from None
    return [label, url]

def verify_prices(text, root):
    # Standard sedan starts are sourced from current package pages; add-on values from
    # the same repository data used by the live site. Match an amount to its context.
    if not re.search(r"\$\s*\d", text):
        require(not re.search(r"\b(?:USD\s*\d[\d,.]*|\d[\d,.]*\s*(?:USD|dollars))\b", text, re.I), "nonstandard price notation needs review")
        return
    require(not re.search(r"\b(?:USD\s*\d[\d,.]*|\d[\d,.]*\s*(?:USD|dollars))\b", text, re.I), "nonstandard price notation needs review")
    pricing = {
        "179": r"\binterior details?\b",
        "239": r"\bfull details?\b",
    }
    for amount, path in (("179", "interior-detailing/index.html"), ("239", "essential-detail/index.html")):
        require("$" + amount in (root / path).read_text(), "package price needs editorial refresh")
    addons = root / "addons.json"
    if addons.exists():
        for row in json.loads(addons.read_text()):
            match = re.fullmatch(r"\$(\d+)\+?", row["price"])
            if match:
                name = row["name"]
                aliases = {"Excessive Pet Hair Removal":"pet hair", "Extra Stain Treatment":"stains?",
                           "Odor Treatment (Ozone)":"odor|ozone"}
                pattern = r"\b(?:" + aliases.get(name, re.escape(name.lower())) + r")\b"
                amount = match[1]
                pricing[amount] = pricing.get(amount, "") + ("|" if amount in pricing else "") + pattern
    require(not re.search(r"\$\s*\d+[\d,.]*\s*(?:[-–—]|to)\s*\$?\s*\d", text, re.I), "price range needs editorial review")
    for match in re.finditer(r"\$\s*(\d[\d,.]*)", text):
        raw_amount = match[1].rstrip(".,")
        require(re.fullmatch(r"(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{2})?", raw_amount), "malformed price notation")
        value = raw_amount.replace(",", "")
        if value.endswith(".00"):
            value = value[:-3]
        context = text[max(0, match.start()-95):match.end()+95]
        require(value in pricing and re.search(pricing[value], context, re.I), "unapproved price or missing scope")

def grams(text, size=5):
    terms = words(text)
    return {tuple(terms[i:i+size]) for i in range(len(terms)-size+1)}

def generic_local_pricing(title):
    tokens = set(words(title))
    price_intent = bool(tokens & {"cost", "costs", "price", "prices", "pricing", "rates", "rate"}) or {"how", "much"} <= tokens
    niche = tokens & {"tesla", "ceramic", "fleet", "truck", "interior", "exterior", "paint", "pet", "odor", "stain", "rv", "boat", "leather"}
    return {"san", "diego"} <= tokens and bool(tokens & {"detailing", "detail", "detailer"}) and price_intent and not niche

def duplicate(title, body, existing):
    title_tokens = set(words(title))
    body_grams = grams(body)
    for oldtitle, oldbody in existing:
        if generic_local_pricing(title) and generic_local_pricing(oldtitle):
            return True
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
    title, desc = (clean(article.get(field)) for field in ("title", "meta_description"))
    summary = clean(article.get("excerpt") or desc)
    require(12 <= len(title) <= 150 and 50 <= len(desc) <= 200, "metadata needs editing")
    if not 20 <= len(summary) <= 450:
        summary = desc
    parser = ArticleParser()
    html = article.get("content_html")
    require(isinstance(html, str), "missing article body")
    parser.feed(html)
    parser.close()
    require(not parser.stack and parser.row is None and parser.anchor is None and parser.schema is None, "unclosed HTML")
    sections = []
    navigation = False
    for tag, text in parser.sections:
        if tag == "h1":
            require(text == title, "unexpected H1")
        elif tag in ("h2", "h3", "h4"):
            navigation = text.casefold().strip(":") in {"table of contents", "contents", "sources", "references", "recommended", "related articles"}
            if not navigation:
                sections.append({"heading": text, "paragraphs": []})
        elif not navigation:
            if re.fullmatch(r"made with babylovegrowth[’']s tools", text, re.I):
                continue
            if not sections:
                sections.append({"heading": "Overview", "paragraphs": []})
            sections[-1]["paragraphs"].append(text)
    # Empty parent headings are common above subheadings. Retain their context
    # by joining the parent and following child, rather than rejecting valid FAQs.
    collapsed = []
    pending = []
    for section in sections:
        if not section["paragraphs"]:
            pending.append(section["heading"])
            continue
        if pending:
            section["heading"] = " — ".join(pending + [section["heading"]])
            pending = []
        collapsed.append(section)
    sections = collapsed
    require(" | " not in title, "unsupported metadata separator")
    require(len(sections) >= 2 and all(s["paragraphs"] for s in sections), "article lacks substantive sections")
    body = " ".join(s["heading"] + " " + " ".join(s["paragraphs"]) for s in sections)
    require(300 <= len(words(body)) <= 3000, "length outside editorial range")
    claims = re.sub(r"\b(?:no|not a|without a)\s+(?:walk-in shop|physical shop)\b", "", body, flags=re.I)
    require(not re.search(r"\b(?:guaranteed|walk-in shop|physical shop|best in san diego|certified|award-winning)\b|\b100%", claims, re.I), "unsupported claim")
    # Short typographic quotations (e.g. the word “detail”) are harmless.
    # Substantial attributed quotations must remain held for source verification.
    require(not any(len(words(q)) >= 12 for q in re.findall(r'[“"]([^”"]+)[”"]', body)), "quotation requires source verification")
    verify_prices(body + " " + title + " " + desc + " " + summary, root)
    require(not duplicate(title, body, existing_pages(root)), "possible duplicate of existing page or case")
    verified = []
    for label, url in parser.links:
        target = link(label, url, root, check_external, slug=slug, anchors=parser.heading_ids)
        if target and target not in verified:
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
            reason = str(exc) if isinstance(exc, GateError) else "invalid structured field"
            print(f"Article {aid}: held by editorial gate — {reason}")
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
    except GateError as exc:
        raise SystemExit("Import aborted; no publication. " + str(exc)) from None
    except (ValueError, KeyError, OSError):
        raise SystemExit("Import aborted; no publication. Invalid structured data or local I/O.") from None
