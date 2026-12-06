"""Initialize or upgrade the local SQLite database before starting the service."""
from campus_service import SCHEMA, database

VERSION = 1

REVISION_SCHEMA = """
CREATE TABLE catalog_state(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL);
INSERT INTO catalog_state VALUES (1,1);
CREATE INDEX cat_gallery_order ON cat_photos(cat_id,status,reviewed_at DESC,photo_id DESC);
"""

def require_schema():
    with database() as db:
        row = db.execute("SELECT MAX(version) FROM schema_migrations").fetchone()
        if row[0] != VERSION:
            raise RuntimeError("Run migrate.py before starting NYNU")

def migrate():
    with database() as db:
        # Keep all DDL and backfills in a single transaction. executescript
        # only opens it here; later statements use execute so it stays open.
        db.executescript("BEGIN IMMEDIATE;\n" + SCHEMA + """
        CREATE TABLE IF NOT EXISTS schema_migrations(
            version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL
        );
        """)
        version = db.execute("SELECT COALESCE(MAX(version),0) FROM schema_migrations").fetchone()[0]
        if version > VERSION:
            raise RuntimeError("Database schema is newer than this release")
        if version == VERSION:
            return
        for table, column, declaration in (
            ("cat_photos", "preview_path", "TEXT"),
            ("cats", "cover_path", "TEXT"),
            ("devices", "last_seen_epoch", "INTEGER"),
            ("suggestions", "device_hash", "TEXT"),
            ("suggestions", "status", "TEXT NOT NULL DEFAULT 'pending'"),
            ("cat_photos", "thumb_revision", "TEXT NOT NULL DEFAULT ''"),
            ("cat_photos", "browse_revision", "TEXT NOT NULL DEFAULT ''"),
            ("cats", "cover_revision", "TEXT NOT NULL DEFAULT ''"),
            ("cats", "gallery_revision", "INTEGER NOT NULL DEFAULT 1"),
        ):
            if column not in {row[1] for row in db.execute(f"PRAGMA table_info({table})")}:
                db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {declaration}")
        db.execute("UPDATE devices SET last_seen_epoch=CAST(strftime('%s', last_seen) AS INTEGER)")
        for statement in REVISION_SCHEMA.strip().split(";"):
            if statement.strip():
                db.execute(statement)
        for table, columns in (
            ("cats", "name,status,cover_path,cover_revision"),
            ("cat_notes", "text"),
            ("cat_photos", "cat_id,status,reviewed_at,caption,thumb_revision,browse_revision"),
        ):
            for operation in ("INSERT", "UPDATE", "DELETE"):
                event = f"UPDATE OF {columns}" if operation == "UPDATE" else operation
                gallery = ""
                if table == "cat_photos":
                    ids = "new.cat_id,old.cat_id" if operation == "UPDATE" else (
                        "old.cat_id" if operation == "DELETE" else "new.cat_id")
                    gallery = f"UPDATE cats SET gallery_revision=gallery_revision+1 WHERE cat_id IN ({ids});"
                db.execute(f"""
                    CREATE TRIGGER {table}_revision_{operation.lower()} AFTER {event} ON {table}
                    BEGIN
                        {gallery}
                        UPDATE catalog_state SET revision=revision+1 WHERE id=1;
                    END
                """)
        db.execute("INSERT INTO schema_migrations VALUES (?,datetime('now'))", (VERSION,))

if __name__ == "__main__":
    migrate()
