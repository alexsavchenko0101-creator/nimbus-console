# Deployment Guide — Nimbus Console на subsplay.live

## 🚀 Быстрый деплой

### 1. Подготовка сервера

```bash
# SSH на сервер
ssh user@subsplay.live

# Обновить систему
sudo apt update && sudo apt upgrade -y

# Установить Node.js 20.x
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# Установить nginx
sudo apt install -y nginx

# Установить certbot для SSL
sudo apt install -y certbot python3-certbot-nginx

# Проверить версии
node --version  # должно быть v20.x
npm --version
nginx -v
```

### 2. Развертывание приложения

```bash
# Создать директорию
sudo mkdir -p /var/www/nimbus-console
sudo chown -R $USER:$USER /var/www/nimbus-console

# Загрузить код (вариант 1: через git)
cd /var/www/nimbus-console
git clone https://github.com/yourusername/nimbus-console.git .

# Или (вариант 2: через scp с локальной машины)
# На локальной машине:
# cd /Users/nikitamaculskiy/Desktop/Nimbus
# rsync -avz --exclude 'node_modules' --exclude 'release' --exclude '.git' . user@subsplay.live:/var/www/nimbus-console/

# Установить зависимости
npm install

# Собрать frontend
npm run build

# Создать директорию для релизов
mkdir -p releases
```

### 3. Настройка nginx

```bash
# Скопировать конфиг
sudo cp deploy/nginx.conf /etc/nginx/sites-available/subsplay.live

# Создать симлинк
sudo ln -s /etc/nginx/sites-available/subsplay.live /etc/nginx/sites-enabled/

# Удалить дефолтный конфиг (опционально)
sudo rm /etc/nginx/sites-enabled/default

# Проверить конфиг
sudo nginx -t

# Перезапустить nginx (пока без SSL)
# Временно закомментируй SSL-блок в конфиге или используй HTTP
sudo systemctl restart nginx
```

### 4. Настройка SSL (Let's Encrypt)

```bash
# Получить сертификат
sudo certbot --nginx -d subsplay.live

# Certbot автоматически обновит конфиг nginx
# Проверить автообновление
sudo certbot renew --dry-run

# Перезапустить nginx
sudo systemctl restart nginx
```

### 5. Настройка systemd service

```bash
# Скопировать service файл
sudo cp deploy/nimbus-console.service /etc/systemd/system/

# Перезагрузить systemd
sudo systemctl daemon-reload

# Запустить сервис
sudo systemctl start nimbus-console

# Проверить статус
sudo systemctl status nimbus-console

# Включить автозапуск
sudo systemctl enable nimbus-console

# Посмотреть логи
sudo journalctl -u nimbus-console -f
```

### 6. Проверка

```bash
# Проверить локально на сервере
curl http://localhost:4178/api/health

# Проверить через домен
curl https://subsplay.live/install.sh

# Проверить установку
curl -fsSL https://subsplay.live/install.sh | sh
```

---

## 🔄 Обновление приложения

### Вариант 1: Через git

```bash
ssh user@subsplay.live
cd /var/www/nimbus-console

# Получить обновления
git pull origin main

# Пересобрать
npm install
npm run build

# Перезапустить сервис
sudo systemctl restart nimbus-console
```

### Вариант 2: Через deployment script

```bash
# На локальной машине
cd /Users/nikitamaculskiy/Desktop/Nimbus
./deploy/deploy.sh subsplay.live
```

---

## 📦 Добавление новых релизов

### На сервере

```bash
cd /var/www/nimbus-console

# Загрузить новый DMG
# Вариант 1: scp с локальной машины
scp release/Nimbus-Console-0.9.0-arm64.dmg user@subsplay.live:/var/www/nimbus-console/releases/

# Вариант 2: прямо на сервере после сборки
npm run desktop:mac
cp release/*.dmg releases/

# Обновить releases.json
nano releases/releases.json

# Перезапустить сервис (для перечитывания файлов)
sudo systemctl restart nimbus-console
```

---

## 🛠 Troubleshooting

### Проверить работу сервиса

```bash
# Статус
sudo systemctl status nimbus-console

# Логи
sudo journalctl -u nimbus-console -f

# Логи nginx
sudo tail -f /var/log/nginx/subsplay.live-error.log
sudo tail -f /var/log/nginx/subsplay.live-access.log
```

### Если порт занят

```bash
# Найти процесс
sudo lsof -i :4178

# Убить процесс
sudo kill -9 <PID>
```

### Перезапуск всех сервисов

```bash
sudo systemctl restart nimbus-console
sudo systemctl restart nginx
```

### Права доступа

```bash
# Если проблемы с правами
sudo chown -R www-data:www-data /var/www/nimbus-console
sudo chmod -R 755 /var/www/nimbus-console
```

---

## 🔒 Безопасность

### Firewall (ufw)

```bash
# Разрешить HTTP/HTTPS
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp

# Разрешить SSH
sudo ufw allow 22/tcp

# Включить firewall
sudo ufw enable

# Проверить статус
sudo ufw status
```

### Fail2ban (защита от брутфорса)

```bash
sudo apt install -y fail2ban
sudo systemctl enable fail2ban
sudo systemctl start fail2ban
```

---

## 📊 Мониторинг

### PM2 (альтернатива systemd)

```bash
# Установить PM2
sudo npm install -g pm2

# Запустить приложение
pm2 start server.mjs --name nimbus-console

# Автозапуск
pm2 startup
pm2 save

# Мониторинг
pm2 monit
pm2 logs nimbus-console
```

---

## 🌐 DNS настройки

Убедись, что A-запись для `subsplay.live` указывает на IP сервера:

```
Type: A
Name: @
Value: <IP-адрес-сервера>
TTL: 3600
```

Проверить:
```bash
dig subsplay.live +short
nslookup subsplay.live
```

---

## ✅ Финальная проверка

1. ✅ Сервер доступен: `https://subsplay.live`
2. ✅ Install script работает: `curl -fsSL https://subsplay.live/install.sh | sh`
3. ✅ API отвечает: `curl https://subsplay.live/api/releases/latest`
4. ✅ WebSocket работает (проверить в браузере)
5. ✅ SSL сертификат валидный
6. ✅ Автозапуск включен: `sudo systemctl is-enabled nimbus-console`

---

## 🚀 Команда установки для пользователей

```bash
curl -fsSL https://subsplay.live/install.sh | sh
```

Готово! 🎉
