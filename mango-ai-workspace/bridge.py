"""Copy between a trusted local tree and Workspace. Never write to an existing tree."""

from pathlib import Path
import argparse
import os
import sys
import subprocess

import files

SKIP = {
    ".git",
    ".hg",
    ".svn",
    ".venv",
    "venv",
    "node_modules",
    "__pycache__",
    ".ruff_cache",
    ".pytest_cache",
    ".vscode",
    ".idea",
    "dist",
    "build",
    ".mypy_cache",
    ".tox",
    ".cache",
}


def snapshot(folder):
    folder = Path(folder)
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("Укажите папку без символических ссылок")
    result = {}
    total = 0

    def visit(base):
        nonlocal total
        for item in sorted(base.iterdir()):
            if item.is_symlink():
                raise ValueError("Символические ссылки запрещены")
            if item.name.lower() in SKIP or (
                item.name.lower().startswith(".env") and item.name != ".env.example"
            ):
                continue
            name = files.path(item.relative_to(folder).as_posix())
            if item.is_dir():
                visit(item)
            elif item.is_file():
                if len(result) >= files.COUNT or item.stat().st_size > files.LIMIT:
                    raise ValueError("Слишком много данных")
                with item.open("rb") as src:
                    raw = src.read(files.LIMIT + 1)
                total += len(raw)
                if len(raw) > files.LIMIT or total > files.MAX:
                    raise ValueError("Превышен лимит")
                result[name] = raw.decode("utf-8")
            else:
                raise ValueError("Специальные файлы запрещены")

    visit(folder)
    files.validate(result)
    return result


def archive(path):
    with Path(path).open("rb") as f:
        return files.unpack(f.read(4194305))


def new_copy(zipfile, dest):
    data = archive(zipfile)
    root = Path(dest).absolute()
    root.mkdir(mode=0o700, exist_ok=False)
    for name, body in data.items():
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as f:
            f.write(body.encode())
    return root


def compare(before, after):
    for name in sorted(set(before) | set(after)):
        if name not in before:
            yield "+ " + name
        elif name not in after:
            yield "- " + name
        elif before[name] != after[name]:
            yield "~ " + name


def main():
    parser = argparse.ArgumentParser()
    choices = parser.add_subparsers(dest="mode", required=True)
    for name in ["pack", "diff"]:
        task = choices.add_parser(name)
        task.add_argument("folder", type=Path)
        task.add_argument("zip", type=Path)
    edit = choices.add_parser("open")
    edit.add_argument("zip", type=Path)
    edit.add_argument("folder", type=Path)
    edit.add_argument(
        "--ide", type=Path, help="Абсолютный путь к доверенной программе Mango IDE"
    )
    args = parser.parse_args()
    if args.mode == "pack":
        src = snapshot(args.folder)
        if args.zip.resolve().is_relative_to(args.folder.resolve()):
            raise ValueError("Сохраните архив вне исходной папки")
        with args.zip.open("xb") as f:
            f.write(files.pack(src))
        print(len(src), "файлов. Проверьте содержимое архива перед отправкой.")
    elif args.mode == "diff":
        print(
            "\n".join(compare(snapshot(args.folder), archive(args.zip)))
            or "Файлы совпадают"
        )
    else:
        if args.ide and not (
            args.ide.is_absolute()
            and args.ide.is_file()
            and os.access(args.ide, os.X_OK)
        ):
            raise ValueError("Проверьте путь к IDE")
        output = new_copy(args.zip, args.folder)
        print(output)
        if args.ide:
            subprocess.run([str(args.ide), "--new-window", str(output)], check=True)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        sys.exit(str(exc))
