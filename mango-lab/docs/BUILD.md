# Сборка и проверка · Mango Studio 0.6.0

## Исходники

- fpv — симулятор, сервер гонок и скетч таймера. Автономная страница и dist/race.cjs собираются через tools/fpv.cjs.
- `studio/hub.js` и `studio/main.js` отвечают за общее меню и переходы. `studio/profile.js` связывает данные редактора и FPV в пределах профиля. `tools/studio.py` встраивает готовую страницу FPV и скетчи устройств в Mango-Studio.html. Симулятор загружается во вложенном окне при входе в FPV. При выходе окно освобождается.
- `dist/index.html` и `dist/sw.js` поддерживают установку и автономную работу. `tools/serve.cjs` запускает локальную сборку, помощника и гонки в одном процессе. Для использования прежних адресов оставлены Mango-Lab.html и Mango-FPV.html.
- flow — генератор и два эталонных скетча. Graph отвечает за Flow 2, compiler за совместимый с предыдущей версией Quick.
- retro — игра для ESP-IDF. Один и тот же orbit.c отвечает за игру, растеризацию и браузер.
- robot, rc, kvm — готовые каталоги для Arduino IDE. В common лежат общие исходники драйвера и панели. tools/boards.py обновляет копии в скетчах.
- mqtt — сервер, панель, программный клиент и пример для ESP32.
- tests — автономные тесты. Манипуляции с рабочими репозиториями, серверами и устройствами не требуются.

## Воспроизведение

Команды запускаются из корня проекта в Bash. Для сборки автономной страницы нужны Python 3.12 и npm ci из lock-файла. Для пересборки игрового модуля установите Zig 0.13.0. Использован Node.js 24. Для сборки Guide-RU.html нужны markdown-it-py 4.x и tools/manual.py.

```sh
node tools/examples.cjs
python3 tools/boards.py
sh tools/wasm.sh
npm ci --ignore-scripts
npm run build
```

Для ESP32 установите Arduino CLI 1.3.1 и добавьте официальный индекс Espressif в настройки менеджера плат. В качестве альтернативы можно открыть каталог каждого скетча в Arduino IDE. Целевые профили закреплены в tools/arduino.sh. Пример lamp собирается только после локального создания Local.h.

```sh
arduino-cli core install esp32:esp32@3.0.7 --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli lib install PubSubClient@2.8
for target in flow flow-s3 robot rc kvm gate; do bash tools/arduino.sh "$target"; done
cp -n mqtt/examples/MangoLamp/Local.example.h mqtt/examples/MangoLamp/Local.h
bash tools/arduino.sh lamp
```

Для ESP32-P4 используйте ESP-IDF 5.5.3 и окружение esp32p4. Два независимых каталога и sdkconfig нужны из-за несовместимости ревизий.

```sh
cd retro
idf.py -B build-1 -DIDF_TARGET=esp32p4 -DSDKCONFIG="$PWD/build-1.config" -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;rev1.defaults" build
idf.py -B build-31 -DIDF_TARGET=esp32p4 -DSDKCONFIG="$PWD/build-31.config" -DSDKCONFIG_DEFAULTS="sdkconfig.defaults" build
cd ..
```

Инструкции для сервера приведены в mqtt/README.md. Код Go использует go.mod и go.sum, тестовый Python-клиент — paho-mqtt 2.1.0.

## Проверки

Соберите проект, запустите `npm start` и в другом терминале выполните следующие команды.

```sh
python3 -m pip install -r tests/requirements.txt
python3 tests/unified.py
python3 tests/lifecycle.py
python3 tests/hub.py
```

Сценарий `unified.py` проверяет переходы, профили, автономный запуск, PWA и сетевое лобби. По умолчанию Chromium получает автономный HTML локально через Playwright. На машине с разрешённым доступом к файлам задайте `CHECK_FILE_PROTOCOL=1` для прямого запуска. Сценарий `lifecycle.py` проверяет переключение профилей, импорт файлов, маршруты робота, имитатор USB, сохранения Retro, помощник и отказ записи в ангаре. Сценарий `hub.py` проверяет размеры интерфейса, помощника, STL, библиотеку и имитацию последовательного порта. Для проверки компиляции обоих аксессуаров добавьте `BUILD_CHECK=1` перед командой запуска `tests/hub.py`. Сервер должен видеть Arduino CLI и библиотеки из [инструкции](DEVICES.md).

