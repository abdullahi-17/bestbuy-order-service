.PHONY: check run
check:
	node --check app.js
	node --check plugins/messagequeue.js
	node --check routes/root.js
	node --test test/delivery.test.js

run:
	npm run dev

.PHONY: compose-check
compose-check:
	docker compose config --quiet
