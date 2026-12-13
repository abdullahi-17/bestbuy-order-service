# RetailOps | Order Service

Store Front sends a customer ID and line items to this Node.js API. Fastify submits the order to the `orders` queue so checkout can finish before an employee opens Store Admin. Makeline reads the queue and saves the order.

| Request | Expected response |
|---|---|
| GET /health | HTTP 200 with the application version. This checks the API process only. |
| POST / | HTTP 201 after the broker accepts the message. HTTP 503 means the service could not confirm delivery. |

Check the queue or Store Admin before retrying an uncertain delivery. The same order could otherwise reach the queue twice.

## Running the app locally

Install [Node.js](https://nodejs.org/en/download/) and npm. For local testing, start RabbitMQ with [Docker](https://docs.docker.com/get-docker/) and [Docker Compose](https://docs.docker.com/compose/install/). Skip this step if Makeline's local setup already provides the broker.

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
npm install
npm run dev
```

Open [test-order-service.http](./test-order-service.http) in VS Code with [REST Client](https://marketplace.visualstudio.com/items?itemName=humao.rest-client). Check health on port 3000, then submit a test order. In [RabbitMQ management](http://localhost:15672), sign in with the local credentials and inspect the orders queue before Makeline collects the message.

## Azure Service Bus

On AKS, Order Service uses Microsoft Entra Workload Identity with the `Azure Service Bus Data Sender` role on the queue. The ConfigMap sets USE_WORKLOAD_IDENTITY_AUTH to true, AZURE_SERVICEBUS_FULLYQUALIFIEDNAMESPACE to the namespace host and ORDER_QUEUE_NAME to orders. Leave the RabbitMQ credentials unset because the service checks them first.

The [queue plugin](plugins/messagequeue.js) handles delivery. The [request handlers](routes/root.js) translate the result into the HTTP responses above.

The [original setup notes](https://github.com/abdullahi-17/bestbuy-order-service/blob/266fff1f9d30ba193f579ba21135045edcbf76fb/README.md) cover the starter project’s alternative broker settings. Use the project Terraform configuration for the AKS deployment.

## Deployment and project credits

A push to main runs the [deployment workflow](.github/workflows/deploy.yaml). It publishes a Docker image tagged with the commit hash, updates order-service in the retailops namespace and waits for AKS to finish the rollout. [View the recorded deployment](https://github.com/abdullahi-17/bestbuy-order-service/actions/runs/49057225871).

I adapted the Lab 8 Algonquin Pet Store code for the CST8915 Best Buy project. The [project report](https://github.com/abdullahi-17/CST8915-FInal-Project#starter-code-and-ai-use) links the starter versions and describes how I used ChatGPT and Codex for development, testing and documentation.