Воспроизведение проверок на Linux требует Chromium, Playwright для Python, g++, Node.js, OpenSSL, Go и Paho. Если Chromium уже установлен, тесты используют его. В ином случае установите его через `python -m playwright install chromium` в тестовой среде.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r tests/requirements.txt
npm test
python tests/stepper.py
g++ -std=c++17 -Wall -Werror -fsanitize=undefined tests/motion.cpp -o .venv/motion
.venv/motion
python tests/regressions.py
python tests/exam.py
python tests/studio.py
python tests/panels.py
(cd mqtt && go test -buildvcs=false ./... && go vet -buildvcs=false ./... && go build -buildvcs=false -o ../.venv/mango-mqtt .)
python tests/broker.py .venv/mango-mqtt
python tests/dashboard.py .venv/mango-mqtt
```

В версии 0.4 добавлены `npm run test:arena`, тесты заданий, ангара, редактора, устройств и сетевых сценариев. См. [порядок проверки](FPV-STATUS.md) и [сборку приложений](DEVICES.md). Скетчи таймера и телеметрии находятся в `fpv/timer`. Для сборки выполните `bash tools/arduino.sh gate` или `bash tools/arduino.sh telemetry`. Приложения Android и Windows собираются отдельно после основной сборки.

Для сетевой проверки Mango FPV запустите `npm run test:race`. Проверка поднимает временный сервер на 127.0.0.1:17891. Для проверки браузера в первом терминале запустите `node dist/race.cjs`, во втором выполните `python3 tests/fpv.py`. Для проверки мастерской сначала запустите `node tools/serve.cjs` и затем `python3 tests/workbench.py`.

### Результаты

В 0.4 повторно проверены сборка браузерных приложений, тесты Node.js, мастерская и симулятор в Chromium. Данные испытаний неизменённых модулей и их готовые образы перенесены из 0.2 и 0.3.

| Проверка | Результат |
|---|---|
| Mango FPV | Три автоматических полёта, зависание, проверка границ ворот и удара, два WebSocket-клиента и два окна Chromium, импорт маршрута, запись, повтор, управление и CSV с имитацией USB. Mango Gate скомпилирован для ESP32 DevKit |
| Компиляция | В 0.2 собраны семь профилей Flow, Robot, RC, KVM, пример MangoLamp OTA и OLED. Образы Quick и Retro из 0.1 перенесены без изменений |
| Flow и Retro | Входы и логика, запрет конфликтов GPIO, отклонение ошибочных параметров, игровая пауза, проигрыш и перезапуск проверены в Node.js |
| Chromium | Основные разделы на ширинах 320, 390, 768, 980 и 1366 пикселей, экспорт, симуляция и управление |
| Robot и RC | Тесты логики на C++ с имитацией времени и входов. Проверены остановка, отключение, лимит движения и переход счётчика через ноль |
| Локальные панели устройств | Обработка имитированных JPEG, удержание и отпускание стрелки, отдельные события клавиатуры и мыши проверены в Chromium |
| MQTT | Локальные клиенты TCP и TLS, разделение тем, запрет чужого Client ID, сохранённые сообщения после рестарта, управление клиентом через веб-панель |
| Выпуск | Собраны серверы Linux x64, Windows x64 и macOS ARM64. Запуск и проверка брокера выполнены на Linux x64 |

### До эксплуатации на устройстве

Фактическая запись flash, GPIO, PSRAM, радиосвязь, стабильность подключения камер, доставка HID-событий, скорость экрана, движение под нагрузкой и фактическое время остановки не проверялись. Для стенда используйте docs/HARDWARE.md. Перед каждой проверкой запишите версию образа, модель и ревизию платы, питание и результат. Если при сбросе, потере сигнала или размыкании бампера привод остаётся включённым, отключите питание и прекратите испытание.

## Дополнительные проверки Flow 2

Тест `python3 tests/stepper.py` компилирует C++ из генератора Flow с имитацией функций Arduino. За 10 секунд модельного времени он проверяет число импульсов при 1, 67, 180 и 200 шагах/с, включая переход счётчика микросекунд через ноль. Допуск составляет один импульс. На плате проверьте реальную частоту на выводе STEP с помощью логического анализатора. Медленные датчики и дисплеи могут увеличить время цикла.

Пакет esp32 3.0.7 и PubSubClient 2.8 установите по инструкции выше. Для ESP8266 добавьте индекс https://arduino.esp8266.com/stable/package_esp8266com_index.json и установите esp8266:esp8266@3.1.2. Для Nano нужен arduino:avr@1.8.6. Из корня проекта выполните команды ниже. В Arduino CLI подтвердите установку зависимых библиотек.

~~~sh
arduino-cli lib install "Adafruit BME280 Library@2.2.4" "DHT sensor library@1.4.6" "Adafruit SSD1306@2.5.13" "Adafruit NeoPixel@1.12.3" "Adafruit FT6206 Library@1.1.0" "Adafruit ST7735 and ST7789 Library@1.10.4" "Servo@1.2.2"
node tools/matrix.cjs
node tools/serve.cjs
~~~

В отдельном терминале из корневого каталога активируйте среду с tests/requirements.txt и запустите следующие проверки.

~~~sh
BUILD_CHECK=1 python tests/workbench.py out/screens
python tests/release.py
~~~

Если листинг для обновления лампы собран с тестовыми настройками, передайте tests/release.py путь к MangoLamp.ino.bin для теста упаковщика. Понадобится OpenSSL. Для проверки отсутствующего ключа запускайте локальный сервер без GEMINI_API_KEY и тест с CHECK_NO_GEMINI=1.
