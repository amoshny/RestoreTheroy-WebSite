"""Offline tests: no BLG credentials or network calls."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("blg", Path(__file__).resolve().parents[1]/"tools/import-blg.py")
blg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(blg)

class ImportGateTests(unittest.TestCase):
    def parser(self, raw):
        parser = blg.ArticleParser()
        parser.feed(raw)
        parser.close()
        self.assertFalse(parser.stack)
        return parser

    def test_plain_article_and_structured_data(self):
        parser = self.parser('<script type="application/ld+json">{"@context":"https://schema.org"}</script><h1>Title</h1><p>A <strong>helpful</strong> paragraph.</p><h2>Advice</h2><p>Read <a href="/interior-detailing/">details</a>.</p>')
        self.assertEqual(parser.sections[1], ("p", "A helpful paragraph."))
        self.assertEqual(parser.links, [("details", "/interior-detailing/")])

    def test_documented_release_with_media_and_faq(self):
        raw = ('<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[]}</script>'
               '<h1>Sample Article Title</h1><img src="https://cdn.example.test/hero.jpg" alt="Hero"/>'
               '<article><h2 id="care">Practical advice</h2><figure class="illustration"><picture>'
               '<source srcset="https://cdn.example.test/large.jpg"><img src="https://cdn.example.test/image.jpg" loading="lazy"></picture>'
               '<figcaption>Not a verified Restore Theory photograph.</figcaption></figure>'
               '<ul><li><p>First <strong>step</strong>.</p><ul><li>Nested list item.</li></ul></li>'
               '<li>Second step.</li></ul><details><summary>FAQ question</summary><p>FAQ answer.</p></details></article>')
        parser = self.parser(raw)
        self.assertIn(("li", "First step. Nested list item."), parser.sections)
        self.assertIn(("h3", "FAQ question"), parser.sections)
        self.assertIn(("p", "FAQ answer."), parser.sections)
        self.assertNotIn("cdn.example.test", str(parser.sections))
        self.assertNotIn("photograph", str(parser.sections))
        self.assertEqual(parser.links, [])

    def test_blended_toc_table_cta_and_vendor_footer(self):
        raw = ('<h1>Owner guide</h1><h2>Table of Contents</h2><ul><li><a href="#care">Care</a></li></ul>'
               '<h2 id="care">Care</h2><p>Controls &gt; Service, and a short “detail” quotation.</p>'
               '<ol type="1"><li>First item</li></ol><table><thead><tr><th>Add-on</th><th>Price</th></tr></thead><tbody><tr><td>Pet hair</td>'
               '<td>from $30</td></tr></tbody></table><div class="cta"><a href="/request-a-quote/?service=essential">Request a detail</a></div>'
               '<p><a href="https://www.babylovegrowth.ai">Made with BabyLoveGrowth’s tools</a></p>')
        parser = self.parser(raw)
        self.assertIn(("p", "Pet hair: from $30"), parser.sections)
        self.assertIn(("p", "Controls > Service, and a short “detail” quotation."), parser.sections)
        self.assertIn(("p", "Request a detail"), parser.sections)
        self.assertIn("care", parser.heading_ids)
        self.assertIsNone(blg.link("Care", "#care", anchors=parser.heading_ids))
        self.assertIsNone(blg.link("Made with BabyLoveGrowth’s tools", "https://www.babylovegrowth.ai"))
        with self.assertRaises(blg.GateError):
            blg.link("Care", "#missing", anchors=parser.heading_ids)
        with self.assertRaises(blg.GateError):
            blg.link("Partner", "https://unverified.example/")

    def test_price_contexts_and_generic_price_overlap(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for route, price in (("interior-detailing", "$179"), ("essential-detail", "$239")):
                (root/route).mkdir()
                (root/route/"index.html").write_text(price)
            (root/"addons.json").write_text(json.dumps([{"name":"Excessive Pet Hair Removal","price":"$30+"}]))
            blg.verify_prices("Interior Details start at $179. Full Details start at $239. Pet hair: from $30.", root)
            for text in ("Unrelated package $30", "Interior Detail $199", "Full Detail is $239–300", "USD 500", "Interior Detail $179.9", "Interior Detail $1,79"):
                with self.subTest(text=text), self.assertRaises(blg.GateError):
                    blg.verify_prices(text,root)
        self.assertTrue(blg.duplicate("Mobile Detailing Prices in San Diego", "unrelated new wording",
                                     [("How much does mobile car detailing cost in San Diego?", "old text")]))
        self.assertFalse(blg.generic_local_pricing("Tesla detailer cost in San Diego"))

    def test_active_html_rejected(self):
        for raw in ('<script>alert(1)</script>', '<p onclick="evil()">X</p>',
                    '<iframe src="https://example.com"></iframe>', '<img src="x" onerror="evil()">',
                    '<script type="application/ld+json">invalid</script>', '<!-- hidden -->',
                    '<figure><svg onload="evil()"></svg></figure>', '<picture><img src="x" onerror="evil()"></picture>'):
            with self.subTest(raw=raw), self.assertRaises(blg.GateError):
                self.parser(raw)

    def test_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/"foo").mkdir()
            (root/"foo/index.html").write_text("test")
            self.assertEqual(blg.link("Foo", "https://restoretheory.net/foo/", root), ["Foo", "/foo/"])
            self.assertEqual(blg.link("Tesla", "https://www.tesla.com/support", root, False)[1], "https://www.tesla.com/support")
            for url in ("javascript:alert(1)", "//evil.example", "https://evil.example/",
                        "https://www.tesla.com@evil.example/", "/missing/", "/../foo/",
                        "https://www.tesla.com/support?track=1", "https://www.tesla.com:123/support"):
                with self.subTest(url=url), self.assertRaises((blg.GateError, ValueError)):
                    blg.link("X", url, root, False)

    def test_duplicate(self):
        self.assertTrue(blg.duplicate("Tesla sale preparation", "new text", [("Tesla sale preparation", "old text")]))
        self.assertTrue(blg.duplicate("Different headline", "this exact block of content is not novel", [("Other", "this exact block of content is not novel")]))
        self.assertFalse(blg.duplicate("Interior advice", "new text", [("Paint care", "old text")]))

    def test_conversion(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for route in ("interior-detailing", "essential-detail", "request-a-quote"):
                (root/route).mkdir()
                (root/route/"index.html").write_text("<h1>Different route title</h1>")
            paragraph = "Careful maintenance helps drivers discuss surface condition and material needs. " * 20
            article = {"id": 99, "languageCode": "en", "orgWebsite": "https://restoretheory.net",
                       "slug": "test-maintenance-care", "title": "Useful vehicle maintenance care",
                       "meta_description": "An informative article about practical vehicle maintenance and common care needs.",
                       "excerpt": "Learn some useful vehicle maintenance tips.",
                       "content_html": "<h1>Useful vehicle maintenance care</h1><h2>Routine care</h2><p>"+paragraph+"</p><h2>Choose a scope</h2><p>"+paragraph+"</p>"}
            result = blg.convert(article, root, False)
            self.assertEqual(result["blgArticleId"], 99)
            self.assertEqual(len(result["links"]), 3)
            article["content_html"] += "<p>Costs $999.</p>"
            with self.assertRaises(blg.GateError):
                blg.convert(article, root, False)

if __name__ == "__main__":
    unittest.main()
