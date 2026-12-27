"""Wait for exactly one Pages artifact before starting deployment."""

import json
import os
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def wait_for_artifact(fetch, sleep, name, attempts=12):
    for attempt in range(attempts):
        try:
            artifacts = fetch()
        except (HTTPError, URLError, TimeoutError) as error:
            if isinstance(error, HTTPError) and error.code < 500 and error.code != 429:
                raise
            artifacts = []
        matches = [a for a in artifacts if a["name"] == name and not a.get("expired")]
        if len(matches) == 1:
            return matches[0]["id"]
        if len(matches) > 1:
            raise RuntimeError(f"Multiple Pages artifacts named {name}")
        if attempt + 1 < attempts:
            sleep(5)
    raise RuntimeError(f"Pages artifact metadata did not become ready: {name}")


def main():
    api = os.environ.get("GITHUB_API_URL", "https://api.github.com").rstrip("/")
    repo = os.environ["GITHUB_REPOSITORY"]
    run = os.environ["GITHUB_RUN_ID"]
    name = os.environ["PAGES_ARTIFACT_NAME"]
    request = Request(
        f"{api}/repos/{repo}/actions/runs/{run}/artifacts?per_page=100",
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {os.environ['PAGES_ARTIFACT_TOKEN']}",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )

    def fetch():
        with urlopen(request, timeout=10) as response:
            return json.load(response)["artifacts"]

    artifact_id = wait_for_artifact(fetch, time.sleep, name)
    print(f"Pages artifact metadata ready: {name} ({artifact_id})")


if __name__ == "__main__":
    main()
