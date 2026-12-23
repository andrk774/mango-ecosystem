// Only Studio's bounded, uncompressed ZIP32 dialect. Never extract to a filesystem.
const Recovery07 = (() => {
  const str = JSON.stringify,
    enc = new TextEncoder(),
    dec = new TextDecoder("utf-8", { fatal: true });
  const ensure = (ok, msg = "ZIP · неверная структура") => {
    if (!ok) throw Error(msg);
  };
  async function digest(bytes) {
    ensure(
      globalThis.crypto?.subtle,
      "SHA-256 · откройте файл локально или через HTTPS",
    );
    return Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (v) => v.toString(16).padStart(2, "0"),
    ).join("");
  }
  function crc(bytes) {
    let v = -1;
    for (const x of bytes) {
      v ^= x;
      for (let i = 0; i < 8; i++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0);
    }
    return ~v >>> 0;
  }
  const empty = () => ({
    format: "mango-studio",
    version: 1,
    lab: {},
    fpv: {},
  });
  async function unpack(file, stage = () => {}) {
    stage(tr("Чтение файла", "Reading file"));
    ensure(file.size >= 22 && file.size <= 32e6, "ZIP ≤ 32 MB");
    const bytes = new Uint8Array(await file.arrayBuffer()),
      view = new DataView(bytes.buffer),
      u = (i) => view.getUint16(i, true),
      d = (i) => view.getUint32(i, true),
      end = bytes.length - 22;
    const count = u(end + 10),
      files = new Map(),
      bad = new Set(),
      docs = empty();
    let p = d(end + 16),
      local = 0;
    ensure(
      d(end) === 0x06054b50 &&
        !d(end + 4) &&
        !u(end + 20) &&
        p + d(end + 12) === end &&
        count === u(end + 8) &&
        count >= 2 &&
        count <= 4096,
    );
    stage(tr("Каталог и CRC32", "Directory and CRC32"));
    for (let i = 0; i < count; i++) {
      ensure(p + 46 <= end && d(p) === 0x02014b50 && d(p + 42) === local);
      const n = u(p + 28),
        size = d(p + 24),
        start = local + 30 + n;
      ensure(
        n <= 64 &&
          p + 46 + n <= end &&
          !d(p + 30) &&
          !u(p + 34) &&
          !d(p + 8) &&
          size === d(p + 20) &&
          start + size <= d(end + 16),
      );
      const path = dec.decode(bytes.subarray(p + 46, p + 46 + n));
      ensure(
        /^(workspace|SHA256|(custom|cases|fleet|gallery)\/[1-9]\d*)\.json$/.test(
          path,
        ) && !files.has(path),
        "ZIP · " + path,
      );
      const data = bytes.subarray(start, start + size);
      if (
        d(local) !== 0x04034b50 ||
        !bytes
          .subarray(p + 6, p + 32)
          .every((b, j) => bytes[local + 4 + j] === b) ||
        !bytes
          .subarray(p + 46, p + 46 + n)
          .every((b, j) => bytes[local + 30 + j] === b) ||
        crc(data) !== d(p + 16)
      )
        bad.add(path);
      files.set(path, data);
      local = start + size;
      p += 46 + n;
    }
    ensure(
      p === end &&
        local === d(end + 16) &&
        files.has("SHA256.json") &&
        !bad.has("SHA256.json"),
      "SHA256.json",
    );
    stage("SHA-256");
    let manifest;
    try {
      manifest = JSON.parse(dec.decode(files.get("SHA256.json")));
    } catch {
      throw Error("SHA256.json");
    }
    files.delete("SHA256.json");
    ensure(
      manifest && typeof manifest === "object" && !Array.isArray(manifest),
      "SHA256.json",
    );
    for (const path of Object.keys(manifest))
      if (!files.has(path)) bad.add(path);
    let full;
    for (const [path, data] of files) {
      if (bad.has(path)) continue;
      if (
        !Object.hasOwn(manifest, path) ||
        (await digest(data)) !== manifest[path]
      ) {
        bad.add(path);
        continue;
      }
      try {
        const v = JSON.parse(dec.decode(data));
        if (path === "workspace.json") {
          full = validBackup(v);
          continue;
        }
        const key = path.split("/")[0],
          area = key === "custom" ? "fpv" : "lab",
          one = empty();
        one[area][key] = [v];
        validBackup(one);
        (docs[area][key] ??= []).push(v);
      } catch {
        bad.add(path);
      }
    }
    if (!full) bad.add("workspace.json");
    // A valid manifest alone does not prove that its two representations agree.
    if (full) {
      const originals = new Map(
        Vault.docs(full).map(([k, d], i) => [
          k + "/" + (i + 1) + ".json",
          str(d),
        ]),
      );
      for (const [path, expected] of originals)
        if (
          !bad.has(path) &&
          (!files.has(path) || dec.decode(files.get(path)) !== expected)
        )
          bad.add(path);
      for (const path of files.keys())
        if (path !== "workspace.json" && !originals.has(path)) bad.add(path);
      if (bad.size) {
        docs.lab = {};
        docs.fpv = {};
        for (const [path, value] of originals)
          if (!bad.has(path)) {
            const key = path.split("/")[0];
            (docs[key === "custom" ? "fpv" : "lab"][key] ??= []).push(
              JSON.parse(value),
            );
          }
      }
    }
    stage(tr("Проверка профиля", "Checking profile"));
    return { backup: validBackup(bad.size ? docs : full), bad: [...bad] };
  }
  async function inspect(file, el, ticket) {
    const result = await Studio07.job("ZIP · CRC32 / SHA-256", (stage) =>
      unpack(file, stage),
    );
    if (!el.isConnected || ticket !== el.ticket) return;
    const { backup, bad } = result;
    el.innerHTML =
      '<strong id="integrity07"></strong><details><summary>Просмотр JSON · только чтение</summary><pre></pre></details><div></div>';
    qs("strong", el).textContent = bad.length
      ? "Повреждено или отсутствует · " +
        bad.join(", ") +
        ". Доступно отдельных документов · " +
        Vault.docs(backup).length
      : "✓ CRC32 + SHA-256";
    qs("pre", el).textContent = str(backup, null, 2);
    if (!bad.length || Vault.docs(backup).length)
      Vault.preview(str(backup), el.lastElementChild);
  }
  // Atomic named checkpoints and expiring same-browser transfers. The transaction
  // completes before success is displayed. Guest profiles never access this DB.
  async function shelf(op, name, value) {
    ensure(!guestStore, "Завершите гостевой сеанс");
    const owner = profile,
      db = await new Promise((ok, fail) => {
        const r = indexedDB.open("mango-studio-versions", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("copies");
        r.onsuccess = () => ok(r.result);
        r.onerror = () => fail(r.error);
      });
    try {
      ensure(!guestStore && profile === owner);
      return await new Promise((ok, fail) => {
        const tx = db.transaction("copies", "readwrite"),
          store = tx.objectStore("copies"),
          prefix = encodeURIComponent(owner) + "/",
          key = op === "take" || op === "share" ? "@" + name : prefix + name;
        let result;
        tx.oncomplete = () => ok(result);
        tx.onabort = () => fail(tx.error || Error("Хранилище"));
        if (op === "list") {
          store.getAllKeys().onsuccess = (e) => {
            result = e.target.result
              .filter((x) => x.startsWith(prefix))
              .map((x) => x.slice(prefix.length));
          };
          const expired = store.openCursor(IDBKeyRange.bound("@", "@\uffff"));
          expired.onsuccess = () => {
            const c = expired.result;
            if (c) {
              if (c.value.until < Date.now()) c.delete();
              c.continue();
            }
          };
        } else if (op === "save" || op === "share")
          store.add(
            {
              until: op === "share" ? Date.now() + 300000 : Infinity,
              data: str(validBackup(value)),
            },
            key,
          );
        else if (op === "remove") store.delete(key);
        else
          store.get(key).onsuccess = (e) => {
            const v = e.target.result;
            if (v?.until > Date.now()) result = v.data;
            if (op === "take") store.delete(key);
          };
      });
    } finally {
      db.close();
    }
  }
  const clean = (b) => JSON.parse(str(b));
  const fingerprint = (b) => {
    const sorted = (area) =>
      Object.keys(area)
        .sort()
        .map((k) => [k, area[k]]);
    return digest(
      enc.encode(str([sorted(b.lab), sorted(b.fpv), b.quick ?? null])),
    );
  };
  async function delta(before, after) {
    const changes = { lab: {}, fpv: {} };
    for (const area of ["lab", "fpv"]) {
      const a = before[area],
        b = after[area];
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
        if (str(a[k]) !== str(b[k]))
          changes[area][k] = Object.hasOwn(b, k) ? [b[k]] : [];
    }
    return {
      format: "studio-delta-1",
      parent: await fingerprint(before),
      target: await fingerprint(after),
      changes,
      quick: after.quick,
    };
  }
  async function apply(base, d) {
    ensure(
      d.format === "studio-delta-1" && d.parent === (await fingerprint(base)),
      "Дополнение от другой копии или нарушена последовательность",
    );
    const next = clean(base);
    for (const area of ["lab", "fpv"])
      for (const [k, v] of Object.entries(d.changes[area])) {
        ensure(
          !["__proto__", "constructor", "prototype"].includes(k) &&
            Array.isArray(v) &&
            v.length <= 1,
        );
        if (v.length) next[area][k] = v[0];
        else delete next[area][k];
      }
    next.quick = d.quick;
    ensure(
      d.target === (await fingerprint(validBackup(next))),
      "Дополнение повреждено",
    );
    return next;
  }
  function rebuild() {
    const entries = Catalog.entries(),
      old = get("catalog", {}),
      data = {};
    for (const e of entries)
      data[e.uuid] = {
        at: Date.now(),
        ...Object.fromEntries(
          Object.entries(e.info).filter(
            ([, v]) => typeof v === "string" || Number.isFinite(v),
          ),
        ),
      };
    const orphans = Object.keys(old).filter((k) => !Object.hasOwn(data, k));
    ensure(save("catalog", data), "Недостаточно места");
    return (
      "Документов · " +
      entries.length +
      " · без привязки · " +
      (orphans.join(", ") || "0")
    );
  }
  // Keep all references and the shared images in a *single* atomic storage value.
  // The interchange format remains the original array, including on older readers.
  function compact(rows) {
    if (!Array.isArray(rows)) return rows;
    const unique = new Map(),
      photos = [];
    const notes = rows.map((r) => {
      if (!r.photo) return r;
      if (!unique.has(r.photo)) {
        unique.set(r.photo, photos.length);
        photos.push(r.photo);
      }
      return { ...r, photo: unique.get(r.photo) };
    });
    const next = { format: "journal-1", photos, notes };
    return str(next).length < str(rows).length ? next : rows;
  }
  function expand(x) {
    if (x?.format !== "journal-1") return x;
    if (!Array.isArray(x.notes) || !Array.isArray(x.photos)) return [];
    return x.notes.map((n) => ({
      ...n,
      photo: Number.isInteger(n.photo) ? (x.photos[n.photo] ?? "") : "",
    }));
  }
  function settings() {
    if (guestStore) return;
    qs("main .hub").insertAdjacentHTML(
      "beforeend",
      `<section class="cardBox studio07"><h2>Копии и обмен</h2>
 <p>Восстановить ZIP можно в разделе «Профиль». Точки остаются в этом браузере. При импорте создаётся новый профиль.</p>
 <div class="wrap"><input id="markName" maxlength="48" placeholder="До замены платы">${button("markSave", "Запомнить")}<select aria-label="Точка" id="markList"></select>${button("markOpen", "Просмотр")}${button("markDelete", "Удалить точку")}${button("catalogFix", "Пересобрать каталог")}${button("unique07", "Объединить фото журнала")}</div>
 <details><summary>Дополнения к полной копии</summary><p>Выберите исходную копию JSON и дополнения в порядке создания. Для следующего дополнения укажите всю предыдущую цепочку.</p><input type=file multiple accept=".json" id="chain07">${button("delta07", "Скачать изменения")}${button("merge07", "Собрать копию")}</details>
 <details><summary>Передать профиль между вкладками этого браузера</summary><p>Код открывает всю копию профиля один раз в течение пяти минут, включая заметки и записи. Используйте только на своём устройстве.</p>${button("share07", "Создать код")}<input id="code07" placeholder="Код" maxlength="24">${button("take07", "Получить")}</details>
 <p id="markStatus" role=status></p><div id="markPreview"></div></section>`,
    );
    const list = qs("#markList"),
      status = qs("#markStatus"),
      preview = qs("#markPreview");
    const reload = async () => {
      const names = await shelf("list");
      list.replaceChildren(...names.map((n) => new Option(n, n)));
    };
    const handle = (id, fn) =>
      bind("#" + id, async () => {
        status.textContent = "…";
        preview.replaceChildren();
        try {
          const m = await fn();
          status.textContent = m || "✓";
        } catch (e) {
          status.textContent = e.message;
        }
      });
    reload().catch((e) => (status.textContent = e.message));
    handle("markSave", async () => {
      const name = qs("#markName").value.trim();
      ensure(name, "Задайте название");
      await shelf("save", name, backupData());
      await reload();
      list.value = name;
    });
    handle("markOpen", async () => {
      const item = await shelf("read", list.value);
      ensure(item, "Выберите точку");
      if (preview.isConnected) Vault.preview(item, preview);
    });
    handle("markDelete", async () => {
      if (list.value && confirm("Удалить «" + list.value + "»?")) {
        await shelf("remove", list.value);
        await reload();
      }
    });
    handle("catalogFix", rebuild);
    handle("unique07", () => {
      const rows = get("journal06", []),
        packed = compact(rows);
      const saved =
        enc.encode(str(rows)).length - enc.encode(str(packed)).length;
      ensure(save("journal06", rows), "Недостаточно места");
      return "Экономия относительно полного набора · " + saved + " B";
    });
    handle("share07", async () => {
      const key = Array.from(crypto.getRandomValues(new Uint8Array(8)), (v) =>
        v.toString(16).padStart(2, "0"),
      ).join("");
      await shelf("share", key, backupData());
      if (status.isConnected) qs("#code07").value = key;
    });
    handle("take07", async () => {
      const item = await shelf("take", qs("#code07").value.trim());
      ensure(item, "Код недействителен или уже использован");
      if (preview.isConnected) Vault.preview(item, preview);
    });
    async function chain() {
      const files = Array.from(qs("#chain07").files);
      ensure(
        files.length && files.reduce((a, b) => a + b.size, 0) <= 32e6,
        "Выберите JSON · всего до 32 MB",
      );
      let data = validBackup(JSON.parse(await files[0].text()));
      for (const f of files.slice(1))
        data = await apply(data, JSON.parse(await f.text()));
      return data;
    }
    handle("delta07", async () => {
      const now = clean(backupData());
      download(
        "Studio-delta-" + Date.now() + ".json",
        str(await delta(await chain(), now)),
      );
    });
    handle("merge07", async () => {
      const data = await chain();
      if (preview.isConnected) Vault.preview(str(data), preview);
    });
  }
  return {
    compact,
    expand,
    settings,
    unpack,
    inspect,
    delta,
    apply,
    shelf,
    rebuild,
  };
})();
