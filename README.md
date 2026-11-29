# Комиксы

Читалка комиксов для iPhone. Библиотека и прогресс чтения хранятся на устройстве в IndexedDB.

Нажмите «+», чтобы выбрать CBZ или ZIP из «Файлов» либо изображения из «Фото». Каждый ZIP-архив создаёт отдельный комикс. Изображения из одного выбора объединяются в комикс и сортируются по именам файлов. Для импорта CBR (RAR) сначала сконвертируйте его в CBZ. Обложку можно удерживать, чтобы открыть меню удаления.

Лимит на один архив — 256 МБ для файла и для суммарного размера страниц после распаковки.

## Локальный запуск

С Node.js 24 выполните:

```sh
npm ci
npm run dev
```

Откройте `http://localhost:5173/obelisk-comics/`. Для проверки офлайн-запуска соберите приложение командой `npm run build`, запустите `npm start` и откройте `http://localhost:4173/obelisk-comics/` онлайн хотя бы один раз.

## Публикация на GitHub Pages

В настройках репозитория откройте **Settings → Pages** и установите **Source → GitHub Actions**. Workflow запускается при пуше в `main`. Его также можно запустить вручную во вкладке **Actions**.

Репозиторий проекта — [obelisk-labs/obelisk-comics](https://github.com/obelisk-labs/obelisk-comics). Адрес приложения — [obelisk-labs.github.io/obelisk-comics/](https://obelisk-labs.github.io/obelisk-comics/).

## Аккаунты Supabase

Аккаунт необязателен. Без настроек Supabase раздел «Аккаунт» скрыт. Комиксы и прогресс хранятся на устройстве, в том числе после выхода из аккаунта.

1. В Supabase откройте **Authentication → Sign In / Providers → Email**. Включите **Email**, регистрацию новых пользователей и **Confirm email**. Установите минимальную длину пароля 8 символов и длину email OTP 6 цифр. [Настройки Auth по email](https://supabase.com/docs/guides/auth/passwords)
2. В **Authentication → Email Templates** измените письма **Confirm sign up** и **Reset password**. В каждом оставьте код `{{ .Token }}` и уберите ссылки, включая `{{ .ConfirmationURL }}`. Тело письма может выглядеть так. [Шаблоны писем Supabase](https://supabase.com/docs/guides/auth/auth-email-templates)

   ```html
   <p>Введите этот код в приложении «Комиксы».</p>
   <p><strong>{{ .Token }}</strong></p>
   ```

3. Для доставки писем за пределы команды проекта подключите свой SMTP в разделе **Authentication**. Встроенная отправка доступна только членам команды проекта. [Настройка SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
4. Скопируйте `.env.example` в `.env`. Укажите URL проекта в `VITE_SUPABASE_URL`, а публичный ключ `anon` или `publishable` в `VITE_SUPABASE_ANON_KEY`. Эти значения попадают в браузер. [Ключи проекта Supabase](https://supabase.com/docs/guides/api/api-keys)
5. Для GitHub Pages добавьте обе переменные с теми же именами в **Settings → Secrets and variables → Actions → Repository secrets** и запустите workflow заново. Для локальной разработки перезапустите Vite после изменения `.env`.

## Установка на iPhone

1. Откройте [«Комиксы»](https://obelisk-labs.github.io/obelisk-comics/) в Safari на iPhone.
2. Нажмите «Поделиться». В компактном режиме вкладок сначала откройте меню страницы.
3. Выберите «На экран „Домой“». Если пункта нет, добавьте его через «Редактировать действия» внизу списка.
4. Включите «Открыть как веб-приложение», если этот переключатель есть, и нажмите «Добавить».
5. Запускайте «Комиксы» с экрана «Домой».

[Инструкция Apple для Safari на iPhone](https://support.apple.com/ru-ru/guide/iphone/iphea86e5236/ios)
