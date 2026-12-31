"""Real HTML/cache regressions; no translation models or network calls.

Use the overseas service venv (beautifulsoup4 is its existing dependency), or
an isolated local test venv. The security-only suite runs without this package.
"""
import importlib.util
import json
import pathlib
import sys
import tempfile
import types
import unittest
import os
from unittest import mock

try:
    from bs4 import BeautifulSoup
except ImportError:
    BeautifulSoup = None

ROOT = pathlib.Path(__file__).resolve().parents[1]


@unittest.skipUnless(BeautifulSoup, "Requires existing translation dependency beautifulsoup4")
class OverseasSeoTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.folder = pathlib.Path(cls.temp.name)
        argos = types.ModuleType("argostranslate")
        argos.translate = types.ModuleType("argostranslate.translate")
        sys.modules["argostranslate"] = argos
        sys.modules["argostranslate.translate"] = argos.translate
        os.environ["TSUKUYOMI_TRANSLATION_DB"] = str(cls.folder / "cache.sqlite3")
        spec = importlib.util.spec_from_file_location("seo_service", ROOT / "deploy/overseas-translation-service.py")
        cls.service = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.service)
        cls.service.FRONTEND_INDEX = str(cls.folder / "index.html")
        cls.document = b'<html><head><title>Public content</title><link rel="canonical" href="https://yachiyo.hk/pixel"><script type="module" src="/assets/old.js"></script></head><body><div id="app"><noscript><h1>Public pixel content</h1></noscript></div></body></html>'

    @classmethod
    def tearDownClass(cls):
        cls.service.STORE.connection.close()
        cls.temp.cleanup()

    def setUp(self):
        self.write_shell("current")

    def write_shell(self, revision):
        (self.folder / "index.html").write_text(f'<html><head><meta http-equiv="Content-Security-Policy" content="default-src self"><script type="module" src="/assets/{revision}.js"></script><link rel="stylesheet" href="/assets/{revision}.css"></head><body><div id="app"></div></body></html>')

    def test_cached_documents_always_attach_current_frontend_resources(self):
        result = self.service.attach_frontend(self.document)
        self.assertIn(b'/assets/current.js', result)
        self.assertNotIn(b'/assets/old.js', result)
        self.assertIn(b'<noscript>', result)
        self.write_shell("next")
        result = self.service.cached_seo_payload(("text/html", self.document))[2]
        self.assertIn(b'/assets/next.js', result)
        self.assertNotIn(b'/assets/current.js', result)

    def test_topics_remain_standalone_and_tombstones_keep_status(self):
        topic = self.document.replace(b'/pixel', b'/topics/chou-kaguya-hime')
        self.assertEqual(self.service.attach_frontend(topic), topic)
        self.assertEqual(self.service.cached_seo_payload(("text/html;status=404", b"Not found")), (404, "text/html", b"Not found"))

    def test_cached_topics_use_current_standalone_theme_assets_without_loading_vue(self):
        topic = (b'<html><head><link rel="canonical" href="https://tsukuyomi-space.com/topics/kaguya-yachiyo">'
                 b'<link rel="stylesheet" href="/editorial/document.css"><script src="/editorial/theme.js"></script>'
                 b'</head><body>Topic</body></html>')
        for revision in ("current", "updated"):
            self.write_shell(revision)
            shell = self.folder / "index.html"
            shell.write_text(shell.read_text().replace('<html>', (
                f'<html data-topic-css="/assets/topic-{revision}.css" data-topic-js="/assets/theme-{revision}.js">')))
            result = self.service.cached_seo_payload(("text/html", topic))[2]
            soup = BeautifulSoup(result, "html.parser")
            self.assertEqual(soup.select_one('link[rel="stylesheet"]')['href'], f'/assets/topic-{revision}.css')
            self.assertEqual([node['src'] for node in soup.select('script[src]')], [f'/assets/theme-{revision}.js'])
            self.assertEqual(soup.select_one('meta[name="color-scheme"]')['content'], 'light dark')
            self.assertEqual(soup.select_one('meta[name="theme-color"]')['content'], '#f7f9fc')
            self.assertIsNone(soup.select_one('#app'))
            self.assertEqual(soup.body.get_text(), 'Topic')

    def test_cached_brand_urls_and_theme_follow_the_current_shell(self):
        stale = self.document.replace(b'</head>', b'<link rel="icon" href="/favicon.ico"><link rel="apple-touch-icon" href="/old-apple.png"><link rel="manifest" href="/old.webmanifest"><meta name="theme-color" content="#old"></head>')
        (self.folder / 'index.html').write_text('<html><head><link rel="icon" href="/assets/favicon-newhash.ico"><link rel="apple-touch-icon" href="/assets/apple-newhash.png"><link rel="manifest" href="/assets/site-newhash.webmanifest"><meta name="theme-color" content="#f7f9fc"></head><body><div id="app"></div></body></html>')
        result = self.service.cached_seo_payload(('text/html', stale))[2]
        soup = BeautifulSoup(result, 'html.parser')
        self.assertEqual([tag['href'] for tag in soup.select('link[rel="icon"]')], ['/assets/favicon-newhash.ico'])
        self.assertEqual(soup.select_one('link[rel="apple-touch-icon"]')['href'], '/assets/apple-newhash.png')
        self.assertEqual(soup.select_one('link[rel="manifest"]')['href'], '/assets/site-newhash.webmanifest')
        self.assertEqual(soup.select_one('meta[name="theme-color"]')['content'], '#f7f9fc')
        self.assertIn(b'Public content', result)
        self.assertIn(b'<noscript>', result)

    def test_cached_initial_theme_follows_shell_without_changing_language(self):
        stale = self.document.replace(b'<html>', b'<html lang="en" data-theme="dark">').replace(
            b'</head>', b'<meta name="color-scheme" content="light"></head>')
        self.write_shell('new-release')
        shell = self.folder / 'index.html'
        shell.write_text(shell.read_text().replace('</head>', '<meta name="color-scheme" content="light dark"></head>'))
        result = self.service.cached_seo_payload(('text/html', stale))[2]
        soup = BeautifulSoup(result, 'html.parser')
        self.assertNotIn('data-theme', soup.html.attrs)
        self.assertEqual([tag['content'] for tag in soup.select('meta[name="color-scheme"]')], ['light dark'])
        self.assertEqual(soup.html['lang'], 'en')
        shell.write_text(shell.read_text().replace('<html>', '<html data-theme="dark">'))
        result = self.service.attach_frontend(stale)
        self.assertEqual(BeautifulSoup(result, 'html.parser').html['data-theme'], 'dark')

    def test_fresh_and_stale_reads_never_wait_for_translation(self):
        with mock.patch.object(self.service.STORE, "get_document", return_value=("text/html", self.document)), mock.patch.object(self.service, "fetch_upstream") as fetch, mock.patch.object(self.service, "schedule_seo_refresh") as schedule:
            self.assertEqual(self.service.translated_seo("/pixel")[0], 200)
            fetch.assert_not_called()
            schedule.assert_not_called()
        with mock.patch.object(self.service.STORE, "get_document", side_effect=[None, ("text/html", self.document)]), mock.patch.object(self.service, "fetch_upstream") as fetch, mock.patch.object(self.service, "schedule_seo_refresh") as schedule:
            self.assertEqual(self.service.translated_seo("/pixel")[0], 200)
            fetch.assert_not_called()
            schedule.assert_called_once_with("/pixel")

    def test_cold_artwork_and_article_keep_english_canonical_and_label_untranslated_content(self):
        for kind, source, destination in (("CollectionPage", "/pixel?art=12", "/pixel?art=12"),
                                         ("Article", "/articles/4/original", "/articles/4")):
            url = "https://yachiyo.hk" + source
            schema = {"@type": kind, "inLanguage": "zh-CN", "url": url, "mainEntityOfPage": url,
                      "author": {"url": "https://elsewhere.example/avatar"}}
            html = f"""<html lang="zh-CN"><head><link rel="canonical" href="{url}">
                <link rel="alternate" hreflang="zh-Hans" href="{url}">
                <meta property="og:url" content="{url}"><meta property="og:locale" content="zh_CN">
                <script type="application/ld+json">{json.dumps(schema)}</script>
                </head><body><div id="app"><div data-seo-fallback>原作</div></div></body></html>"""
            result = self.service.untranslated_public_shell(html.encode(), source)
            soup = BeautifulSoup(result, 'html.parser')
            self.assertEqual(soup.html["lang"], "en")
            self.assertEqual(soup.select_one("[data-seo-fallback]")["lang"], "zh-CN")
            self.assertEqual(soup.select_one('[hreflang=zh-Hans]')["href"], url)
            translated = json.loads(soup.select_one('script[type="application/ld+json"]').string)
            expected = "https://tsukuyomi-space.com" + destination
            self.assertEqual(soup.select_one('link[rel=canonical]')["href"], expected)
            self.assertEqual(soup.select_one('[property="og:url"]')["content"], expected)
            self.assertEqual(soup.select_one('[property="og:locale"]')["content"], "en_US")
            self.assertEqual(translated["author"], schema["author"])
            self.assertEqual(translated["url"], expected)
            self.assertEqual(translated["mainEntityOfPage"], expected)
            self.assertEqual(translated["inLanguage"], "en")

    def test_cold_document_is_real_public_content_and_translation_is_deferred(self):
        with mock.patch.object(self.service.STORE, "get_document", return_value=None), mock.patch.object(self.service, "fetch_upstream", return_value=(200, "text/html", self.document)) as fetch, mock.patch.object(self.service, "schedule_seo_refresh") as schedule, mock.patch.object(self.service, "translator") as translator:
            result = self.service.translated_seo("/pixel")
            self.assertEqual(result[0], 200)
            self.assertIn(b'Public pixel content', result[2])
            self.assertIn(b'/assets/current.js', result[2])
            fetch.assert_called_once()
            schedule.assert_called_once()
            translator.assert_not_called()
        with mock.patch.object(self.service.STORE, "get_document", return_value=None), mock.patch.object(self.service, "fetch_upstream", return_value=(404, "text/html", b"Missing")), mock.patch.object(self.service, "schedule_seo_refresh") as schedule:
            self.assertEqual(self.service.translated_seo("/pixel?art=9999")[0], 404)
            schedule.assert_not_called()

    def test_refresh_queue_deduplicates_and_respects_backoff(self):
        fake_thread = mock.Mock()
        with mock.patch.object(self.service, "SEO_REFRESH_THREAD", fake_thread), mock.patch.object(self.service, "SEO_REFRESH_PENDING", set()), mock.patch.object(self.service, "SEO_REFRESH_RETRY", {}), mock.patch.object(self.service, "SEO_REFRESH_QUEUE") as queue:
            self.service.schedule_seo_refresh("/pixel")
            self.service.schedule_seo_refresh("/pixel")
            queue.put_nowait.assert_called_once_with("/pixel")
        with mock.patch.object(self.service, "SEO_REFRESH_RETRY", {"/pixel": float("inf")}), mock.patch.object(self.service, "SEO_REFRESH_QUEUE") as queue:
            self.service.schedule_seo_refresh("/pixel")
            queue.put_nowait.assert_not_called()

    def test_public_profiles_are_encoded_once_and_traversal_is_rejected(self):
        normalize = self.service.normalize_public_seo_path
        self.assertEqual(normalize("/users/%E5%88%9B%E4%BD%9C%E8%80%85"), "/users/%E5%88%9B%E4%BD%9C%E8%80%85")
        self.assertEqual(normalize("/articles/247/%E4%BD%9C%E5%93%81"), "/articles/247")
        self.assertEqual(normalize("/download"), "/download")
        self.assertIn("GitHub", self.service.SEO_ROUTE_COPY["/download"][1])
        for path in ("/users/../terminal", "/users/%2e%2e", "/users/x%2fy", "/users/x%00y", "/users/" + "x" * 33, "/articles/247/%2e%2e", "/articles/247/x%2f..%2fterminal"):
            with self.assertRaises(ValueError, msg=path):
                normalize(path)

    def test_public_route_headings_use_curated_copy_even_with_stale_translations(self):
        self.write_shell('current')
        source = """<html lang="en"><head><title>Old title</title>
          <link rel="canonical" href="https://tsukuyomi-space.com/wiki">
          <script data-seo-json="page" type="application/ld+json">{"@type":"CollectionPage","name":"Old title"}</script>
          </head><body><div id="app"><div data-seo-fallback>
          <header class="hero"><h1>Old title</h1><p>Bad translation</p></header><p>Visitor text</p>
          </div></div></body></html>"""
        result = self.service.attach_frontend(source.encode())
        soup = BeautifulSoup(result, 'html.parser')
        self.assertIn('Cosmic Princess Kaguya', soup.h1.get_text())
        self.assertIn('Visitor text', soup.get_text())
        self.assertNotIn('Bad translation', soup.get_text())
        self.assertNotIn('Old title', result.decode())
        for detail in ['/articles/3', '/pixel?art=17', '/wiki/characters/yachiyo', '/stage?page=2']:
            rendered = self.service.attach_frontend(source.replace('/wiki"', detail + '"').encode())
            self.assertEqual(BeautifulSoup(rendered, 'html.parser').h1.get_text(), 'Old title')

    def test_gallery_introduction_and_metadata_match_without_rewriting_artwork(self):
        self.write_shell('current')
        title, description = self.service.SEO_ROUTE_COPY['/gallery']
        source = """<html lang="en"><head><title>Gallery</title>
          <link rel="canonical" href="https://tsukuyomi-space.com/gallery">
          <script data-seo-json="page" type="application/ld+json">{"@type":"CollectionPage","name":"Old title",
            "mainEntity":[{"@type":"ImageObject","name":"Artist title"}]}</script>
          </head><body><div id="app"><div data-seo-fallback>
          <section class="hero"><h1>Gallery</h1><p>Bad translation</p><a href="/gallery?spa=1">Open</a></section>
          <figure><img alt="Artist title"><figcaption>Artist credit</figcaption></figure>
          </div></div></body></html>"""
        doc = BeautifulSoup(self.service.attach_frontend(source.encode()), 'html.parser')
        page = json.loads(doc.select_one('script[data-seo-json="page"]').string)
        self.assertEqual(doc.title.string, title)
        self.assertEqual(doc.h1.string, title.removesuffix(' | Tsukuyomi Space'))
        self.assertEqual(doc.h1.string, page['name'])
        self.assertEqual(doc.p.string, description)
        self.assertEqual(page['description'], description)
        self.assertEqual(doc.a['href'], '/gallery?spa=1')
        self.assertEqual(page['mainEntity'][0]['name'], doc.img['alt'])
        self.assertEqual(doc.figcaption.string, 'Artist credit')
        artwork = source.replace('/gallery"', '/gallery?art=12"')
        detail = BeautifulSoup(self.service.attach_frontend(artwork.encode()), 'html.parser')
        self.assertEqual(detail.h1.string, 'Gallery')

    def test_wiki_cache_uses_the_bundled_dictionary_without_changing_credited_sources(self):
        self.write_shell('current')
        self.assertEqual(len(self.service.SEO_WIKI_COPY), 19)
        for path, entry in self.service.SEO_WIKI_COPY.items():
            with self.subTest(path=path):
                source = f"""<html><head><title>Old title</title>
                  <meta name="keywords" content="Stale"><meta property="og:title" content="Old title">
                  <link rel="canonical" href="https://tsukuyomi-space.com{path}">
                  <script data-seo-json="page" type="application/ld+json">{{"@type":"WebPage"}}</script>
                  <script data-seo-json="breadcrumb" type="application/ld+json">{{"@type":"BreadcrumbList","itemListElement":[{{"name":"Stale"}}]}}</script>
                  </head><body><div id="app"><main data-seo-fallback>
                  <header class="hero"><h1>Stale</h1><p>Stale</p><dl><dt>Credit</dt><dd>Original</dd></dl></header>
                  <section><p>Original wording</p><blockquote>Source credit</blockquote></section>
                  </main></div></body></html>"""
                soup = BeautifulSoup(self.service.attach_frontend(source.encode()).decode(), 'html.parser')
                self.assertEqual(soup.title.string, entry['title'])
                self.assertEqual(soup.find('meta', property='og:title')['content'], entry['title'])
                self.assertEqual(soup.h1.string, entry['name'])
                self.assertIn('Cosmic Princess Kaguya!', entry['title'])
                self.assertEqual(soup.p.string, entry['description'])
                self.assertEqual(soup.dd.string, 'Original')
                self.assertEqual(soup.section.p.string, 'Original wording')
                self.assertEqual(soup.blockquote.string, 'Source credit')
                self.assertEqual(json.loads(soup.select_one('[data-seo-json="page"]').string)['name'], entry['name'])
                crumbs = json.loads(soup.select_one('[data-seo-json="breadcrumb"]').string)
                self.assertEqual(crumbs['itemListElement'][-1]['name'], entry['name'])

    def test_english_wiki_cards_and_jsonld_match_without_changing_external_links(self):
        self.write_shell('current')
        source = """<html><head><title>Old</title><link rel="canonical" href="https://tsukuyomi-space.com/wiki">
          <script data-seo-json="page" type="application/ld+json">{"@type":"CollectionPage","mainEntity":{"@type":"ItemList",
          "itemListElement":[{"name":"Stale","url":"https://tsukuyomi-space.com/wiki/characters/yachiyo"},
          {"name":"Reference","url":"https://example.org/wiki/characters/yachiyo"}]}}</script>
          </head><body><div id="app"><main data-seo-fallback>
          <header class="hero"><h1>Stale</h1><p>Stale</p></header>
          <section class="grid"><a href="/wiki/characters/yachiyo" class="card"><h2>Stale</h2><p>Stale</p></a>
          <a href="https://example.org/wiki/characters/yachiyo" class="card"><h2>External</h2></a></section>
          </main></div></body></html>"""
        soup = BeautifulSoup(self.service.attach_frontend(source.encode()).decode(), 'html.parser')
        self.assertEqual([node.string for node in soup.select('h2')], ['Yachiyo Runami', 'External'])
        items = json.loads(soup.select_one('[data-seo-json="page"]').string)['mainEntity']['itemListElement']
        self.assertEqual([node['name'] for node in items], ['Yachiyo Runami', 'Reference'])
        self.assertEqual(items[0]['description'], soup.section.p.string)

    def test_translated_jsonld_cannot_close_script_and_noindex_is_preserved(self):
        translator = self.service.EnglishTranslator.__new__(self.service.EnglishTranslator)
        payload = self.service.safe_json_for_html({"@type": "Article", "headline": "</script><script>attack()</script>", "inLanguage": "zh-CN"})
        source = '<html><head><title>Actual article</title><meta name="robots" content="noindex,follow"><script type="application/ld+json">' + payload + '</script></head><body><h1>Article</h1></body></html>'
        result = translator.translate_html(source, "/articles/247/actual-title")
        soup = BeautifulSoup(result, "html.parser")
        self.assertEqual(len(soup.find_all("script")), 1)
        self.assertNotIn("</script><script>attack", result)
        self.assertIn("noindex", soup.find("meta", attrs={"name": "robots"})["content"])
        self.assertEqual(soup.find("link", attrs={"rel": "canonical"})["href"], "https://tsukuyomi-space.com/articles/247")


if __name__ == "__main__":
    unittest.main()
