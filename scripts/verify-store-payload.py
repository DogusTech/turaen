"""Audit a finished APPX locally. Never print credential values."""
import hashlib
import json
from pathlib import Path
import re
import struct
import sys
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
config = json.loads((root / "package.json").read_text())
package = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "release" / f"Turaen {config['version']}.appx"
forbidden_name = re.compile(r"(?:^|[/\\])(?:\.?env(?:\..*)?|.*firebase-adminsdk.*|.*serviceaccount.*\.json|.*\.(?:pfx|p12|pem|key))$", re.I)
markers = re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|sk_live_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}")
secrets = set()
for name in [".env.local", "env.local", ".env"]:
    if not (root / name).is_file():
        continue
    for m in re.finditer(r'''(?m)^[ \t]*(?:export )?([\w]+)[ \t]*=[ \t]*(?:"([^"]*)"|'([^']*)'|([^\r\n#]*))''', (root / name).read_text(encoding="utf-8-sig")):
        value = next((v for v in m.groups()[1:] if v is not None), "").strip()
        if re.search(r"KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|CONNECTION_STRING", m[1], re.I) and len(value) >= 8:
            for form in [value, value.replace("\\n", "\n")]:
                secrets.update([form.encode(), form.encode("utf-16le")])
known = re.compile(b"|".join(map(re.escape, secrets))) if secrets else None


def audit_names(entries, prefix=""):
    for name, entry in entries.items():
        if forbidden_name.search(prefix + name):
            raise ValueError("Forbidden filename in ASAR")
        if "files" in entry:
            audit_names(entry["files"], prefix + name + "/")


with ZipFile(package) as archive:
    asars = []
    for info in archive.infolist():
        data = archive.read(info)
        if forbidden_name.search(info.filename) or markers.search(data) or (known and known.search(data)):
            raise ValueError("Forbidden filename or credential in " + info.filename)
        if info.filename.endswith(".asar"):
            header_len = struct.unpack_from("<I", data, 12)[0]
            audit_names(json.loads(data[16:16 + header_len])["files"])
            asars.append(info.filename)
        if info.filename == "app/resources/app.asar":
            if hashlib.sha256(data).digest() != hashlib.sha256((root / "release/win-unpacked/resources/app.asar").read_bytes()).digest():
                raise ValueError("Launch build differs from Store package")
    if "app/resources/app.asar" not in asars:
        raise ValueError("Missing packaged application")
    print(f"PASS: scanned {len(archive.infolist())} APPX entries including {len(asars)} ASAR archives; "
          f"no forbidden filenames, credential signatures or known local secret values found. "
          f"Local credential comparison {'enabled' if secrets else 'unavailable'}.")
