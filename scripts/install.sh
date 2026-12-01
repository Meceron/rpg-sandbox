#!/usr/bin/env bash
# A HexaRPG keretrendszer telepítése Dockerbe (Linux / macOS / Git Bash): a kész image-et tölti le, nem kell hozzá a forráskód.
#
# Létrehoz egy mappát (alapból ./hexarpg) egy docker-compose.yml-lel és egy .env-vel, elindítja a szervert, megvárja, amíg válaszol,
# és ellenőrzi, hogy a főadmin be tud lépni. A főadmin telepíti utána a világot és a szabályokat zipből (Világszerkesztő -> Csomagok).
# Újrafuttatva (ugyanabba a mappába) frissít: új image-et tölt, és újraindítja; az adat a Docker-kötetben megmarad.
#
# Használat:  ./scripts/install.sh [--dir MAPPA] [--admin NÉV] [--password JELSZÓ | --generate-password] [--port PORT] [--image IMAGE] [--no-start]
#   --dir                 a telepítési mappa (alapból ./hexarpg)
#   --admin               a főadmin felhasználóneve (3-24 karakter: betű, szám, pont, kötőjel, alsóvonás); hiányában rákérdez
#   --password            a főadmin jelszava (legalább 8 karakter); hiányában rákérdez, üresen hagyva generál egyet
#   --generate-password   nem kérdez jelszót: generál egyet, és egyszer kiírja (felügyelet nélküli telepítéshez)
#   --port                melyik porton érhető el a gépen (alapból 3001)
#   --image               melyik image-et használja (alapból ghcr.io/meceron/rpg-sandbox:latest)
#   --trust-proxy N       reverse proxy (Caddy, Cloudflare Tunnel ...) mögött: hány proxy van a játék előtt (általában 1); nélküle minden játékos egy IP-nek számít
#   --signup-burst N      óránként hány új fiók készülhet egy IP-ről (alapból 10)
#   --no-start            csak a fájlokat írja meg, nem indítja el
set -euo pipefail

DIR="$PWD/hexarpg"
ADMIN=""
PASSWORD=""
GENERATE=0
PORT=""
IMAGE=""
NO_START=0
TRUST_PROXY=""
SIGNUP_BURST=""

while [ $# -gt 0 ]; do
  case "$1" in
    --dir) DIR="$2"; shift 2 ;;
    --admin) ADMIN="$2"; shift 2 ;;
    --password) PASSWORD="$2"; shift 2 ;;
    --generate-password) GENERATE=1; shift ;;
    --port) PORT="$2"; shift 2 ;;
    --image) IMAGE="$2"; shift 2 ;;
    --trust-proxy) TRUST_PROXY="$2"; shift 2 ;;
    --signup-burst) SIGNUP_BURST="$2"; shift 2 ;;
    --no-start) NO_START=1; shift ;;
    -h|--help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Ismeretlen kapcsoló: $1 (súgó: --help)" >&2; exit 1 ;;
  esac
done

red() { printf '\033[31m%s\033[0m\n' "$*" >&2; }
step() { printf '\n\033[36m== %s\033[0m\n' "$*"; }
fail() { printf '\n'; red "Hiba: $*"; exit 1; }

# ---------- 1. Docker ----------
step 'Docker ellenőrzése'
command -v docker >/dev/null 2>&1 || fail 'A Docker nincs telepítve. Telepítsd: https://docs.docker.com/get-docker/'
docker info >/dev/null 2>&1 || fail 'A Docker nem fut (vagy nincs jogod hozzá: sudo usermod -aG docker "$USER", majd új bejelentkezés).'
docker compose version >/dev/null 2>&1 || fail 'A "docker compose" parancs nem érhető el (a Docker Compose v2 kell).'
echo 'Rendben.'

# ---------- 2. a mappa, a beállítások ----------
mkdir -p "$DIR"
DIR="$(cd "$DIR" && pwd)"
ENV_FILE="$DIR/.env"
COMPOSE_FILE="$DIR/docker-compose.yml"
UPDATE=0
[ -f "$COMPOSE_FILE" ] && UPDATE=1
if [ "$UPDATE" = 1 ]; then step "Meglévő telepítés frissítése: $DIR"; else step "Új telepítés: $DIR"; fi

# egy érték a meglévő .env-ből (üres, ha nincs)
env_get() { [ -f "$ENV_FILE" ] && grep -E "^$1=" "$ENV_FILE" | head -n1 | cut -d= -f2- | tr -d '\r' || true; }

