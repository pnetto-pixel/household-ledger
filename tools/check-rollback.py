"""Test each deployment switch in isolation, without touching the checkout."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import shutil
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
if len(sys.argv) != 2 or not 0 < int(sys.argv[1]) < 65536:
    raise SystemExit("Provide a disposable Redis port on 127.0.0.1")

with TemporaryDirectory(prefix="ledger-check-") as folder:
    work = Path(folder)
    for directory in ("api", "lib", "src", "public", "tools"):
        shutil.copytree(root / directory, work / directory)
    for file in ("index.html", "package.json", "vite.config.js"):
        shutil.copy(root / file, work / file)
    (work / "node_modules").symlink_to(root / "node_modules", target_is_directory=True)

    def run(*cmd, capture=False):
        return subprocess.run(
            cmd, cwd=work, check=True, text=True,
            env={**os.environ, "VITE_GOOGLE_CLIENT_ID": "demo"},
            stdout=subprocess.PIPE if capture else None,
        ).stdout

    def switches():
        return json.loads(run(
            "node", "--input-type=module", "-e",
            "import {features} from './lib/features.js'; console.log(JSON.stringify(features))",
            capture=True,
        ))

    flags = switches()
    source = work / "lib" / "features.js"
    original = source.read_bytes()
    for key, enabled in flags.items():
        run("node", "tools/feature.js", "off" if enabled else "on", key, capture=True)
        if switches() != {**flags, key: not enabled}:
            raise RuntimeError("Unexpected switch change for " + key)
        run("node", "tools/check-redis.js", sys.argv[1])
        run("node", "tools/feature.js", "on" if enabled else "off", key, capture=True)
        if source.read_bytes() != original:
            raise RuntimeError("Could not restore " + key)
        print(key, "OK", flush=True)
    run("node", "tools/feature.js", "off", *flags)
    if any(switches().values()):
        raise RuntimeError("A switch remained active")
    run("node", "tools/check-redis.js", sys.argv[1])
    run("npm", "test")
    run("npm", "run", "build")
    run(sys.executable, "tools/check-browser.py", "dist")
