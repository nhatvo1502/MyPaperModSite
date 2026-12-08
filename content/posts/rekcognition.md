---
title: 'Tagging Images Automatically with AWS Lambda and Rekognition'
date: 2025-02-27T13:35:59-08:00
draft: false
author: Nhat Vo
summary: 'Drop a photo into S3 and get back a thumbnail and a JSON file of what is in it. Built with Lambda, Rekognition and Terraform.'
categories:
    - AWS
    - Terraform
    - Python
cover:
    image: '/images/rekognition/Rekognition.drawio.png'
    alt: 'S3, Lambda and Rekognition image pipeline'
    dark: true
---
![Architecture: S3 input bucket triggers Lambda, which calls Rekognition and writes to an output bucket](/images/rekognition/Rekognition.drawio.png#center)

I wanted a hands-on first project with AWS's machine learning services. The result is a small serverless pipeline: upload a photo to an S3 bucket, and a few seconds later a resized copy and a JSON file listing what Rekognition found in it appear in a second bucket. Everything is deployed with Terraform.

For example, this photo of a bird:

![A photo of a bird used as test input](/images/rekognition/About_WildBird-mobile.jpg#center)

comes back with labels like these:

![The JSON metadata Rekognition produced for the bird photo](/images/rekognition/meta2.png#center)

The code is on [GitHub](https://github.com/nhatvo1502/aws-rekognition-image-processing).

## How it works

1. An image lands in the **input bucket**.
2. S3 sends an `ObjectCreated` event that invokes the **Lambda function**.
3. The function resizes the image with Pillow and saves the copy to the **output bucket**.
4. It sends the original to **Rekognition** `DetectLabels` and writes the label names as JSON to `metadata/` in the output bucket.

## The Lambda function

The whole function is about 40 lines of Python:

```python
import boto3
import os
from PIL import Image
import json

s3 = boto3.client("s3")
rekognition = boto3.client("rekognition")

def lambda_handler(event, context):
    bucket = event["Records"][0]["s3"]["bucket"]["name"]
    key = event["Records"][0]["s3"]["object"]["key"]

    # Download image
    download_path = f"/tmp/{key}"
    s3.download_file(bucket, key, download_path)

    # Resize image
    resize_path = f"/tmp/resized-{key}"
    with Image.open(download_path) as img:
        img = img.resize((300, 300))
        img.save(resize_path)

    # Upload resized image
    output_bucket = os.environ["OUTPUT_BUCKET"]
    s3.upload_file(resize_path, output_bucket, f"resized-{key}")

    # Analyze image using Rekognition
    with open(download_path, "rb") as image:
        response = rekognition.detect_labels(Image={"Bytes": image.read()})

    labels = [label["Name"] for label in response["Labels"]]

    # Store metadata in S3 as JSON
    metadata = {"image": key, "labels": labels}
    s3.put_object(
        Bucket=output_bucket,
        Key=f"metadata/{key}.json",
        Body=json.dumps(metadata)
    )

    return {"statusCode": 200, "body": json.dumps(f"Processed {key}")}
```

Pillow isn't part of the Lambda Python runtime, so I used a prebuilt layer from the [Klayers](https://github.com/keithrozario/Klayers) project instead of packaging it myself.

## The infrastructure in Terraform

### Two buckets, on purpose

One bucket for input and one for output. With a single bucket, every resized image the function writes would be a new object, which would trigger the function again, which would write another image: an infinite loop that bills you per invocation.

```terraform
# S3
resource "aws_s3_bucket" "input_bucket" {
  bucket = "serverless-image-input-bucket"
}

resource "aws_s3_bucket" "output_bucket" {
  bucket = "serverless-image-out-bucket"
}
```

### The function

```terraform
# Lambda Function
resource "aws_lambda_function" "image_processor" {
  filename      = "lambda_function.zip"
  function_name = "image-processing-lambda"
  role          = aws_iam_role.lambda_role.arn
  handler       = "lambda_function.lambda_handler"
  runtime       = "python3.9"
  timeout       = 10

  source_code_hash = filebase64sha256("lambda_function.zip")

  layers = ["arn:aws:lambda:us-east-1:770693421928:layer:Klayers-p39-pillow:1"]

  environment {
    variables = {
      OUTPUT_BUCKET = aws_s3_bucket.output_bucket.id
    }
  }
}

resource "aws_lambda_permission" "allow_s3" {
  statement_id  = "AllowS3Invoke"
  action        = "lambda:InvokeFunction"
  principal     = "s3.amazonaws.com"
  function_name = aws_lambda_function.image_processor.function_name
  source_arn    = aws_s3_bucket.input_bucket.arn
}
```

### Permissions

The function's role needs to read the input bucket, write the output bucket, call Rekognition and write logs.

```terraform
resource "aws_iam_role" "lambda_role" {
  name = "lambda-image-processing-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action = "sts:AssumeRole"
      Effect = "Allow"
      Principal = {
        Service = "lambda.amazonaws.com"
      }
    }]
  })
}

resource "aws_iam_policy_attachment" "lambda_policy" {
  name       = "lambda-s3-rekognition-policy"
  roles      = [aws_iam_role.lambda_role.name]
  policy_arn = "arn:aws:iam::aws:policy/AmazonS3FullAccess"
}

resource "aws_iam_policy_attachment" "lambda_rekognition_policy" {
  name       = "lambda-rekognition-policy"
  roles      = [aws_iam_role.lambda_role.name]
  policy_arn = "arn:aws:iam::aws:policy/AmazonRekognitionFullAccess"
}

resource "aws_iam_role_policy" "logging" {
  name = "lambda-image-processing-logging-policy"
  role = aws_iam_role.lambda_role.name

  policy = jsonencode({
    Version = "2012-10-17",
    Statement = [{
      Effect   = "Allow",
      Action   = [
        "logs:CreateLogStream",
        "logs:PutLogEvents"
      ],
      Resource = ["arn:aws:logs:*:566027688242:log-group:*:log-stream:*"]
    }]
  })
}
```

To keep this demo short, I attached the AWS managed `AmazonS3FullAccess` and `AmazonRekognitionFullAccess` policies. They work, but they let the function read and delete every bucket in the account. A production version should grant only `s3:GetObject` on the input bucket, `s3:PutObject` on the output bucket, and `rekognition:DetectLabels`.

### The trigger

Every new object in the input bucket invokes the function. `depends_on` makes sure the function exists before S3 is told to call it.

```terraform
resource "aws_s3_bucket_notification" "s3_trigger" {
  bucket = aws_s3_bucket.input_bucket.id

  lambda_function {
    lambda_function_arn = aws_lambda_function.image_processor.arn
    events              = ["s3:ObjectCreated:*"]
  }

  depends_on = [aws_lambda_function.image_processor] # Ensure the lambda function is created first
}
```

## Deploying and testing

I deployed from my laptop with the Terraform CLI:

```sh
terraform fmt # Format main.tf to ensure consistency in syntax
terraform validate # Validate the configuration
terraform plan # Review what I'm about to deploy
terraform apply --auto-approve # Deploy main.tf
```

Then I checked that every resource was in the state:

```sh
terraform state list
```
![Output of terraform state list](/images/rekognition/terraformstatelist.png#center)

To test, I uploaded a photo of an animal to the input bucket. Within a few seconds, the resized image and its metadata file were in the output bucket, and the run showed up in the function's CloudWatch logs.

![The output bucket with the resized image and its metadata](/images/rekognition/s3output.png#center)

## What I'd change

- **Least-privilege IAM**, as described above.
- **Keep the aspect ratio.** `img.resize((300, 300))` stretches non-square photos. `img.thumbnail((300, 300))` shrinks them to fit instead.
- **Handle every record and odd file names.** The function only reads the first record in the event, and object keys arrive URL-encoded, so a file name with spaces fails. Looping over `event["Records"]` and decoding the key with `urllib.parse.unquote_plus` fixes both.
- **A current runtime.** Python 3.9 is past its end of support on Lambda, so the function and the layer should move to a newer version.
- **Use more of Rekognition.** `DetectLabels` returns confidence scores and bounding boxes that I threw away. Keeping them, or adding `DetectText` and `DetectFaces`, would make the metadata far more useful.

## Resources

- [Klayers](https://github.com/keithrozario/Klayers): prebuilt Lambda layers for Python packages
- [Rekognition with Lambda](https://docs.aws.amazon.com/rekognition/latest/customlabels-dg/ex-lambda.html) (AWS docs)
