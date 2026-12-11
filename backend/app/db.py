import os
from sqlalchemy import inspect, text
from sqlmodel import SQLModel, create_engine

from sqlalchemy.pool import NullPool

# A hosted Postgres (Neon via the Vercel dashboard sets POSTGRES_URL / DATABASE_URL) keeps
# plan-together sessions shared between requests. Without one, SQLite is used: fine locally,
# but on serverless hosts each request may get its own copy under /tmp.
_url = os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL") or ""
if _url.startswith(("postgres://", "postgresql://")):
    DATABASE_URL = "postgresql+psycopg://" + _url.split("://", 1)[1]
    # Serverless functions come and go, so don't hold a pool of idle connections.
    engine = create_engine(DATABASE_URL, poolclass=NullPool, pool_pre_ping=True)
else:
    # Vercel (and other serverless hosts) only allow writes under /tmp.
    DB_PATH = os.getenv("DB_PATH") or ("/tmp/datepilot.db" if os.getenv("VERCEL") else "datepilot.db")
    DATABASE_URL = f"sqlite:///{DB_PATH}"
    engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})

USING_POSTGRES = DATABASE_URL.startswith("postgresql")


def create_db_and_tables():
    SQLModel.metadata.create_all(engine)
    # create_all does not add columns to an existing SQLite table. Keep older
    # hackathon sessions readable while adding Tamil Nadu city selection.
    if "sessions" in inspect(engine).get_table_names():
        columns = {column["name"] for column in inspect(engine).get_columns("sessions")}
        added = {
            "city": "VARCHAR NOT NULL DEFAULT 'Chennai'",
            # Sessions made before solo planning were all partner sessions.
            "mode": "VARCHAR NOT NULL DEFAULT 'together'",
        }
        with engine.begin() as connection:
            for name, definition in added.items():
                if name not in columns:
                    connection.execute(text(f"ALTER TABLE sessions ADD COLUMN {name} {definition}"))
