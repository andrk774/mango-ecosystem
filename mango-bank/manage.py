import argparse
import getpass
import json
import os
import secrets
import sqlite3
import sys
from datetime import date, timedelta

import controls
import payments
import recovery
import store as s


def demo():
    members = [
        ("alex", "Алексей Ветров"),
        ("anna", "Анна Орлова"),
        ("max", "Максим Волков"),
        ("vera", "Вера Лесная"),
    ]
    with s.db() as c:
        if c.execute("SELECT 1 FROM users LIMIT 1").fetchone():
            raise ValueError("Демо доступно только в пустой базе")
    accounts = {}
    for login, label in members:
        accounts[login] = secrets.token_urlsafe(16)
        s.account(
            login, accounts[login], label=label, merchant=login == "alex", example=True
        )
    events = [
        ("Самокат", "Продукты", -146890),
        ("Яндекс Go", "Транспорт", -48200),
        ("Перевод от Анны", "Переводы", 500000),
        ("Кофейня «Зёрна»", "Кафе", -42000),
        ("Яндекс Плюс", "Подписки", -39900),
        ("Перекрёсток", "Продукты", -384820),
        ("Электричка", "Транспорт", -225000),
        ("Бистро «Сад»", "Кафе", -217550),
        ("Домашний интернет", "Подписки", -89000),
        ("Авиабилеты", "Транспорт", -162000),
        ("Пекарня", "Кафе", -32100),
        ("Рынок", "Продукты", -172870),
    ]
    with s.db(True) as c:
        c.execute(
            "UPDATE ledger SET day=date('now','start of month') WHERE name='alex'"
        )
        for i, (title, category, amount) in reversed(list(enumerate(events))):
            day = date.today() - timedelta(days=min(i, date.today().day - 1))
            c.execute(
                "INSERT INTO ledger(tx,name,amount,title,category,day) VALUES(?,'alex',?,?,?,?)",
                (s.token(), amount, title, category, day.isoformat()),
            )
    return accounts


def run():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="mode", required=True)
    sub.add_parser("demo")
    add = sub.add_parser("user")
    add.add_argument("name")
    add.add_argument("--label")
    add.add_argument("--merchant", action="store_true")
    opt = add.add_mutually_exclusive_group()
    opt.add_argument("--subject")
    opt.add_argument("--reset", action="store_true")
    store = sub.add_parser("backup")
    store.add_argument("filename")
    store.add_argument("--directory")
    restore = sub.add_parser("restore")
    restore.add_argument("filename")
    restore.add_argument("directory")
    sub.add_parser("drill-latest").add_argument("--directory", required=True)
    sub.add_parser("drill").add_argument("filename")
    sub.add_parser("health").add_argument("--directory")
    for action in ("grant", "revoke"):
        rights = sub.add_parser(action)
        rights.add_argument("name")
        rights.add_argument("role")
        rights.add_argument("scope", nargs="?", default="")
    approve = sub.add_parser("approve")
    approve.add_argument("name")
    approve.add_argument("gateway", choices=["yookassa", "tbank"])
    approve.add_argument("store")
    approve.add_argument("--contract", action="store_true", required=True)
    approve.add_argument("--receipts", action="store_true", required=True)
    vendor = sub.add_parser("vendor")
    vendor.add_argument("gateway", choices=["yookassa", "tbank"])
    vendor.add_argument("name")
    sub.add_parser("tick")
    args = parser.parse_args()
    if args.mode == "restore":
        print(json.dumps(recovery.restore(args.filename, args.directory)))
        return
    if (
        args.mode in ("backup", "drill", "drill-latest", "health")
        and not (s.HOME / "bank.db").is_file()
    ):
        raise ValueError("Нет рабочей базы")
    s.setup()
    if args.mode == "demo":
        for user, pwd in demo().items():
            print(user, pwd)
    elif args.mode == "backup":
        print(recovery.snapshot(args.filename, args.directory))
    elif args.mode == "drill-latest":
        print(json.dumps(recovery.latest(args.directory)))
    elif args.mode == "drill":
        print(json.dumps(recovery.drill(args.filename)))
    elif args.mode == "health":
        print(json.dumps(recovery.status(args.directory or s.HOME)))
    elif args.mode in ("grant", "revoke"):
        with s.db(True) as c:
            controls.change(c, args.name, args.role, args.scope, args.mode == "grant")
    elif args.mode == "approve":
        with s.db(True) as c:
            if not c.execute(
                """SELECT 1 FROM profiles p JOIN bills b ON b.name=p.name WHERE p.merchant=1 AND p.example=0 AND p.name=? AND b.mode='test' AND b.gateway=? AND b.status='paid'""",
                (args.name, args.gateway),
            ).fetchone():
                raise ValueError("Сначала завершите сверку оплаченного тестового счёта")
            if not args.store.strip():
                raise ValueError("Укажите рабочий магазин")
            c.execute(
                "INSERT OR REPLACE INTO approvals VALUES(?,?,?,?)",
                (args.name, args.gateway, args.store, s.now()),
            )
            controls.event(
                c,
                os.getenv("BANK_ADMIN", "local-admin"),
                "shop.approved." + args.gateway,
                args.name,
                "live",
            )
    elif args.mode == "vendor":
        with s.db(True) as c:
            if not controls.has(c, args.name, "ops"):
                raise ValueError("Назначьте сотрудника ops")
            c.execute(
                "INSERT INTO vendors(gateway,owner) VALUES(?,?) ON CONFLICT(gateway) DO UPDATE SET owner=excluded.owner",
                (args.gateway, args.name),
            )
            controls.event(
                c,
                os.getenv("BANK_ADMIN", "local-admin"),
                "vendor." + args.gateway,
                args.name,
            )
    elif args.mode == "tick":
        import settlement

        payments.validate_environment()
        settlement.tick()
    else:
        pwd = None
        if not args.subject:
            pwd = getpass.getpass("Пароль от 12 символов: ")
            if not pwd or pwd != getpass.getpass("Повторите: "):
                raise ValueError("Пароли не совпадают")
        s.account(
            args.name,
            pwd,
            reset=args.reset,
            subject=args.subject,
            label=args.label,
            merchant=args.merchant,
        )


if __name__ == "__main__":
    try:
        run()
    except (ValueError, sqlite3.DatabaseError, OSError) as exc:
        sys.exit(str(exc))
