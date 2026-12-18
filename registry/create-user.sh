#!/bin/sh
# Создаёт пользователя локального Docker Registry.
# Пример: ./create-user.sh admin 'пароль-из-env'
set -eu

USER_NAME="${1:-}"
PASSWORD="${2:-}"

if [ -z "$USER_NAME" ] || [ -z "$PASSWORD" ]; then
  echo "Использование: ./create-user.sh <пользователь> <пароль>" >&2
  exit 1
fi

DIR=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
mkdir -p "$DIR/auth"

docker run --rm --entrypoint htpasswd httpd:2-alpine -Bbn "$USER_NAME" "$PASSWORD" > "$DIR/auth/htpasswd"
chmod 644 "$DIR/auth/htpasswd"

echo "Пользователь $USER_NAME записан в $DIR/auth/htpasswd"
