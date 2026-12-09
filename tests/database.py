"""Run Ghosted's migrations and permission tests in a disposable local Postgres."""
from pathlib import Path
from subprocess import DEVNULL, run
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
AUTH_FIXTURE = """
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to authenticated;
create publication supabase_realtime;
"""

with TemporaryDirectory(prefix='ghosted-pg-', dir='/tmp') as tmp:
    data = str(Path(tmp) / 'data')
    run(['initdb', '-A', 'trust', '-D', data], stdout=DEVNULL, check=True)
    run([
        'pg_ctl', '-D', data, '-l', str(Path(tmp) / 'postgres.log'),
        '-o', f"-h '' -k {tmp} -c wal_level=logical", 'start', '-w',
    ], stdout=DEVNULL, check=True)
    try:
        psql = ['psql', '-X', '-q', '-h', tmp, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1']
        run(psql, input=AUTH_FIXTURE, text=True, check=True)
        for migration in sorted((ROOT / 'supabase' / 'migrations').glob('*.sql')):
            run([*psql, '-f', migration], check=True)
        run([*psql, '-f', ROOT / 'tests' / 'permissions.sql'], stdout=DEVNULL, check=True)
        print('PostgreSQL: Migrationen, Zugriff, Einladungen und Punkte erfolgreich geprüft.')
    finally:
        run(['pg_ctl', '-D', data, 'stop', '-m', 'fast', '-w'], stdout=DEVNULL, check=True)
