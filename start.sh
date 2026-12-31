#!/usr/bin/env bash
# Run from any directory. Initializes only the local demo database.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

skip_init=false
case "${1:-}" in
  "") ;;
  --skip-init) skip_init=true ;;
  -h|--help) echo "Usage: bash start.sh [--skip-init]"; exit 0 ;;
  *) echo "Unknown argument: $1" >&2; exit 2 ;;
esac
if (( $# > 1 )); then echo "Usage: bash start.sh [--skip-init]" >&2; exit 2; fi

require_tool() {
  command -v "$1" >/dev/null 2>&1 || {
    printf 'Missing %s. Install it and add it to PATH (see README.md).\n' "$1" >&2
    exit 1
  }
}

require_tool java
require_tool javac
require_tool mvn
if ! $skip_init; then require_tool mysql; fi
java -version
javac -version
mvn -v
if ! $skip_init; then
  mysql --version
  printf '\nInitialize local demo database (127.0.0.1:3306).\n'
  read -r -p 'MySQL initialization user [root]: ' init_user
  init_user="${init_user:-root}"
  # mysql prompts for its password without putting it in the command line.
  # Batch input retains UTF-8 SQL and aborts on SQL errors.
  {
    printf '%s\n' 'CREATE DATABASE IF NOT EXISTS meeting_room_booking_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;' 'USE meeting_room_booking_demo;'
    cat database/schema.sql
    printf '\n'
    cat database/migration-v1.5-credit.sql
    printf '\n'
    cat database/demo.sql
    printf '\n'
  } | mysql --no-defaults --protocol=TCP --host=127.0.0.1 --port=3306 --user="$init_user" --password --default-character-set=utf8mb4 --batch
  echo "Demo database initialized."
else
  echo "Skipping initialization; the demo database must already exist."
fi

echo "Building the application..."
mvn -f backend/pom.xml clean package

printf '\nEnter the MySQL account used by the application (local demo only).\n'
read -r -p 'MySQL application user [root]: ' app_user
app_user="${app_user:-root}"
read -r -s -p 'MySQL application password: ' app_password
printf '\n'
echo "Starting http://127.0.0.1:8080/ (Ctrl+C to stop)."
DB_URL='jdbc:mysql://127.0.0.1:3306/meeting_room_booking_demo?connectionTimeZone=UTC&characterEncoding=UTF-8' \
DB_USER="$app_user" DB_PASSWORD="$app_password" \
java -jar backend/target/booking-1.5.0.jar --server.address=127.0.0.1
