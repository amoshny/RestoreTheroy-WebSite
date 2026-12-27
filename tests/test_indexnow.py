import importlib.util
import json
import unittest
from pathlib import Path
from unittest.mock import Mock

spec = importlib.util.spec_from_file_location("indexnow", Path(__file__).resolve().parents[1] / "tools/indexnow.py")
ix = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ix)


def html(url, extra=""):
    return f'<!doctype html><html><head><link rel="canonical" href="{url}">{extra}</head><body>Example</body></html>'.encode()


def sitemap(urls):
    return ('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
            ''.join(f'<url><loc>{url}</loc></url>' for url in urls) + '</urlset>').encode()


class IndexNowTests(unittest.TestCase):
    def setUp(self):
        self.url = ix.ORIGIN + "/blog/new/"
        self.raw = html(self.url)
        self.candidate = {self.url: self.raw}

    def test_path_mapping_and_exclusions(self):
        self.assertEqual(ix.path_url("index.html"), ix.ORIGIN + "/")
        self.assertEqual(ix.path_url("blog/new/index.html"), self.url)
        for path in ("tools/index.html", "tracking/index.html", "tests/index.html",
                     "privacy/index.html", "terms/index.html", "docs/foo/index.html",
                     "openai-verification.html", "images/x.jpg", "../index.html",
                     "blog/with space/index.html", "blog/x.html"):
            self.assertIsNone(ix.path_url(path), path)

    def test_changed_only_and_sitemap(self):
        source = {"blog/new/index.html": self.raw}
        paths = ["blog/new/index.html", "index.html", "tools/check.py", "styles.css"]
        self.assertEqual(ix.changed_pages(paths, {self.url}, source.__getitem__), self.candidate)
        self.assertEqual(ix.sitemap_urls(sitemap([self.url])), {self.url})
        self.assertEqual(ix.changed_pages([], {self.url}, source.__getitem__), {})
        self.assertEqual(ix.changed_pages(paths, set(), source.__getitem__), {})

    def test_noindex_wrong_canonical_and_redirect(self):
        for extra in ('<meta name="robots" content="noindex,follow">',
                      '<meta name="bingbot" content="none">',
                      '<meta http-equiv="refresh" content="0;url=/other/">',
                      '<link rel="canonical" href="/other/">'):
            self.assertFalse(ix.indexable(html(self.url, extra), self.url))
        self.assertFalse(ix.indexable(html(ix.ORIGIN + "/other/"), self.url))
        self.assertFalse(ix.indexable(self.raw, self.url, {"X-Robots-Tag": "noindex"}))
        self.assertTrue(ix.indexable(self.raw, self.url))

    def test_deployment_must_be_exact_success(self):
        sha = "a" * 40
        unrelated = {"name": "Site checks", "head_branch": "main", "head_sha": sha, "conclusion": "success"}
        pages = {"name": ix.PAGES_WORKFLOW, "head_branch": "main", "head_sha": sha, "conclusion": "success"}
        fetch = Mock(side_effect=[(200, {}, json.dumps({"workflow_runs": [unrelated]}).encode()),
                                  (200, {}, json.dumps({"workflow_runs": [pages]}).encode())])
        sleep = Mock()
        ix.wait_for_deployment("amoshny/RestoreTheroy-WebSite", sha, "test", fetch=fetch, sleep=sleep, tries=2)
        self.assertEqual(fetch.call_count, 2)
        sleep.assert_called_once_with(15)
        fetch = Mock(return_value=(200, {}, json.dumps({"workflow_runs": [unrelated]}).encode()))
        with self.assertRaisesRegex(RuntimeError, "No successful"):
            ix.wait_for_deployment("amoshny/RestoreTheroy-WebSite", sha, "test", fetch=fetch, sleep=Mock(), tries=1)

    def mock_live(self, page_response=None, robots=b"User-agent: *\nAllow: /\n", key=ix.KEY.encode(), urls=None):
        responses = {
            ix.KEY_URL: (200, {}, key),
            ix.ORIGIN + "/sitemap.xml": (200, {}, sitemap([self.url] if urls is None else urls)),
            ix.ORIGIN + "/robots.txt": (200, {}, robots),
            self.url: page_response or (200, {"Content-Type": "text/html"}, self.raw),
        }
        return Mock(side_effect=lambda url: responses[url])

    def test_live_checks(self):
        self.assertEqual(ix.verify_live(self.candidate, fetch=self.mock_live()), [self.url])
        for kwargs in ({"page_response": (301, {}, b"")}, {"page_response": (404, {}, b"")},
                       {"page_response": (200, {"Content-Type": "text/html"}, b"stale")},
                       {"page_response": (200, {"Content-Type": "text/html", "X-Robots-Tag": "noindex"}, self.raw)},
                       {"page_response": (200, {"Content-Type": "text/plain"}, self.raw)},
                       {"robots": b"User-agent: *\nDisallow: /blog/\n"}, {"key": b"wrong"}, {"urls": []}):
            with self.subTest(kwargs=kwargs), self.assertRaises(RuntimeError):
                ix.verify_live(self.candidate, fetch=self.mock_live(**kwargs))

    def test_noop_never_contacts_endpoint(self):
        fetch = Mock()
        self.assertIsNone(ix.submit([], fetch=fetch))
        fetch.assert_not_called()

    def test_endpoint_payload_and_errors(self):
        for status in (200, 202):
            fetch = Mock(return_value=(status, {}, b""))
            self.assertEqual(ix.submit([self.url], fetch=fetch), status)
            self.assertEqual(fetch.call_args.args, (ix.ENDPOINT,))
            data = json.loads(fetch.call_args.kwargs["payload"])
            self.assertEqual(data, {"host": ix.HOST, "key": ix.KEY, "keyLocation": ix.KEY_URL, "urlList": [self.url]})
        fetch = Mock(return_value=(429, {}, b""))
        with self.assertRaisesRegex(RuntimeError, "HTTP 429"):
            ix.submit([self.url], fetch=fetch)

    def test_key_file(self):
        self.assertEqual((Path(__file__).resolve().parents[1] / f"{ix.KEY}.txt").read_text().strip(), ix.KEY)


if __name__ == "__main__":
    unittest.main()
