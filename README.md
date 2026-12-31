# RetailOps | Order service

[Azure Kubernetes Platform](https://github.com/abdullahi-17/CST8915-FInal-Project) · [Deployment evidence](https://github.com/abdullahi-17/bestbuy-order-service/actions/runs/49065068817)

Store Front sends a customer ID and line items to this Node.js API. Fastify submits the order to the `orders` queue so checkout can finish before an employee opens Store Admin. Makeline reads the queue and saves the order.

| Request | Expected response |
|---|---|
| GET /health | HTTP 200 with the application version. This checks the API process only. |
| POST / | HTTP 201 after the broker accepts the message. HTTP 503 means the service could not confirm delivery. |

Start Product Service on port 3002 before checkout. Set PRODUCT_SERVICE_URL for another catalogue address. The API checks up to 100 distinct products and 1 to 100 units per line. A malformed request returns 400, an unknown product or changed price returns 409, and an unavailable catalogue returns 503. HTTP 201 includes orderId and totalCents.

Send the same 30-digit Idempotency-Key on retries of an unchanged order. Without a key the server creates a fresh ID for each request. Repeated requests may publish multiple messages. Makeline deduplicates at the database boundary. Broker acceptance does not guarantee persistence.

## Checkout telemetry

The checkout response includes an `X-Trace-Id` header. Look up that ID in the structured checkout log and Makeline delivery log. Each attempt has a new trace, even when an idempotency key is reused. The producer puts `traceparent` in the broker application properties and keeps the order body unchanged.

Run `curl -fsS http://127.0.0.1:9100/metrics` on the service host. The loopback listener counts accepted, rejected and unavailable attempts, plus total checkout duration. Counts reset on process restart. The public API on port 3000 does not serve metrics.

## Run locally

Install [Node.js](https://nodejs.org/en/download/) 24 and npm. For local testing, start RabbitMQ with [Docker](https://docs.docker.com/get-docker/) and [Docker Compose](https://docs.docker.com/compose/install/). Skip this step if Makeline's local setup already provides the broker.

```bash
docker compose up
```

In a second terminal, set these values for the local broker only. If you use an existing .env file, export its variables in the shell before starting Fastify.

```bash
export ORDER_QUEUE_HOSTNAME=localhost
export ORDER_QUEUE_PORT=5672
export ORDER_QUEUE_USERNAME=username
export ORDER_QUEUE_PASSWORD=password
export ORDER_QUEUE_NAME=orders
npm ci
npm run dev
```

Open [test-order-service.http](./test-order-service.http) in VS Code with [REST Client](https://marketplace.visualstudio.com/items?itemName=humao.rest-client). Check health on port 3000, then submit a test order. In [RabbitMQ management](http://localhost:15672), sign in with the local credentials and inspect the orders queue before Makeline collects the message.

## Azure Service Bus

On AKS, Order Service uses Microsoft Entra Workload Identity with the `Azure Service Bus Data Sender` role on the queue. The ConfigMap sets USE_WORKLOAD_IDENTITY_AUTH to true, AZURE_SERVICEBUS_FULLYQUALIFIEDNAMESPACE to the namespace host and ORDER_QUEUE_NAME to orders. Leave the RabbitMQ credentials unset because the service checks them first.

The [queue plugin](plugins/messagequeue.js) handles delivery. The [request handlers](routes/root.js) translate the result into the HTTP responses above.

The [original setup notes](https://github.com/abdullahi-17/bestbuy-order-service/blob/266fff1f9d30ba193f579ba21135045edcbf76fb/README.md) cover the starter project’s alternative broker settings. Use the project Terraform configuration for the AKS deployment.

## Developer checks

For a fresh checkout, run `npm ci` first. Use [the example](.env.example) as a reference for local shell variables. The Makefile does not load it automatically. Run `make check` to verify this service and `make run` to start it with the settings above. Run `make compose-check` to validate the Compose configuration without starting containers.

## Deployment and project credits

[Service CI](.github/workflows/ci.yaml) runs on pull requests targeting main, pushes to main and manual verification. It scans the source, dependency locks and Dockerfile, runs the local checks, then builds and scans a Docker image on the runner. The image stays on the runner.

[Publish and deploy](.github/workflows/deploy.yaml) is manual. It requires main, explicit confirmation, the repository variable `ENABLE_AKS_DEPLOY=true` and a successful verification job. The rebuilt release image must pass a second scan before Docker Hub login. Leave the variable unset for the retired Azure environment. The recorded deployment above predates this change.

I adapted the Algonquin Pet Store starter code for CST8915. See [starter versions and AI assistance](https://github.com/abdullahi-17/CST8915-FInal-Project#starter-code-and-ai-use) for the original sources and my contributions.
