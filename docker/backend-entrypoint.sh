#!/bin/sh
set -e

python backend/manage.py migrate --noinput

if [ "${SEED_DEMO_DATA:-true}" = "true" ]; then
  python backend/manage.py seed_demo_data
fi

exec python backend/manage.py runserver 0.0.0.0:8000
