# Калифорния 22 — запуск, диагностика и SEO

## 1. «Сервер перестал отвечать» — найти причину за 5 минут

Подключись к VPS по SSH и выполни по очереди:

```bash
# 1) Жив ли сам Node.js-сервер?
curl -I http://127.0.0.1:3000/
#   ответ "HTTP/1.1 200 OK"  -> Node работает, проблема в nginx/DNS (шаг 4)
#   "Connection refused"     -> Node не запущен или упал (шаг 2)

# 2) Почему упал Node — смотрим последние строки лога
sudo journalctl -u kalifornia22 -n 50 --no-pager      # если запускаешь через systemd
pm2 logs --lines 50                                   # если через pm2
# или запусти вручную и посмотри ошибку прямо в консоли:
cd /var/www/kalifornia22 && node server.js
```

Частые ошибки в логе и что делать:

| Текст ошибки | Причина | Решение |
|---|---|---|
| `Cannot find module './emailNotifier'` | файл называется `emailnotifier.js` (Linux различает регистр) | обновить код из этой ветки (файл переименован) |
| `Cannot find module 'express'` / `'compression'` | не установлены библиотеки | `npm install` |
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL не запущен | `sudo systemctl enable --now postgresql` |
| `password authentication failed` | неверный пароль БД в `.env` | проверить `PGUSER`/`PGPASSWORD` |
| `не заданы переменные окружения для подключения к PostgreSQL` | нет файла `.env` рядом с `server.js` | `cp .env.example .env` и заполнить |
| `EADDRINUSE :::3000` | порт занят старым процессом | `sudo fuser -k 3000/tcp`, затем перезапуск |
| `Killed` / `JavaScript heap out of memory` | на VPS кончилась память | `free -m`; добавить swap или взять тариф с ≥1 ГБ RAM |

```bash
# 3) Хватает ли места и памяти
df -h /        # диск заполнен на 100% -> PostgreSQL и Node перестают работать
free -m

# 4) nginx и сертификат
sudo nginx -t
sudo systemctl status nginx --no-pager
sudo tail -n 30 /var/log/nginx/error.log
#   "connect() failed (111: Connection refused) while connecting to upstream" -> Node не запущен (шаг 2)
sudo certbot certificates          # не истёк ли сертификат

# 5) Домен смотрит на правильный IP?
dig +short kalifornia22.ru         # должен совпадать с IP твоего VPS
```

Главное правило: **Node.js нельзя запускать просто командой `node server.js` в SSH-окне.**
Когда окно закрывается или сервер перезагружается, сайт умирает. Запускай через systemd (раздел 2).

## 2. Установка / обновление на VPS (Ubuntu)

```bash
cd /var/www/kalifornia22
git pull                                   # или залить файлы этой ветки
npm install --omit=dev
cp -n .env.example .env && nano .env       # заполнить пароли, SITE_URL, токены
node seed.js && node seed_shawarma.js      # ТОЛЬКО на новой пустой базе! seed.js очищает меню

# автозапуск и авто-перезапуск
sudo cp deploy/kalifornia22.service /etc/systemd/system/
sudo nano /etc/systemd/system/kalifornia22.service   # проверить WorkingDirectory и User
sudo systemctl daemon-reload
sudo systemctl enable --now kalifornia22
sudo systemctl enable postgresql

# nginx + HTTPS
sudo cp deploy/nginx-kalifornia22.conf /etc/nginx/sites-available/kalifornia22
sudo ln -sf /etc/nginx/sites-available/kalifornia22 /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo certbot --nginx -d kalifornia22.ru -d www.kalifornia22.ru
sudo nginx -t && sudo systemctl reload nginx
```

Если у тебя pm2 вместо systemd: `pm2 start server.js --name kalifornia22 && pm2 save && pm2 startup`.

Если после обновления что-то перестало грузиться (например, карта) —
поставь в `.env` `CSP_REPORT_ONLY=true`, перезапусти и посмотри ошибки в консоли браузера (F12).

## 3. Что закрыто из отчёта Vibe Scanner

| Замечание | Где исправлено |
|---|---|
| Content-Security-Policy | `server.js`, заголовок на всех ответах; inline `onerror` убраны из `app.js` |
| X-Frame-Options, HSTS, nosniff, Referrer-Policy, Permissions-Policy | `server.js` (HSTS отдаётся только по HTTPS) |
| Утечка версии сервера | `X-Powered-By` отключён; для nginx — `server_tokens off` в `deploy/nginx-kalifornia22.conf` |
| security.txt | `/.well-known/security.txt` (контакт — `SECURITY_CONTACT` в `.env`) |
| Политика конфиденциальности | `privacy.html` → `/privacy`, ссылки в футере, форме и баннере. **Заполни жёлтые поля (ИП, ИНН, e-mail)** |
| Согласие в формах | неотмеченный чекбокс в форме заказа + проверка на сервере |
| Cookie-баннер | «Принять / Отклонить»; Яндекс.Карта грузится только после «Принять» |
| OG-картинка | `img/og-image.jpg` 1200×630, абсолютный URL |
| Canonical | подставляется сервером на главной и страницах товаров |
| Скорость | WebP (119 МБ → 5 МБ), lazy-load, шрифты через `<link>` вместо `@import`, `defer` для app.js, gzip |

## 4. Что делается не в коде

**Почта (DNS у регистратора домена):**
- DMARC: после 1–2 недель отчётов поменять TXT-запись `_dmarc.kalifornia22.ru`
  с `p=none` на `v=DMARC1; p=quarantine; rua=mailto:твой@email` (позже — `p=reject`).
- DKIM: в панели почты (Яндекс 360 → Безопасность → Почтовые домены → DKIM-подпись)
  скопировать TXT-запись `mail._domainkey` и добавить её в DNS.

**152-ФЗ:**
- Подать уведомление об обработке ПДн в Роскомнадзор (pd.rkn.gov.ru) — бесплатно, онлайн.
- Заказы отправляются в Telegram (серверы за рубежом) — это трансграничная передача, о ней тоже уведомляется РКН.
- Показать политику юристу.

**Яндекс.Карты:** в кабинете разработчика (developer.tech.yandex.ru) ограничить ключ по HTTP Referer `kalifornia22.ru`, чтобы его не использовали чужие сайты.

**SEO:** Яндекс.Вебмастер и Google Search Console → добавить `https://kalifornia22.ru/sitemap.xml`; карточки в Яндекс Бизнес и 2ГИС.
