import importlib.util
import contextlib
import http.client
import io
import json
import threading
import os
import pathlib
import sys
import ssl
import tempfile
import types
import unittest
from unittest import mock


ROOT = pathlib.Path(__file__).resolve().parents[1]


def load_service(database_path):
    bs4 = types.ModuleType("bs4")
    bs4.BeautifulSoup = object
    bs4.NavigableString = str
    sys.modules["bs4"] = bs4

    argos = types.ModuleType("argostranslate")
    argos_translate = types.ModuleType("argostranslate.translate")
    argos.translate = argos_translate
    sys.modules["argostranslate"] = argos
    sys.modules["argostranslate.translate"] = argos_translate

    os.environ["TSUKUYOMI_TRANSLATION_DB"] = str(database_path)
    source = ROOT / "deploy" / "overseas-translation-service.py"
    spec = importlib.util.spec_from_file_location("overseas_translation_service", source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class OverseasTranslationSecurityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.service = load_service(pathlib.Path(cls.temp.name) / "translations.sqlite3")

    @classmethod
    def tearDownClass(cls):
        cls.service.STORE.connection.close()
        cls.temp.cleanup()

    def test_seo_paths_are_query_free_and_allowlisted(self):
        normalize = self.service.normalize_public_seo_path
        self.assertEqual(normalize("/wiki?utm_source=test&cache_bust=1"), "/wiki")
        self.assertEqual(normalize("/pixel?art=42"), "/pixel?art=42")
        self.assertEqual(normalize("/wiki/characters/kaguya/"), "/wiki/characters/kaguya")
        for value in (
            "/pixel?art=0",
            "/pixel?art=42&next=https://attacker.example",
            "/pixel?art=42&art=43",
            "/wiki/characters/not-a-real-entry",
            "/wiki/%6baguya",
            "/terminal",
            "//attacker.example/wiki",
            "/wiki/../terminal",
        ):
            with self.assertRaises(ValueError, msg=value):
                normalize(value)

    def test_reality_redirects_before_seo_translation(self):
        self.assertEqual(self.service.normalize_public_seo_path("/about/"), "/about")
        self.assertNotIn("/reality", self.service.SEO_ROUTE_COPY)
        with self.assertRaises(ValueError):
            self.service.normalize_public_seo_path("/reality")
        request = object.__new__(self.service.Handler)
        request.path = "/seo"
        request.client_address = ("127.0.0.1", 0)
        request.headers = {"X-Original-URI": "/reality/?from=wiki&lang=en"}
        request.send_payload = mock.Mock()
        request.do_GET()
        request.send_payload.assert_called_once_with(
            301, "text/plain", b"", {"Location": "/about?from=wiki&lang=en"}
        )

    def test_game_routes_are_public_without_opening_arbitrary_subpaths(self):
        for path in ("/game", "/game/gomoku", "/game/kaguya-run"):
            self.assertEqual(self.service.normalize_public_seo_path(path + "?utm_source=test"), path)
            self.assertIn(path, self.service.SEO_ROUTE_COPY)
        for path in ("/game/private", "/game/gomoku/admin", "/game-runtime/anything"):
            with self.assertRaises(ValueError):
                self.service.normalize_public_seo_path(path)

    def test_translated_api_only_accepts_public_read_routes(self):
        normalize = self.service.normalize_translated_api_path
        self.assertEqual(
            normalize("/en-api/live/abc-123/articles?limit=12"),
            "/en-api/live/abc-123/articles?limit=12",
        )
        self.assertEqual(
            normalize("/en-api/articles/12/messages"),
            "/en-api/articles/12/messages",
        )
        for value in ("/en-api/auth/me", "/en-api/admin/settings", "/en-api/room/memory", "/en-api/drift", "/en-api/drift/1", "/en-api/live/test/drift"):
            with self.assertRaises(ValueError, msg=value):
                normalize(value)

    def test_private_translation_never_reads_or_writes_shared_cache(self):
        engine = object.__new__(self.service.EnglishTranslator)
        engine.store = mock.Mock()
        engine.model_lock = __import__("threading").Lock()
        with mock.patch.object(self.service.argostranslate.translate, "translate", return_value="A private thought", create=True):
            translated = engine.translate_text("这是一句私人心事", private=True)
        self.assertEqual(translated, "A private thought")
        engine.store.get_translation.assert_not_called()
        engine.store.put_translation.assert_not_called()
        self.assertTrue(self.service.PRIVATE_PATH_RE.match("/drift"))
        with self.assertRaises(ValueError):
            self.service.normalize_public_seo_path("/drift?bottle=1")

    def test_translation_errors_never_log_private_text_from_model_exceptions(self):
        secret = "PRIVATE-MODEL-ERROR-这是一封私密纸条"
        engine = mock.Mock()
        engine.translate_text.side_effect = RuntimeError(f"Model rejected input: {secret}")
        server = self.service.ThreadingHTTPServer(("127.0.0.1", 0), self.service.Handler)
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        captured = io.StringIO()
        try:
            with mock.patch.object(self.service, "translator", return_value=engine), contextlib.redirect_stdout(captured):
                worker.start()
                for endpoint in ("/translate/private", "/translate"):
                    connection = http.client.HTTPConnection(*server.server_address, timeout=5)
                    try:
                        connection.request("POST", endpoint, json.dumps({"texts": [secret], "private": True}), {"Content-Type": "application/json"})
                        response = connection.getresponse()
                        self.assertEqual(response.status, 502)
                        self.assertNotIn(secret, response.read().decode())
                    finally:
                        connection.close()
        finally:
            server.shutdown()
            worker.join(timeout=5)
            server.server_close()
        self.assertIn("RuntimeError", captured.getvalue())
        self.assertNotIn(secret, captured.getvalue())

    def test_article_list_cache_ignores_live_nonces_but_preserves_query_filters(self):
        cache_key = self.service.translated_article_list_cache_key
        direct = cache_key("/en-api/articles?limit=6&page=1&sort=latest&q=moon")
        live = cache_key("/en-api/live/abc-123/articles?sort=latest&q=moon&page=1&limit=6")
        self.assertEqual(direct, live)
        self.assertNotEqual(direct, cache_key("/en-api/articles?limit=6&page=2&sort=latest&q=moon"))
        self.assertIsNone(cache_key("/en-api/articles/12"))
        self.assertIsNone(cache_key("/en-api/articles?limit=6&unknown=value"))

    def test_translated_article_list_reuses_the_rendered_document(self):
        path_one = "/en-api/live/cache-one/articles?limit=6&page=1&sort=latest&q=cache-document-test"
        path_two = "/en-api/live/cache-two/articles?sort=latest&q=cache-document-test&page=1&limit=6"
        fake_translator = mock.Mock()
        fake_translator.translate_json.side_effect = lambda payload: payload
        payload = b'{"success":true,"data":[],"pagination":{"total":0}}'
        with mock.patch.object(self.service, "TRANSLATOR", fake_translator), \
             mock.patch.object(self.service, "fetch_upstream", return_value=(200, "application/json", payload)) as fetch:
            first = self.service.translated_api(path_one)
            second = self.service.translated_api(path_two)
        self.assertEqual(first, second)
        self.assertEqual(fetch.call_count, 1)
        self.assertEqual(fake_translator.translate_json.call_count, 1)

    def test_origin_route_preserves_tls_identity_and_verification(self):
        context = ssl.create_default_context()
        self.assertTrue(context.check_hostname)
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        with mock.patch.object(self.service, "UPSTREAM_ORIGIN_IP", "192.0.2.10"), \
             mock.patch.object(self.service.socket, "create_connection") as connect, \
             mock.patch.object(context, "wrap_socket") as wrap:
            connection = self.service.UpstreamHTTPSConnection("yachiyo.hk", context=context)
            connection.connect()
            self.assertEqual(connect.call_args.args[0], ("192.0.2.10", 443))
            self.assertEqual(wrap.call_args.kwargs["server_hostname"], "yachiyo.hk")
            self.assertTrue(context.check_hostname)
            self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)

    def test_origin_route_does_not_rebind_other_hosts_or_ports(self):
        with mock.patch.object(self.service, "UPSTREAM_ORIGIN_IP", "192.0.2.10"):
            for host in ("other.example", "yachiyo.hk:8443"):
                with mock.patch.object(self.service.socket, "create_connection") as connect:
                    connection = self.service.UpstreamHTTPSConnection(host)
                    connection._create_connection((connection.host, connection.port))
                    self.assertEqual(connect.call_args.args[0], (connection.host, connection.port))

    def test_origin_route_without_configuration_keeps_dns(self):
        with mock.patch.object(self.service, "UPSTREAM_ORIGIN_IP", ""), \
             mock.patch.object(self.service.socket, "create_connection") as connect:
            connection = self.service.UpstreamHTTPSConnection("yachiyo.hk")
            connection._create_connection((connection.host, connection.port))
            self.assertEqual(connect.call_args.args[0], ("yachiyo.hk", 443))

    def test_rate_buckets_and_persistent_cache_are_bounded(self):
        self.assertTrue(self.service.rate_allowed("test-client", "unit", 1))
        self.assertFalse(self.service.rate_allowed("test-client", "unit", 1))

        database = pathlib.Path(self.temp.name) / "bounded.sqlite3"
        store = self.service.TranslationStore(str(database))
        original_limit = self.service.MAX_TRANSLATION_CACHE_ROWS
        self.service.MAX_TRANSLATION_CACHE_ROWS = 3
        try:
            for index in range(4):
                store.put_translation("zh", f"source-{index}", f"translated-{index}")
            store.cache_writes = 127
            store.put_translation("zh", "trigger", "translated-trigger")
            count = store.connection.execute("SELECT COUNT(*) FROM translations").fetchone()[0]
            self.assertLessEqual(count, 3)
        finally:
            self.service.MAX_TRANSLATION_CACHE_ROWS = original_limit
            store.connection.close()


if __name__ == "__main__":
    unittest.main()
