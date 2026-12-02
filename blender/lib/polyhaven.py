"""Download and cache CC0 assets from Poly Haven (https://polyhaven.com).

Runs inside Blender's bundled Python (urllib only, no pip). Every asset lands
in its own folder under assets-src/polyhaven/<kind>/<asset_id>/ and is listed
in assets-src/polyhaven/lock.json so builds are reproducible offline once the
files exist. assets-src/ASSET-MANIFEST.md is regenerated from the lock file.
"""

from __future__ import annotations

import json
import os
import time
import urllib.request
from dataclasses import dataclass, field

API = "https://api.polyhaven.com"
SITE = "https://polyhaven.com/a/"
LICENCE = "CC0 1.0"
USER_AGENT = "kv-portfolio-asset-build/1.0"


@dataclass
class Asset:
    asset_id: str
    kind: str  # "textures" | "models" | "hdris"
    resolution: str = "1k"
    maps: tuple[str, ...] = ()  # texture maps to fetch, e.g. ("Diffuse", "nor_gl", "Rough")
    purpose: str = ""
    files: dict[str, str] = field(default_factory=dict)  # local name -> path


def _get_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.loads(res.read().decode("utf-8"))


def _download(url: str, dest: str) -> None:
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + ".part"
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=120) as res, open(tmp, "wb") as fh:
                while True:
                    chunk = res.read(1 << 16)
                    if not chunk:
                        break
                    fh.write(chunk)
            os.replace(tmp, dest)
            return
        except Exception:  # network hiccup: retry with backoff
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))


class PolyHaven:
    def __init__(self, root: str):
        self.root = root
        self.lock_path = os.path.join(root, "lock.json")
        self.lock: dict[str, dict] = {}
        if os.path.exists(self.lock_path):
            with open(self.lock_path, "r", encoding="utf-8") as fh:
                self.lock = json.load(fh)

    def _save_lock(self) -> None:
        os.makedirs(self.root, exist_ok=True)
        with open(self.lock_path, "w", encoding="utf-8") as fh:
            json.dump(self.lock, fh, indent=2, sort_keys=True)

    def fetch(self, asset: Asset) -> Asset:
        """Download an asset (if missing) and fill asset.files with local paths."""
        key = f"{asset.kind}/{asset.asset_id}"
        folder = os.path.join(self.root, asset.kind, asset.asset_id)
        entry = self.lock.get(key)
        if entry and all(os.path.exists(p) for p in entry["files"].values()):
            asset.files = dict(entry["files"])
            return asset

        info = _get_json(f"{API}/info/{asset.asset_id}")
        files = _get_json(f"{API}/files/{asset.asset_id}")
        local: dict[str, str] = {}
        urls: dict[str, str] = {}

        if asset.kind == "textures":
            for m in asset.maps:
                block = files[m][asset.resolution]
                fmt = "jpg" if "jpg" in block else "png"
                url = block[fmt]["url"]
                dest = os.path.join(folder, os.path.basename(url))
                _download(url, dest)
                local[m] = dest
                urls[m] = url
        elif asset.kind == "models":
            block = files["gltf"][asset.resolution]["gltf"]
            url = block["url"]
            dest = os.path.join(folder, os.path.basename(url))
            _download(url, dest)
            local["gltf"] = dest
            urls["gltf"] = url
            for rel, inc in block.get("include", {}).items():
                inc_dest = os.path.join(folder, rel)
                _download(inc["url"], inc_dest)
                urls[rel] = inc["url"]
        elif asset.kind == "hdris":
            block = files["hdri"][asset.resolution]["hdr"]
            url = block["url"]
            dest = os.path.join(folder, os.path.basename(url))
            _download(url, dest)
            local["hdr"] = dest
            urls["hdr"] = url
        else:
            raise ValueError(asset.kind)

        authors = info.get("authors", {})
        self.lock[key] = {
            "id": asset.asset_id,
            "kind": asset.kind,
            "name": info.get("name", asset.asset_id),
            "authors": sorted(authors.keys()) if isinstance(authors, dict) else authors,
            "resolution": asset.resolution,
            "purpose": asset.purpose,
            "page": SITE + asset.asset_id,
            "api": f"{API}/files/{asset.asset_id}",
            "urls": urls,
            "files": local,
            "licence": LICENCE,
        }
        self._save_lock()
        asset.files = local
        return asset

    def write_manifest(self, path: str, extra_rows: list[tuple[str, str, str, str]]) -> None:
        """Regenerate assets-src/ASSET-MANIFEST.md from the lock file."""
        lines = [
            "# Asset manifest",
            "",
            "Every third-party asset used to build the garage scene. Poly Haven assets are CC0 1.0",
            "(public domain, https://polyhaven.com/license); credit is not required but authors are",
            "listed. Sources are downloaded by `blender/build_garage.py` into `assets-src/polyhaven/`",
            "(git-ignored) and re-fetched from the URLs below when missing.",
            "",
            "| Asset | Kind | Resolution | Used for | Authors | Source | Licence |",
            "|---|---|---|---|---|---|---|",
        ]
        for key in sorted(self.lock):
            e = self.lock[key]
            authors = ", ".join(e.get("authors", []))
            lines.append(
                f"| {e['name']} (`{e['id']}`) | {e['kind'][:-1]} | {e['resolution']} | {e['purpose']} | "
                f"{authors} | {e['page']} (files: {e['api']}) | {e['licence']} |"
            )
        if extra_rows:
            lines += ["", "## Made for this project", "", "| Asset | Used for | Made with | Licence |", "|---|---|---|---|"]
            for row in extra_rows:
                lines.append(f"| {row[0]} | {row[1]} | {row[2]} | {row[3]} |")
        lines.append("")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write("\n".join(lines))
