---
title: 'An SMS Notification Microservice with Twilio, AWS Lambda and API Gateway'
date: 2024-10-28T16:19:06-07:00
draft: false
author: Nhat Vo
summary: 'A tiny API that any application can call to send a text message, built on Lambda, API Gateway and Twilio.'
categories:
    - AWS
    - Python
cover:
    image: '/images/twilio-microservice/twilio-microservice.drawio.png'
    alt: 'API Gateway, Lambda and Twilio SMS microservice'
    dark: true
---

![Architecture: a client calls API Gateway on a custom domain, which invokes Lambda, which sends the SMS through Twilio](/images/twilio-microservice/twilio-microservice.drawio.png)

We needed to text users whenever a record changed in a database, but the software that owned that data was locked down and hard to extend. Instead of fighting it, I built a small SMS microservice: one HTTPS endpoint that takes a phone number and a message and sends the text through Twilio. Any system that can make an HTTP request can now send an SMS, without knowing anything about Twilio.

*Update, December 2026: this project has been retired and its API is no longer online.*

The code is on [GitHub](https://github.com/nhatvo1502/twilio-microservice).

## How it works

1. A client sends a `POST` with `to` and `body` to a custom domain on **API Gateway**.
2. API Gateway invokes a **Lambda function** (Python 3.12).
3. The function calls **Twilio** with my Twilio number and returns the message ID.

```python
def lambda_handler(event, context):
    account_sid = os.environ.get('account_sid')
    auth_token = os.environ.get('auth_token')
    twilio_number = os.environ.get('twilio_number')
    _body = event.get('body', None)
    _to = event.get('to', None)
    if _body != None and _to != None:
        client = Client(account_sid, auth_token)
        message = client.messages.create(from_=twilio_number, body=_body, to=_to)
        result = message.sid
    else:
        result = 'Missing message body or recipient number'
    return {'statusCode': 200, 'body': result}
```

## Setting it up

**Twilio.** I bought a phone number, added a few dollars of credit, and noted the account SID and auth token. The function reads them, and the Twilio number, from environment variables.

**A layer for the Twilio library.** The Lambda runtime doesn't include the `twilio` package. I installed it into a folder named `python`, zipped it, and uploaded it as a Lambda layer:

```bash
pip install twilio --target ./python
7z a -tzip python.zip ./python
```

The folder has to be called `python`, because that's where Lambda looks for Python packages inside a layer.

**API Gateway and a custom domain.** A regional REST API has one resource with a `POST` method that invokes the function. I added a custom domain name with an ACM certificate, and a Route 53 alias record pointing my subdomain at the API Gateway domain name. Callers use a clean URL, and I could move the API later without changing them.

## What I'd change

Looking back, this was a working prototype, not something I'd leave on the internet:

- **Authentication.** The endpoint was open: anyone who found the URL could send texts on the Twilio balance. An API key with a usage plan, or IAM or Cognito authorization, should come first.
- **Secrets.** The Twilio auth token sat in plain environment variables. It belongs in Secrets Manager or SSM Parameter Store.
- **Real status codes.** The function returns `200` even when the input is missing or Twilio fails. Callers need `400` and `502` to know something went wrong.
- **Retries and monitoring.** Putting an SQS queue between the API and the sender would absorb Twilio outages and retry, and a CloudWatch alarm on errors would tell me when texts stop going out.
