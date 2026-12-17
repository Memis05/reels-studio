from alembic import op

revision = "0003_catalog"
down_revision = "0002_library"


def upgrade():
    # Shared library of intros, outros, overlay images and fonts, reusable in every project.
    op.execute(
        "CREATE TABLE catalog(id TEXT PRIMARY KEY,kind TEXT NOT NULL,name TEXT NOT NULL,"
        "body TEXT NOT NULL,created REAL NOT NULL)"
    )
