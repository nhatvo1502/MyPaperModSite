---
title: 'Send SMS with Twilio using AWS Lambda and API Gateway'
date: 2024-10-28T16:19:06-07:00
draft: false
---

![image](/images/twilio-microservice/twilio-microservice.drawio.png)
This project came from a real-world challenge: adding SMS notifications to software that had numerous restrictions. I needed a solution to notify users whenever the database was updated. Instead of wrestling with the software’s limitations, I decided to create a microservice that could handle SMS notifications independently. This way, the software team can invoke an API to send SMS messages without worrying about the underlying code and integration complexities.

*Update, December 2026: this project has been retired and its API is no longer online.*

### Setup
In this project, I use Twilio for sending text messages, combined with AWS Lambda, AWS API Gateway, and AWS Route53 for domain and API mapping. Here’s how I set it up:

1. **Twilio Setup**: I bought a number from Twilio, loaded a few bucks into the account, and created a Lambda function to send SMS whenever the API is invoked using the Twilio phone number.
2. **API Gateway Configuration**: I created a POST method API with a custom domain name and mapped it to my Lambda function.
3. **Route53 Configuration**: I created an alias A record in Route 53 that points my custom domain at the API Gateway domain name.

Check out my project on [GitHub](https://github.com/nhatvo1502/twilio-microservice)

### Improvement
Here are a few improvements I would like to add in the future:

1. Authentication: I could add API key authentication through custom headers or integrate Okta for more advanced identity management. This would ensure that only authorized users can trigger the SMS functionality.
2. Logging and Monitoring: Using AWS CloudWatch would help me keep track of performance and quickly resolve any issues.
3. Reliability: Adding retry mechanisms and error handling to my Lambda function would make the service more reliable, ensuring messages are sent even during temporary failures.

By the end of this project, I had a simple, scalable SMS notification service that any application can call.