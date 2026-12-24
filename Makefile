COMPOSE := docker compose -f docker-compose.yml -f docker-compose.web.yml

.PHONY: up down logs test smoke e2e e2e-keep e2e-down

up:
	$(COMPOSE) up -d --build --wait

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f

test:
	docker compose --profile test run --rm --build api-test

smoke:
	bash scripts/smoke-test.sh

e2e:
	bash scripts/e2e.sh

e2e-keep:
	E2E_KEEP=1 bash scripts/e2e.sh

e2e-down:
	docker compose -p wms-e2e --env-file e2e-selenium/env.e2e -f docker-compose.yml -f docker-compose.web.yml -f docker-compose.e2e.yml --profile e2e down -v --remove-orphans
