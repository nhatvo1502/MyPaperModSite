---
title: 'Automating the AWS IAM Credential Report with GitHub Actions and OIDC'
date: 2026-12-08T09:30:00-08:00
draft: false
author: Nhat Vo
summary: 'A weekly GitHub Actions job that generates the IAM credential report, flags users without MFA, and stores the CSV in a private S3 bucket, with no AWS keys in GitHub.'
categories:
    - AWS
    - GitHub Actions
    - Security
cover:
    image: '/images/aws-credential-report/architecture.png'
    alt: 'Architecture: a weekly GitHub Actions job assumes an IAM role through OIDC, generates the credential report and stores it in a private S3 bucket'
---

The IAM credential report is a CSV that lists every user in an AWS account with the state of their password, MFA and access keys: when each was last used and when each key was last rotated. It's one of the quickest ways to spot a forgotten user or a key that hasn't been rotated in years. It is also easy to forget to look at it.

This job generates the report every Monday, prints any console users without MFA, and saves the CSV to a private S3 bucket. GitHub signs in to AWS through OIDC, so there are no access keys to leak or rotate.

I first built this in January 2024, inspired by a friend's idea. That version worked on paper but had two problems I only understood later, and fixing them is most of this post.

## What was wrong with the first version

**It uploaded an empty file.** Every `run:` step in GitHub Actions starts a new shell. My first workflow saved the report into a shell variable in one step and decoded it in the next, where the variable no longer existed. The job went green and uploaded an empty CSV.

```yaml
# 2024 version: report_content is empty in the second step
- name: Retrieve report
  run: report_content=$(aws iam get-credential-report --query 'Content' --output text)

- name: Decode report
  run: report_text=$(echo "$report_content" | base64 -d)
```

The fix is to keep the commands that share data in one step, or pass values between steps with `$GITHUB_ENV` or step outputs.

**It used a long-lived access key.** I created an IAM user, generated an access key, and stored it in GitHub secrets. That key never expires, works from anywhere, and has to be rotated by hand. For a job whose whole purpose is to find stale keys, that is a little ironic.

## The setup now

![Architecture: a weekly GitHub Actions job assumes an IAM role through OIDC, generates the credential report and stores it in a private S3 bucket](/images/aws-credential-report/architecture.svg)

### 1. An OIDC role that only this workflow can use

GitHub can issue each workflow run a short-lived OIDC token. AWS trusts that token through an IAM identity provider for `token.actions.githubusercontent.com`, and swaps it for temporary credentials for one role. The provider is created once per account.

The role's trust policy only accepts tokens from one repository and branch:

```json
{
  "Effect": "Allow",
  "Principal": {
    "Federated": "arn:aws:iam::<account-id>:oidc-provider/token.actions.githubusercontent.com"
  },
  "Action": "sts:AssumeRoleWithWebIdentity",
  "Condition": {
    "StringEquals": {
      "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
      "token.actions.githubusercontent.com:sub": "repo:<owner>/<repo>:ref:refs/heads/main"
    }
  }
}
```

### 2. Only the permissions the job needs

The role can generate and read the credential report, and write into one folder of one bucket. Nothing else.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["iam:GenerateCredentialReport", "iam:GetCredentialReport"],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": "s3:PutObject",
      "Resource": "arn:aws:s3:::<report-bucket>/credential-reports/*"
    }
  ]
}
```

The two IAM actions don't support resource-level permissions, so `"*"` is required there. The S3 permission is scoped to a prefix.

### 3. A private bucket for the reports

The report names every user in the account and shows which ones have weak spots, so treat it as sensitive. The bucket blocks all public access and encrypts objects by default, and a lifecycle rule deletes reports after a year. I don't upload the CSV as a workflow artifact either: on a public repository, anyone could download it.

### 4. The workflow

```yaml
name: IAM credential report

on:
  workflow_dispatch:
  schedule:
    - cron: "0 15 * * 1" # Mondays, 15:00 UTC

permissions:
  id-token: write # lets the job request an OIDC token
  contents: read

jobs:
  report:
    runs-on: ubuntu-latest
    env:
      REPORT_BUCKET: ${{ vars.REPORT_BUCKET }}
    steps:
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ secrets.AWS_REPORT_ROLE_ARN }}
          aws-region: us-east-1

      - name: Generate, check and upload the report
        run: |
          set -euo pipefail

          # Ask for a fresh report and wait until AWS says it is ready
          until [ "$(aws iam generate-credential-report --query State --output text)" = "COMPLETE" ]; do
            sleep 2
          done

          # The report comes back base64-encoded
          aws iam get-credential-report --query Content --output text | base64 -d > report.csv

          # Console users without MFA (column 4 = password_enabled, 8 = mfa_active)
          echo "Users with a console password and no MFA:"
          awk -F, 'NR > 1 && $4 == "true" && $8 == "false" { print " - " $1 }' report.csv

          aws s3 cp report.csv "s3://${REPORT_BUCKET}/credential-reports/$(date -u +%F).csv"
```

A few details that matter:

- **`permissions: id-token: write`** is what lets the job request the OIDC token. Without it, the credentials step fails.
- **Polling instead of `sleep 5`.** `generate-credential-report` returns `STARTED`, `INPROGRESS` or `COMPLETE`. Waiting for `COMPLETE` works whether the report takes one second or thirty.
- **One step, `set -euo pipefail`.** The variables live in one shell, and any failed command fails the job instead of uploading a bad file.
- **A dated file name** keeps a history, so I can see when a user or key first appeared.

## What I learned

The first version taught me how GitHub Actions really runs steps. The second taught me to keep credentials out of CI altogether. OIDC is a one-time setup, and after it there is no secret in GitHub that could leak, and nothing to rotate.

## What I'd add next

- **Alerts instead of logs.** Post the MFA list and any access key older than 90 days to email or Slack, and fail the job when there are findings.
- **Every account at once.** In an AWS Organization, the same job can assume a read-only role in each member account.
- **AWS-native options.** IAM Access Analyzer's unused access findings and AWS Config rules such as `access-keys-rotated` and `iam-user-mfa-enabled` cover the same ground continuously. This job is still a cheap, readable starting point.

The original 2024 workflow is in [this repo](https://github.com/nhatvo1502/Credential-Report), kept as it was for comparison.
