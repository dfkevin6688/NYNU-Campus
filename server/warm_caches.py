#!/usr/bin/env python3
"""Pre-generate small viewer/gallery images so the first request is fast.

Usage:
    sudo -u nynu /opt/nynu-campus/venv/bin/python /opt/nynu-campus/warm_caches.py
    # optional: also pre-generate 1080px browse images
    sudo -u nynu /opt/nynu-campus/venv/bin/python /opt/nynu-campus/warm_caches.py --browse
"""
import argparse
import os
import sqlite3
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import campus_service as service


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--browse", action="store_true", help="also generate 1080px browse images")
    args = parser.parse_args()
    db_path = os.environ.get("NYNU_DB", "/var/lib/nynu-campus/service.sqlite3")
    db = sqlite3.connect(db_path)
    rows = db.execute(
        "SELECT photo_id,COALESCE(original_path,preview_path),thumb_path "
        "FROM cat_photos WHERE status='approved'").fetchall()
    started = time.time()
    made_view = made_browse = 0
    for index, (photo_id, source, thumb) in enumerate(rows, 1):
        if service.view_asset(source, photo_id):
            made_view += 1
        if args.browse and service.browse_asset(source, photo_id):
            made_browse += 1
        if index % 100 == 0:
            print("processed", index, "/", len(rows), flush=True)
    print("done photos=%d view=%d browse=%d seconds=%.1f" % (
        len(rows), made_view, made_browse, time.time() - started))
    # Catalog covers are also derived 160px WebP assets.
    covers = db.execute(
        "SELECT c.cat_id,COALESCE(c.cover_path,"
        "(SELECT p.thumb_path FROM cat_photos p WHERE p.cat_id=c.cat_id AND p.status='approved' "
        "ORDER BY p.reviewed_at DESC,p.photo_id DESC LIMIT 1)) "
        "FROM cats c WHERE c.cat_id NOT LIKE 'cat-multi%'").fetchall()
    made_cover = 0
    for cat_id, source in covers:
        if source and service.cover_asset(source, cat_id):
            made_cover += 1
    print("covers=%d" % made_cover)


if __name__ == "__main__":
    main()