[ -n "$PORT" ] || PORT="$(env_get HEXA_PORT)"; [ -n "$PORT" ] || PORT=3001
[ -n "$IMAGE" ] || IMAGE="$(env_get HEXA_IMAGE)"; [ -n "$IMAGE" ] || IMAGE='ghcr.io/meceron/rpg-sandbox:latest'
[ -n "$TRUST_PROXY" ] || TRUST_PROXY="$(env_get TRUST_PROXY)"
[ -n "$SIGNUP_BURST" ] || SIGNUP_BURST="$(env_get SIGNUP_BURST)"
[ -n "$ADMIN" ] || ADMIN="$(env_get ADMIN_USERNAME)"
if [ -z "$ADMIN" ]; then
  read -r -p 'Főadmin felhasználóneve [admin]: ' ADMIN || true
  [ -n "$ADMIN" ] || ADMIN=admin
fi
printf '%s' "$ADMIN" | LC_ALL=C.UTF-8 grep -Eq '^[[:alnum:]_.-]{3,24}$' || fail 'A felhasználónév 3-24 karakter lehet: betű, szám, pont, kötőjel vagy alsóvonás.'
case "$PORT" in ''|*[!0-9]*) fail 'A port egy szám legyen.' ;; esac

GENERATED=0
if [ "$UPDATE" = 0 ]; then
  # a reverse proxy mögött minden játékos egy IP-nek látszik, ha ezt nem mondjuk meg (korlátok: új fiók, kérések): rákérdezünk
  if [ -z "$TRUST_PROXY" ] && [ -t 0 ] && [ "$GENERATE" = 0 ]; then
    read -r -p 'Reverse proxy (Caddy, Cloudflare Tunnel, nginx...) mögött fut a játék? [i/N]: ' ANSWER || true
    case "$ANSWER" in [iIyY]*) TRUST_PROXY=1 ;; esac
  fi
  if [ -z "$PASSWORD" ] && [ "$GENERATE" = 0 ]; then
    read -r -s -p 'Főadmin jelszava (legalább 8 karakter; üresen hagyva generálok egyet): ' PASSWORD || true
    echo
  fi
  if [ -z "$PASSWORD" ]; then
    # félreérthető karakterek nélkül (0/O, 1/l/I), négyes csoportokban
    RAW="$(LC_ALL=C tr -dc 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789' </dev/urandom | head -c 12 || true)"
    PASSWORD="$(printf '%s' "$RAW" | sed 's/\(....\)\(....\)\(....\)/\1-\2-\3/')"
    GENERATED=1
  fi
  [ "${#PASSWORD}" -ge 8 ] || fail 'A jelszó legalább 8 karakter legyen.'
  case "$PASSWORD" in *$'\n'*|*$'\r'*) fail 'A jelszó nem tartalmazhat sortörést.' ;; esac
fi

# a port szabad-e (frissítésnél a saját példányunk foglalja)
if [ "$UPDATE" = 0 ] && [ "$NO_START" = 0 ]; then
  if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then fail "A(z) $PORT port foglalt. Add meg egy másikat: --port 8080"; fi
fi

# ---------- 3. a fájlok ----------
cat > "$COMPOSE_FILE" <<'YAML'
# HexaRPG: a kész image-et futtatja (nem kell a forráskód). A beállítások a mellette lévő .env-ben vannak.
# Frissítés:  docker compose pull && docker compose up -d      (vagy a telepítő script újrafuttatása)
name: hexarpg
services:
  app:
    image: ${HEXA_IMAGE:-ghcr.io/meceron/rpg-sandbox:latest}
    restart: unless-stopped
    ports: ['${HEXA_PORT:-3001}:3001']
    environment:
      ADMIN_USERNAME: ${ADMIN_USERNAME:-}
      ADMIN_PASSWORD: ${ADMIN_PASSWORD:-}
      TRUST_PROXY: ${TRUST_PROXY:-}
      SIGNUP_BURST: ${SIGNUP_BURST:-}
    volumes:
      - rpg-data:/data
volumes:
  rpg-data:
YAML

umask 077   # a .env csak a tulajdonosé
if [ "$UPDATE" = 0 ]; then
  printf 'ADMIN_USERNAME=%s\nADMIN_PASSWORD=%s\nHEXA_PORT=%s\nHEXA_IMAGE=%s\nTRUST_PROXY=%s\nSIGNUP_BURST=%s\n' "$ADMIN" "$PASSWORD" "$PORT" "$IMAGE" "$TRUST_PROXY" "$SIGNUP_BURST" > "$ENV_FILE"
