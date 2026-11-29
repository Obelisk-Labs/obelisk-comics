---
version: alpha
name: Комиксы
description: Личная библиотека комиксов для iPhone
colors:
  background: '#101014'
  surface: '#1A1A21'
  surface-raised: '#1D1D24'
  text: '#F2F2F5'
  muted: '#9A9AA6'
  primary: '#FF6B3D'
typography:
  heading:
    fontFamily: 'Unbounded, system-ui, sans-serif'
    fontWeight: 700
  body:
    fontFamily: 'Inter, system-ui, sans-serif'
rounded:
  card: '20px'
  cover: '10px'
  pill: '18px'
spacing:
  page-max: '40rem'
  gutter: '16px'
components:
  library-header:
    textColor: '{colors.text}'
    typography: '{typography.heading}'
  icon-button:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.muted}'
    rounded: '{rounded.pill}'
  tab-current:
    backgroundColor: '{colors.surface-raised}'
    textColor: '{colors.primary}'
    rounded: '{rounded.pill}'
---

# Комиксы

Интерфейс личной читалки на русском языке. Целевой экран iPhone — 390×844. Диагональ оранжевой панели напоминает кадр комикса и связывает знак пустой библиотеки с иконкой приложения.

## Цвет и типографика

Палитра задана в `AGENTS.md`. Переменные из `src/styles.css` применяют её к фону, тексту и поверхностям. `--border` (`#2E2E38`) задаёт разделители, `--accent` (`primary`) выделяет текущий раздел. Заголовки набраны Unbounded 700, подписи и текст — Inter с локальной кириллицей. Поверхности различаются тоном и границами.

## Вёрстка и навигация

Таб-бар закреплён внизу с учётом безопасной зоны iOS. Заголовок и контент учитывают вырезы экрана. Кнопки-иконки имеют доступные подписи и область касания от 44×44 px. Каждая вкладка подписана, текущий раздел получает `aria-current="page"`, а ещё недоступные действия используют `disabled`. Иконки в интерфейсе — inline SVG.

Обложки формата 2:3 образуют сетку из трёх колонок. Акцент выделяет текущий фильтр, прогресс чтения и кнопку импорта. Карточка «Продолжить» показывает последний открытый комикс. Меню обложки доступно долгим нажатием и кнопкой действий. Удаление требует подтверждения.
