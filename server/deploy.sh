#!/usr/bin/env bash
# 南师一览 · 空服务器部署脚本
# 在仓库的 server/ 目录以 root 执行：
#   sudo DOMAIN=cat.example.com bash deploy.sh
# 可选：
#   ORIGIN=https://cat.example.com/nynu
#   NYNU_ADMIN_PASSWORD='至少16位随机字符'
#   PORT=8781
set -euo pipefail

if [[ ${EUID:-$(id -u)} -ne 0 ]]; then
  echo "请用 root 或 sudo 运行" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DOMAIN="${DOMAIN:-}"
ORIGIN="${ORIGIN:-}"
PORT="${PORT:-8781}"
if [[ -z "$DOMAIN" ]]; then
  echo "缺少 DOMAIN，例如：sudo DOMAIN=cat.example.com bash deploy.sh" >&2
  exit 1
fi
if [[ ! "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]]; then
  echo "DOMAIN 格式不正确" >&2
  exit 1
fi
if [[ -z "$ORIGIN" ]]; then
  ORIGIN="https://$DOMAIN/nynu"
fi
if [[ "$ORIGIN" != https://* ]]; then
  echo "ORIGIN 必须是 HTTPS 地址，且不带结尾斜杠" >&2
  exit 1
fi
if [[ ! "$PORT" =~ ^[0-9]{2,5}$ ]]; then
  echo "PORT 不正确" >&2
  exit 1
fi

APP=/opt/nynu-campus
DATA=/var/lib/nynu-campus
WWW=/var/www/nynu-campus-beta
CONF=/etc/nynu-campus.conf

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y python3 python3-venv python3-pip nginx sqlite3 openssl

if ! getent group nynu >/dev/null 2>&1; then
  groupadd --system nynu
fi
if ! id nynu >/dev/null 2>&1; then
  useradd --system --gid nynu --home-dir "$APP" --shell /usr/sbin/nologin nynu
fi

install -d -m 755 "$APP"
install -d -m 755 "$WWW"
install -d -m 755 -o nynu -g nynu "$DATA"
install -d -m 755 -o nynu -g nynu \
  "$DATA/cats" "$DATA/cats/original" \
  "$DATA/cats/thumb" "$DATA/cats/browse" "$DATA/cats/view" "$DATA/cats/covers"

install -m 644 "$SCRIPT_DIR/campus_service.py" "$APP/campus_service.py"
install -m 644 "$SCRIPT_DIR/migrate.py" "$APP/migrate.py"
install -m 644 "$SCRIPT_DIR/wsgi.py" "$APP/wsgi.py"
install -m 644 "$SCRIPT_DIR/gunicorn.conf.py" "$APP/gunicorn.conf.py"
install -m 644 "$SCRIPT_DIR/promote_device.py" "$APP/promote_device.py"
install -m 644 "$SCRIPT_DIR/warm_caches.py" "$APP/warm_caches.py"
install -m 644 "$SCRIPT_DIR/export_photos.py" "$APP/export_photos.py"
install -m 644 "$SCRIPT_DIR/requirements.txt" "$APP/requirements.txt"
install -m 644 "$SCRIPT_DIR/nynu-campus.service" /etc/systemd/system/nynu-campus.service

PYTHON_BIN="${PYTHON_BIN:-python3}"
if command -v python3.13 >/dev/null 2>&1; then
  PYTHON_BIN=python3.13
fi
if [[ ! -x "$APP/venv313/bin/python" ]]; then
  "$PYTHON_BIN" -m venv "$APP/venv313"
fi
"$APP/venv313/bin/pip" install -q --upgrade pip
"$APP/venv313/bin/pip" install -q -r "$APP/requirements.txt"

if [[ ! -f "$CONF" ]]; then
  ADMIN_PASSWORD="${NYNU_ADMIN_PASSWORD:-$(python3 -c 'import secrets; print(secrets.token_hex(24))')}"
  umask 077
  cat > "$CONF" <<EOF
NYNU_ORIGIN=$ORIGIN
NYNU_ADMIN_PASSWORD=$ADMIN_PASSWORD
NYNU_DB=$DATA/service.sqlite3
NYNU_CAT_DIR=$DATA/cats
NYNU_UPDATE_MANIFEST=$DATA/update.json
NYNU_PORT=$PORT
EOF
  chmod 600 "$CONF"
  echo
  echo "已生成管理员密码（只显示这一次，请保存）：$ADMIN_PASSWORD"
  echo
else
  echo "沿用已有 $CONF；如需改域名/密码请手动编辑后重启服务"
fi

sed -e "s/__DOMAIN__/$DOMAIN/g" -e "s/__PORT__/$PORT/g" \
  "$SCRIPT_DIR/nginx.conf" > /etc/nginx/conf.d/nynu-campus.conf
# This is a dedicated virtual host; remove the distro default site so IPv6
# and unknown Host requests cannot fall through to the stock 404 page.
rm -f /etc/nginx/sites-enabled/default
nginx -t
chown -R nynu:nynu "$DATA"
chmod 755 "$DATA" "$DATA/cats" "$DATA/cats/view" "$DATA/cats/browse" "$DATA/cats/covers"
# systemd-run reads the deployment environment without sourcing it as shell code.
systemd-run --wait --pipe --collect --property=User=nynu --property=EnvironmentFile="$CONF" \
  "$APP/venv313/bin/python" "$APP/migrate.py"
systemd-run --wait --pipe --collect --property=User=nynu --property=EnvironmentFile="$CONF" \
  "$APP/venv313/bin/python" "$APP/warm_caches.py" --browse
systemctl daemon-reload
systemctl enable --now nginx
systemctl enable --now nynu-campus
systemctl reload nginx

echo
echo "服务已启动："
echo "  API:   $ORIGIN"
echo "  健康检查（配置 HTTPS 后）: https://$DOMAIN/nynu/v1/update （未配置更新清单时返回 404 属正常）"
echo
echo "下一步申请 HTTPS 证书（先让 DNS 指向这台服务器）："
echo "  apt-get install -y certbot python3-certbot-nginx"
echo "  certbot --nginx -d $DOMAIN"
echo
echo "第一次提权：App 里复制设备码后执行"
echo "  sudo -u nynu $APP/venv313/bin/python $APP/promote_device.py promote ABC-234 --role admin"
echo
echo "备份数据："
echo "  tar -czf nynu-backup-$(date +%F).tar.gz $DATA"
