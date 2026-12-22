# Компоненты и источники

Дистрибутив содержит самостоятельно разработанные приложения и собранные с библиотеками прошивки. Для доработки прошивок приложены исходники приложений и инструкции сборки. Лицензии сторонних компонентов сохраняются. Перед внешним распространением сборок проверьте также условия поставщика SDK и включённых библиотек.

- [Arduino-ESP32 3.0.7](https://github.com/espressif/arduino-esp32/tree/3.0.7), включая USB HID и WebServer. Arduino core распространяется по LGPL-2.1 или более поздней версии. Вы можете изменить библиотеку и пересобрать скетчи со своей копией. Включённые в SDK сторонние компоненты сохраняют свои условия.
- [ESP-IDF 5.5.3](https://github.com/espressif/esp-idf/tree/v5.5.3) и [esp32-camera](https://github.com/espressif/esp32-camera). Основная лицензия Apache-2.0. Драйвер камеры входит в SDK Arduino-ESP32.
- [PubSubClient 2.8](https://github.com/knolleary/pubsubclient/tree/v2.8) используется в примере лампы. На компьютере для проверки нужен [Eclipse Paho Python 2.1.0](https://github.com/eclipse-paho/paho.mqtt.python/tree/v2.1.0).
- MQTT использует Go 1.27.4, Mochi MQTT v2.7.9, Gorilla WebSocket, xid, bbolt и x/sys. Точные версии и хеши приведены в mqtt/go.mod и mqtt/go.sum. Тексты лицензий находятся в docs/licenses.
- Для экрана и кнопок P4 использованы сведения о разводке [Waveshare ESP32-P4-NANO](https://www.waveshare.com/wiki/ESP32-P4-NANO) и [описание платы в проекте proxymades](https://github.com/proxymades/esp32-p4-games/blob/80d848859/docs/hardware-plan.md). Игровое ядро написано для Mango Retro. Код Gwenesis и ROM не включены.
- [CLEX Flow](https://github.com/proxymades/clex-flow) и [CLEX MQTT](https://github.com/proxymades/clex-mqtt) послужили ориентирами функций. Форматы проектов и настройки серверов различаются. Импорт файлов .clex.json не поддерживается.

- В HTML встроены Three.js 0.180.0, Lucide 0.468.0 и esptool-js 0.7.1 с зависимостями atob-lite и pako. Версии закреплены в package-lock.json. Лицензии лежат в docs/licenses.
- В Mango FPV используются Three.js, Lucide, @dimforge/rapier3d-compat 0.21.0 (Apache-2.0), Manrope 5.3.2 из Fontsource (OFL-1.1), ws 8.23.4 (MIT) и qrcode-generator 2.0.4 (MIT, Kazuhiko Arase). Тексты лицензий прилагаются в docs/licenses. Данные высот и указание источников приведены в [описании Mango FPV](FPV.md).
- Для Windows и Android прилагается файл Mango-Devices-LICENSES.txt.
- Отдельная ссылка в карточке FPV открывает внешний сайт Hoarder Sam. Его исходники и ресурсы в состав комплекта не входят.
