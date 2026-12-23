import { panel, close, escape, $, download } from "./ui.mjs";
import { validateTrack } from "./course.mjs";

const endpoint = "/tracks.json";
async function request(path = "", options = {}) {
  const response = await fetch(endpoint + path, {
    ...options,
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok)
    throw Error(
      response.status === 413
        ? "Карта больше 512 КиБ"
        : response.status === 422
          ? "Трасса перекрыта или повреждена"
          : "Карта или сервер недоступны",
    );
  return response.json();
}
export function library(tracks, selected, choose, save) {
  const chosen = tracks[selected],
    server = !!window.mangoRace;
  const label = (t) => `${escape(t.name)} · ${t.points.length} шт.`;
  panel(
    "Карты",
    `<p>Выбрана «${escape(chosen.name)}»</p>
 <div class="rack"><button data-act="edit">Редактор</button><button id="copyMap">Скачать JSON</button></div>
 <h3>Старый трамвайный парк</h3><small>Занятия в депо · облегчённая графика · отдельные рекорды</small><div class="rack"><button data-act="tramShort">Короткий · 4 ворота</button><button data-act="tramLong">Длинный · 11 ворот</button></div>
 <div class="tiny">На устройстве · ворота</div>${tracks.map((t, i) => `<button class="choice" data-pick="${i}"><span>${i === selected ? "✓" : i + 1}</span><span>${label(t)}</span></button>`).join("")}
 <div class="tiny">На сервере</div>
 ${server ? '<p>Доступны всем на этом сервере до перезапуска. Хранятся последние 16 карт. Сетевая гонка использует только штатные трассы.</p><button id="publishMap">Поделиться выбранной картой</button><p id="feedback"></p><div id="shared"></div>' : "<p>Для обмена в локальной сети откройте игру через сервер гонок. В автономной версии можно передать файл JSON.</p>"}`,
  );
  $("#copyMap").onclick = () =>
    download("Mango-Track.json", JSON.stringify(chosen));
  for (const el of document.querySelectorAll("[data-pick]"))
    el.onclick = () => {
      close();
      choose(+el.dataset.pick);
    };
  if (!server) return;
  const target = $("#shared"),
    feedback = $("#feedback"),
    publish = $("#publishMap");
  async function refresh() {
    const list = await request();
    if (!target.isConnected) return;
    target.replaceChildren();
    if (!list.length) target.textContent = "Пока нет общих карт";
    for (const { id, name, count } of list) {
      const button = document.createElement("button");
      button.className = "choice";
      button.textContent = `Сохранить · ${name} (${count})`;
      button.onclick = async () => {
        button.disabled = true;
        try {
          const track = validateTrack(
            await request("?id=" + encodeURIComponent(id)),
          );
          if (!button.isConnected) return;
          const i = tracks.findIndex(
            (t) => JSON.stringify(t) === JSON.stringify(track),
          );
          if (i >= 0) {
            close();
            choose(i);
          } else if (!save(track))
            feedback.textContent = "Не хватает места для сохранения";
        } catch (e) {
          feedback.textContent = e.message;
        } finally {
          button.disabled = false;
        }
      };
      target.append(button);
    }
  }
  publish.onclick = async () => {
    publish.disabled = true;
    try {
      await request("", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(chosen),
      });
      feedback.textContent = "Карта доступна игрокам этого сервера";
      await refresh();
    } catch (e) {
      feedback.textContent = e.message;
    } finally {
      publish.disabled = false;
    }
  };
  refresh().catch(() => (feedback.textContent = "Нет связи с сервером"));
}
