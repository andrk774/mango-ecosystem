# Сторонние компоненты

Mango Docs — собственная оболочка и интеграция с CloudBox. Офисный движок не разработан с нуля в рамках этого проекта.

| Компонент | Роль | Источник и условия |
|---|---|---|
| CloudBox | Go backend, аккаунты, файлы, ACL, версии | Исходный код проекта пользователя, AGPL-3.0; `LICENSE` сохранён |
| ONLYOFFICE Docs Community 10.0.0 | Редакторы и совместная работа | [Версионная лицензия](https://github.com/ONLYOFFICE/DocumentServer/blob/v10.0.0/LICENSE): AGPLv3 и Additional Terms; брендинг и юридические уведомления сохраняются |
| PostgreSQL | Метаданные и транзакции | Официальный Docker-образ, закреплённый digest в Compose |
| Alpine Linux | Минимальный runtime приложения | Официальный образ, лицензии входящих компонентов сохраняются |
| python-docx, openpyxl, python-pptx, ReportLab | Генерация собственного синтетического тестового корпуса | Только QA-окружение `.venv-qa`; версии в `tests/corpus/requirements.lock.txt` |

Ограничения редакции ONLYOFFICE сверены по [Community FAQ](https://helpcenter.onlyoffice.com/docs/installation/community/faq) и [Developer FAQ](https://helpcenter.onlyoffice.com/docs/installation/developer/faq). Бесплатная Community не даёт white label и мобильное веб-редактирование; лимит одновременных подключений — 20. Это ограничения выбранного компонента, а не скрыто реализованные возможности Mango Docs.

Образ движка используется неизменённым; добавлены настройки запуска и серверная интеграция. Все собственные шаблоны/тестовые тексты/изображения корпуса сгенерированы для испытаний. Пользовательские документы в корпус не включались.

Перед распространением полного дистрибутива нужно сформировать комплект лицензий всех транзитивных зависимостей и ресурсов образов. Этот файл фиксирует основные компоненты; он не является полным аудитом каждого пакета ОС, шрифта и npm/Go-зависимости.

Официальные API-контракты, использованные при реализации:

- [Callback handler](https://api.onlyoffice.com/docs/docs-api/usage-api/callback-handler/)
- [JWT в заголовке](https://api.onlyoffice.com/docs/docs-api/additional-api/signature/request/token-in-header/)
- [JWT в теле](https://api.onlyoffice.com/docs/docs-api/additional-api/signature/request/token-in-body/)
- [Force save](https://api.onlyoffice.com/docs/docs-api/additional-api/command-service/forcesave/)
- [Drop: прекращение редактирования, но не просмотра](https://api.onlyoffice.com/docs/docs-api/additional-api/command-service/drop/)
- [Настройки сервера и фильтрации запросов](https://api.onlyoffice.com/docs/docs-api/get-started/configuration/server-config/)

Проверка контракта по документации и unit tests не заменяет запуск закреплённого контейнера. Совместимость его JWT, URL и proxy-prefix подлежит сквозной проверке.
