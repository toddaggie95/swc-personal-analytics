"""Publish only city exceptions into the established restricted logistics Drive folder."""
import hashlib
import importlib.util
import json
import os
import re
import sys
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[1] / "production-sync" / "publish-logistics-snapshot.py"
spec = importlib.util.spec_from_file_location("logistics_drive", SOURCE)
drive_api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(drive_api)

SERVICE_ACCOUNT = "swc-production-sync@swc-analytics-512519.iam.gserviceaccount.com"
PROPS = {"swcCityReview": "1"}

def check_acl(permissions):
    if not isinstance(permissions, list) or not permissions:
        raise ValueError("Destination permissions unavailable")
    owner = [p for p in permissions if p.get("type") == "user" and p.get("role") == "owner" and p.get("emailAddress")]
    if len(owner) != 1:
        raise ValueError("Destination owner unavailable")
    for p in permissions:
        if p in owner:
            continue
        if (p.get("type") != "user" or p.get("emailAddress") != SERVICE_ACCOUNT
                or p.get("role") not in {"reader", "writer"}):
            raise ValueError("Destination has unexpected sharing")
    return owner[0]["emailAddress"]

def meta(file_id):
    return drive_api.drive(file_id, params={"fields":
        "id,mimeType,parents,driveId,appProperties,capabilities(canAddChildren),permissions(type,role,emailAddress),md5Checksum,trashed"})

def publish(path, source_run):
    if not re.fullmatch(r"[0-9]+", source_run):
        raise ValueError("Invalid run identity")
    content = path.read_bytes()
    data = json.loads(content)
    if data.get("sourceRunId") != source_run or data.get("version") != 1:
        raise ValueError("Invalid private review")
    if not drive_api.configure_destination():
        raise ValueError("Private Drive destination unavailable")
    folder = os.environ["SWC_LOGISTICS_FOLDER_ID"]
    if not re.fullmatch(r"[A-Za-z0-9_-]+", folder):
        raise ValueError("Invalid destination")
    m = meta(folder)
    if (m.get("mimeType") != "application/vnd.google-apps.folder" or m.get("driveId") or m.get("trashed")
        or m.get("appProperties", {}).get("swcLogisticsRoot") != "1"
        or drive_api.SWC_EXPORTS_FOLDER not in m.get("parents", [])
        or not m.get("capabilities", {}).get("canAddChildren")):
        raise ValueError("Unverified private destination")
    owner = check_acl(m.get("permissions"))
    name = "city-naming-review-" + source_run + ".json"
    expected = {**PROPS, "sourceRunId": source_run}
    matches = [f for f in drive_api.children(folder, None) if f["name"] == name]
    if len(matches) > 1:
        raise ValueError("Duplicate review files")
    checksum = hashlib.md5(content, usedforsecurity=False).hexdigest()
    if matches:
        f = meta(matches[0]["id"])
        if f.get("appProperties") != expected or folder not in f.get("parents", []) or check_acl(f.get("permissions")) != owner or f.get("md5Checksum") != checksum:
            raise ValueError("Existing review differs or is not private")
        return
    file_id = drive_api.upload({"name":name,"parents":[folder],"appProperties":expected},content,"application/json")
    f = meta(file_id)
    if (folder not in f.get("parents", []) or f.get("appProperties") != expected or
        f.get("md5Checksum") != checksum or check_acl(f.get("permissions")) != owner):
        raise ValueError("Review verification failed")

if __name__ == "__main__":
    try:
        publish(Path(sys.argv[1]),sys.argv[2])
        print("Private city review verified in Drive.")
    except Exception:
        sys.exit("Private city review publication failed; encrypted GitHub artifact retained.")
