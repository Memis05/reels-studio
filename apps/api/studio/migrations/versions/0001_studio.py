from alembic import op

revision = "0001_studio"
down_revision = None


def upgrade():
    op.execute(
        "CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT NOT NULL,created REAL NOT NULL,media TEXT)"
    )
    op.execute(
        "CREATE TABLE entries(project TEXT REFERENCES projects(id) ON DELETE CASCADE, kind TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,created REAL NOT NULL,PRIMARY KEY(project,kind,id))"
    )
    op.execute(
        "CREATE TABLE jobs(id TEXT PRIMARY KEY,project TEXT REFERENCES projects(id) ON DELETE CASCADE,kind TEXT NOT NULL,args TEXT NOT NULL,status TEXT NOT NULL,created REAL NOT NULL,started REAL,ended REAL,progress REAL,log TEXT NOT NULL DEFAULT '',result TEXT)"
    )
    op.execute("CREATE INDEX jobs_status ON jobs(status,created)")
