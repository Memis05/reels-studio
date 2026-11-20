from alembic import op

revision = "0002_library"
down_revision = "0001_studio"


def upgrade():
    op.execute(
        "CREATE TABLE folders(id TEXT PRIMARY KEY,name TEXT NOT NULL,created REAL NOT NULL)"
    )
    op.execute(
        "ALTER TABLE projects ADD COLUMN folder TEXT REFERENCES folders(id) ON DELETE SET NULL"
    )
    op.execute("ALTER TABLE projects ADD COLUMN opened REAL")
