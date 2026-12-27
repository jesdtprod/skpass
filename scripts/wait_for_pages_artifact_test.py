import unittest
from urllib.error import HTTPError
from wait_for_pages_artifact import wait_for_artifact


class PagesArtifactTests(unittest.TestCase):
    def test_waits_for_metadata_and_ignores_other_attempts(self):
        responses = iter([[], [], [
            {"id": 1, "name": "github-pages-1"},
            {"id": 2, "name": "github-pages-2", "expired": True},
            {"id": 3, "name": "github-pages-2", "expired": False},
        ]])
        sleeps = []
        self.assertEqual(wait_for_artifact(lambda: next(responses), sleeps.append, "github-pages-2"), 3)
        self.assertEqual(sleeps, [5, 5])

    def test_duplicate_names_fail(self):
        artifacts = [{"id": i, "name": "pages"} for i in [1, 2]]
        with self.assertRaisesRegex(RuntimeError, "Multiple"):
            wait_for_artifact(lambda: artifacts, self.fail, "pages")

    def test_missing_metadata_has_bounded_retries(self):
        sleeps = []
        with self.assertRaisesRegex(RuntimeError, "did not become ready"):
            wait_for_artifact(lambda: [], sleeps.append, "pages", attempts=3)
        self.assertEqual(sleeps, [5, 5])

    def test_transient_api_failure_retries(self):
        responses = iter([HTTPError("https://api.github.com", 503, "Unavailable", {}, None), [{"id": 4, "name": "pages"}]])
        sleeps = []

        def fetch():
            result = next(responses)
            if isinstance(result, Exception):
                raise result
            return result

        self.assertEqual(wait_for_artifact(fetch, sleeps.append, "pages"), 4)
        self.assertEqual(sleeps, [5])

    def test_permission_failure_does_not_retry(self):
        def fetch():
            raise HTTPError("https://api.github.com", 403, "Forbidden", {}, None)

        with self.assertRaises(HTTPError):
            wait_for_artifact(fetch, self.fail, "pages")


if __name__ == "__main__":
    unittest.main()
