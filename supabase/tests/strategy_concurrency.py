"""Test strategy publication and ledger posting in a disposable PostgreSQL instance."""
import argparse
import concurrent.futures
import subprocess
import time
import re
import uuid


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--psql", default="psql")
    parser.add_argument("--port", type=int)
    parser.add_argument("--container")
    parser.add_argument("--user", default="postgres")
    parser.add_argument("--database", default="postgres")
    args = parser.parse_args()
    command = [
        args.psql, "-X", "-w", "-A", "-t", "-h", "127.0.0.1",
        "-p", str(args.port), "-U", args.user, "-d", args.database,
        "-v", "ON_ERROR_STOP=1",
    ]
    if args.container:
        if not re.fullmatch(r"supabase_db_tradelab-test-[a-f0-9]{16}", args.container):
            parser.error("Expected an isolated TradeLab test container.")
        command = ["docker", "exec", "-i", args.container, "psql", "-X", "-w", "-A", "-t",
                   "-U", args.user, "-d", args.database, "-v", "ON_ERROR_STOP=1"]
    elif args.port is None:
        parser.error("--port is required without --container")
    owner = uuid.uuid4()
    strategy = uuid.uuid4()
    marker = f"tradelab-writer-{strategy.hex}"
    role = f"set role authenticated; select set_config('request.jwt.claim.sub', '{owner}', false);"

    def query(sql, *, check=True):
        return subprocess.run(command, input=sql, text=True, capture_output=True, check=check, timeout=20)

    def await_condition(sql):
        deadline = time.monotonic() + 4
        while time.monotonic() < deadline:
            if query(sql).stdout.strip() == "t":
                return
            time.sleep(0.05)
        raise AssertionError("Expected PostgreSQL session state was not observed")

    query(f"insert into auth.users (id) values ('{owner}');")
    try:
        query(f"{role} select public.save_strategy('{strategy}', 0, 'Initial', null, '[]');")
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            winner = pool.submit(query, f"""
                set application_name = '{marker}';
                {role}
                begin;
                select public.save_strategy('{strategy}', 1, 'First write', null, '[]');
                select pg_sleep(6);
                commit;
            """)
            await_condition(f"""
                select exists (select 1 from pg_stat_activity
                where application_name = '{marker}' and wait_event = 'PgSleep');
            """)
            loser = pool.submit(query, f"""
                set application_name = '{marker}-second';
                {role}
                select public.save_strategy('{strategy}', 1, 'Second write', null, '[]');
            """, check=False)
            await_condition(f"""
                select exists (select 1 from pg_stat_activity
                where application_name = '{marker}-second' and wait_event_type = 'Lock');
            """)
            winner.result()
            rejected = loser.result()
            assert rejected.returncode != 0 and "Strategy version changed" in rejected.stderr, rejected.stderr
        assertion = query(f"""
            select array_agg(name order by version) = array['Initial', 'First write']
            from public.strategy_versions where strategy_id = '{strategy}';
        """)
        assert assertion.stdout.strip() == "t", assertion.stdout
        print("Concurrent publication serialized. The stale writer was rejected and both snapshots survived.")

        if args.container:
            account = uuid.uuid4()
            request = uuid.uuid4()
            duplicate = uuid.uuid4()
            query(f"{role} select public.create_ledger_account('{account}', 'Race account', 'demo', '100', '5');")
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                withdrawal = pool.submit(query, f"""
                    set application_name = '{marker}';
                    {role}
                    begin;
                    select public.record_account_movement('{account}', '{request}', 'withdrawal', '80');
                    select pg_sleep(6);
                    commit;
                """)
                await_condition(f"""
                    select exists (select 1 from pg_stat_activity
                    where application_name = '{marker}' and wait_event = 'PgSleep');
                """)
                competitor = pool.submit(query, f"""
                    set application_name = '{marker}-second';
                    {role}
                    select public.record_account_movement('{account}', '{duplicate}', 'withdrawal', '80');
                """, check=False)
                await_condition(f"""
                    select exists (select 1 from pg_stat_activity a
                    join pg_stat_activity b on b.pid = any(pg_blocking_pids(a.pid))
                    where a.application_name = '{marker}-second' and b.application_name = '{marker}');
                """)
                withdrawal.result()
                rejected = competitor.result()
                assert rejected.returncode != 0 and "Insufficient funds for withdrawal" in rejected.stderr, rejected.stderr
            query(f"{role} select public.record_account_movement('{account}', '{request}', 'withdrawal', '80');")
            assertion = query(f"""
                select array_agg(balance_after order by sequence) = array[100.00,20.00]
                    and sum(amount) = a.current_balance
                from public.account_ledger l
                join public.trading_accounts a on (a.user_id, a.id) = (l.user_id, l.account_id)
                where a.id = '{account}' group by a.current_balance;
            """)
            assert assertion.stdout.strip() == "t", assertion.stdout
            print("Concurrent withdrawals serialized. PostgreSQL observed the competing lock, rejected the overdraft and preserved the ledger total.")
    finally:
        query(f"delete from auth.users where id = '{owner}';")


if __name__ == "__main__":
    main()
