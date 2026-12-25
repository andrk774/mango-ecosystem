"""Import only plain, bounded project files. Never extract a source archive onto the server."""

import io
import re
import zipfile
import stat
import unicodedata
import urllib.request
import urllib.error
from pathlib import PurePosixPath

MAX = 2 * 1024**2
LIMIT = 256 * 1024
COUNT = 300
SAMPLE = {
    "main.py": '''def greet(name: str) -> str:
    """Возвращает приветствие для участника проекта."""
    return f"Привет, {name}!"


if __name__ == "__main__":
    print(greet("Mango"))
''',
    "README.md": "# Первые шаги\n\nОткройте main.py и измените приветствие. Сохраните новую версию и выполните python main.py в терминале.\n",
    "settings.json": '{"language":"ru","mode":"local"}\n',
}


def path(s):
    parts = s.split("/")
    if (
        not s
        or len(s.encode()) > 240
        or len(parts) > 16
        or any(
            not part
            or part in (".", "..")
            or part != part.strip()
            or part.endswith(".")
            or len(part.encode()) > 140
            or part.lower()
            in (
                ".git",
                ".aws",
                ".ssh",
                ".gnupg",
                ".docker",
                ".kube",
                ".vscode",
                ".idea",
                ".devcontainer",
                ".npmrc",
                ".netrc",
                ".pypirc",
                "id_rsa",
                "id_ed25519",
                "__pycache__",
                "node_modules",
                "credentials",
                "credentials.json",
            )
            or (part.lower().startswith(".env") and part != ".env.example")
            or part.lower().endswith(
                (
                    ".key",
                    ".pem",
                    ".p12",
                    ".pfx",
                    ".code-workspace",
                    ".db",
                    ".sqlite",
                    ".sqlite3",
                    ".exe",
                    ".dll",
                    ".pyd",
                )
            )
            or re.search(r'[\\:*?"<>|]', part)
            or any(unicodedata.category(x).startswith("C") for x in part)
            or re.match(r"^(con|nul|prn|aux|com[1-9]|lpt[1-9])(\.|$)", part, re.I)
            for part in parts
        )
    ):
        raise ValueError("Недопустимый путь или закрытый файл")
    return s


def validate(files):
    if not 1 <= len(files) <= COUNT:
        raise ValueError("Нужно от 1 до 300 файлов")
    seen = set()
    dirs = set()
    size = 0
    for name, body in files.items():
        key = unicodedata.normalize("NFC", path(name)).casefold()
        parents = {str(p) for p in PurePosixPath(key).parents}
        if key in seen | dirs or parents & seen:
            raise ValueError("Конфликт путей")
        seen.add(key)
        dirs |= parents
        length = len(body.encode())
        size += length
        if "\x00" in body or length > LIMIT or size > MAX:
            raise ValueError("Только текст UTF-8 до 256 КиБ на файл, 2 МиБ на проект")
        if re.search(
            r"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|github_pat_\w{25,}|gh[pousr]_\w{32,}|sk-(?:ant-|proj-)[\w-]{20,}",
            body,
        ):
            raise ValueError("Обнаружен возможный ключ. Удалите секреты из копии.")


def unpack(raw, github=False):
    if len(raw) > 4 * 1024**2:
        raise ValueError("ZIP больше 4 МиБ")
    result = {}
    root = None
    total = 0
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            if len(z.infolist()) > 500:
                raise ValueError("Слишком много элементов")
            for e in z.infolist():
                if (
                    e.orig_filename != e.filename
                    or e.flag_bits & 1
                    or stat.S_IFMT(e.external_attr >> 16)
                    not in (0, stat.S_IFDIR, stat.S_IFREG)
                ):
                    raise ValueError("Ссылки, шифрование и спецфайлы запрещены")
                n = e.filename
                if github:
                    first, sep, n = n.partition("/")
                    if not sep or not first or root and root != first:
                        raise ValueError("Неверная структура GitHub")
                    root = first
                    if not n:
                        continue
                if e.is_dir():
                    path(n[:-1])
                    continue
                path(n)
                total += e.file_size
                if (
                    n in result
                    or total > MAX
                    or e.file_size > LIMIT
                    or e.compress_type not in (0, 8)
                ):
                    raise ValueError("Превышен лимит или дубликат")
                result[n] = z.read(e).decode("utf-8")
    except (
        zipfile.BadZipFile,
        RuntimeError,
        UnicodeError,
        NotImplementedError,
        EOFError,
    ) as exc:
        raise ValueError("Нужен ZIP с текстовыми файлами UTF-8") from exc
    validate(result)
    return result


def pack(files):
    validate(files)
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", compression=8) as z:
        for k, v in files.items():
            z.writestr(k, v.encode())
    return b.getvalue()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def github(repo, branch):
    if not re.fullmatch(
        "[a-zA-Z0-9][a-zA-Z0-9-]{0,38}/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}", repo
    ) or not re.fullmatch("[a-zA-Z0-9][a-zA-Z0-9_.-]{0,64}", branch):
        raise ValueError("Введите owner/repo и имя ветки")
    url = f"https://codeload.github.com/{repo}/zip/refs/heads/{branch}"
    try:
        with urllib.request.build_opener(NoRedirect()).open(url, timeout=25) as r:
            data = r.read(4194305)
    except OSError:
        raise ValueError("GitHub недоступен. Проверьте публичный репозиторий и ветку.")
    return unpack(data, True)