else
  # frissítésnél a jelszót nem írjuk újra (az első indítás után kikerül a fájlból); a port és az image igen, ha megadták
  printf 'ADMIN_USERNAME=%s\nADMIN_PASSWORD=\nHEXA_PORT=%s\nHEXA_IMAGE=%s\nTRUST_PROXY=%s\nSIGNUP_BURST=%s\n' "$ADMIN" "$PORT" "$IMAGE" "$TRUST_PROXY" "$SIGNUP_BURST" > "$ENV_FILE"
fi
chmod 600 "$ENV_FILE" 2>/dev/null || true
echo "Megírtam: $COMPOSE_FILE, $ENV_FILE"
if [ "$NO_START" = 1 ]; then printf '\nElindítás: cd "%s" && docker compose up -d\n' "$DIR"; exit 0; fi

# ---------- 4. indítás ----------
step 'Az image letöltése és a szerver indítása'
cd "$DIR"
docker compose pull || fail "Az image ($IMAGE) nem tölthető le. Van internet? Ha privát image, előbb: docker login ghcr.io"
docker compose up -d || fail 'A szerver nem indult el: docker compose logs'

step 'Várakozás a szerverre'
BASE="http://localhost:$PORT"
UP=0
for _ in $(seq 1 60); do
  if curl -fsS --max-time 3 "$BASE/api/health" >/dev/null 2>&1; then UP=1; break; fi
  sleep 2
done
[ "$UP" = 1 ] || fail "A szerver 2 percen belül sem válaszolt. Nézd meg: cd \"$DIR\" && docker compose logs"
echo 'A szerver fut.'

# ---------- 5. a főadmin belépésének ellenőrzése ----------
LOGIN_OK=0
if [ "$UPDATE" = 0 ]; then
  BODY="$(printf '{"username":"%s","password":"%s"}' "$ADMIN" "$(printf '%s' "$PASSWORD" | sed 's/\\/\\\\/g; s/"/\\"/g')")"
  RESP="$(curl -sS --max-time 10 -X POST -H 'Content-Type: application/json' -d "$BODY" "$BASE/api/auth/login" 2>/dev/null || true)"
  if printf '%s' "$RESP" | grep -q '"token"' && printf '%s' "$RESP" | grep -q '"admin"'; then LOGIN_OK=1; fi
  if [ "$LOGIN_OK" = 1 ]; then
    # az admin létrejött: a jelszóra a szervernek már nincs szüksége, ne maradjon sima szövegben a .env-ben
    sed 's/^ADMIN_PASSWORD=.*/ADMIN_PASSWORD=/' "$ENV_FILE" > "$ENV_FILE.tmp" && mv "$ENV_FILE.tmp" "$ENV_FILE"
    chmod 600 "$ENV_FILE" 2>/dev/null || true
  fi
fi

# ---------- 6. összefoglaló ----------
printf '\n\033[32m======================================================\n HexaRPG: %s\n======================================================\033[0m\n' "$BASE"
if [ "$UPDATE" = 1 ]; then
  echo " Frissítve. A főadmin: $ADMIN (a jelszava nem változott)."
elif [ "$LOGIN_OK" = 1 ]; then
  echo " Főadmin: $ADMIN"
  if [ "$GENERATED" = 1 ]; then printf '\033[33m Jelszó:  %s   <- most látod utoljára, jegyezd fel (a .env-ből kikerült)\033[0m\n' "$PASSWORD"
  else echo ' Jelszó:  amit megadtál (a .env-ből kikerült)'; fi
else
  printf '\033[33m A főadmin (%s) belépését nem sikerült ellenőrizni (talán már létezett ilyen fiók más jelszóval).\033[0m\n' "$ADMIN"
  echo ' A jelszó a .env-ben maradt; nézd meg a naplót: docker compose logs'
fi
cat <<EOF

 Következő lépés: lépj be adminként, és a "Világszerkesztő" -> "Csomagok" fülön telepítsd a zipeket
 (pl. wow-dnd-5e-world.zip, wow-dnd-5e-rules.zip), a "Felhasználók" oldalon (/admin/users) hozz létre fiókokat, és adj szerepet.

 Mappa:     $DIR
 Leállítás: docker compose stop     Indítás: docker compose up -d     Napló: docker compose logs -f
 Frissítés: futtasd újra ezt a scriptet (az adat a Docker-kötetben megmarad)
EOF
