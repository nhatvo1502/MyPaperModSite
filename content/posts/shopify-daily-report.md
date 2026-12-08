---
title: 'A Daily Shopify Orders Report with AWS Lambda, DynamoDB and Power BI'
date: 2024-11-04T14:45:48-08:00
draft: false
author: Nhat Vo
summary: "Every morning a Lambda function pulls yesterday's Shopify orders into DynamoDB, and Power BI reads them through an ODBC driver."
categories:
    - AWS
    - Python
cover:
    image: '/images/shopify-api-daily-report/cover.png'
    alt: 'EventBridge, Lambda, Shopify API, DynamoDB and Power BI'
    dark: true
---

![Architecture: EventBridge Scheduler triggers Lambda, which calls the Shopify API and writes to DynamoDB, read by Power BI](/images/shopify-api-daily-report/cover.png)

The business wanted order reports in Power BI without someone exporting CSV files from Shopify every day. I built a small pipeline: every morning a Lambda function pulls the previous day's orders from the Shopify Admin API and stores them in DynamoDB, and Power BI reads the table through an ODBC driver.

![A Power BI report built on the order data](/images/shopify-api-daily-report/bi4.png)

The code is on [GitHub](https://github.com/nhatvo1502/shopify-api-report).

## How it works

1. **Amazon EventBridge Scheduler** invokes the function once a day.
2. **AWS Lambda** (Python) calls the Shopify Admin API for the previous day's orders.
3. **DynamoDB** stores each order as one item, keyed by the order `id`.
4. **CData's DynamoDB ODBC driver** gives Power BI a way in, because Power BI has no DynamoDB connector.
5. **Power BI Desktop** loads the table and builds the reports.

The Shopify access token and store name are Lambda environment variables, and `requests` comes from a Lambda layer, since it isn't in the Lambda runtime.

## The interesting parts

**Pagination.** Shopify returns at most a page of orders per call and puts the next page's URL in a `Link` response header. The function follows that header until there is no `next` page, and collects every order (simplified):

```python
response = requests.get(url, headers=headers)
orders = json.loads(response.text, parse_float=Decimal)["orders"]

link = response.headers.get("link")
if link:
    next_url = url_extractor(link)   # pull the rel="next" URL out of the header
    if next_url:
        more, _, _ = invoke(url=next_url, headers=headers)
        orders.extend(more)
```

**Floats.** DynamoDB rejects Python `float` values, and order JSON is full of prices. Parsing the response with `parse_float=Decimal` turns every number into a `Decimal`, so whole orders can be written as they are.

**Timeouts.** On a busy day, paging through orders and writing them one by one took longer than Lambda's default 3 seconds. I raised the timeout to 5 minutes.

## What I'd change

- **A relational database.** DynamoDB was quick to set up, but reporting wants joins and aggregates. Amazon RDS, or S3 with Athena, would fit analysis better and would remove the need for a paid ODBC driver.
- **Least-privilege access.** The function's role and the ODBC driver's IAM user both had `AmazonDynamoDBFullAccess`. The driver only needs read access to one table, and the function only needs `PutItem` on it.
- **Secrets out of environment variables.** The Shopify token belongs in Secrets Manager or SSM Parameter Store.
- **Time zones.** The query window uses a hardcoded `-07:00` offset, so it drifts by an hour when daylight saving time ends. Using `zoneinfo` with `America/Los_Angeles` fixes that.
- **Batch writes and error handling.** `batch_writer()` would cut write time, and the function should fail loudly, with a CloudWatch alarm, when Shopify returns an error instead of orders.
