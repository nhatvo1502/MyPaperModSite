# Deploy access for www.nvo.one

The deploy workflow (`.github/workflows/Deploy.yml`) gets short-lived AWS
credentials through GitHub OIDC. No AWS access keys are stored in GitHub.

## One-time setup

1. In the AWS console, open **CloudFormation → Create stack → With new resources**,
   upload `github-deploy-role.yaml`, name the stack `nvo-one-site-deploy`, keep the
   default parameters, tick the IAM acknowledgement and create it.
   (CLI: `aws cloudformation deploy --template-file infra/github-deploy-role.yaml --stack-name nvo-one-site-deploy --capabilities CAPABILITY_NAMED_IAM --region us-east-1`)
2. Copy the stack output `DeployRoleArn`.
3. In GitHub, **Settings → Secrets and variables → Actions**, add a secret
   `AWS_DEPLOY_ROLE_ARN` with that ARN.
4. Merge this change and run the workflow once (Actions → Deploy → Run workflow).
5. When the deploy succeeds, delete the GitHub secrets `AWS_ACCESS_KEY_ID`,
   `AWS_SECRET_ACCESS_KEY` and `AWS_CF_DIST_ID` (no longer used), then deactivate and later delete the access key of IAM
   user `cli-nvo.one`.

## What the role can do

- Trusted only by `repo:nhatvo1502/MyPaperModSite:ref:refs/heads/publish`
- List, read, write and delete objects in the `www.nvo.one` bucket
- Create invalidations on CloudFront distribution `E5LTIUDGYVYXU` only

# Account monitoring

`monitoring.yaml` turns on two things:

- **CloudTrail trail `account-trail`:** records management API calls in every region to a private, encrypted S3 bucket (`cloudtrail-logs-<account id>`), with log file validation. Logs expire after 365 days. The first management-event trail is free; S3 storage is a few cents a month.
- **Budget `monthly-total`:** $10 a month. It emails you when actual spend passes 80% ($8), or when the month's forecast passes $10.

## Setup

1. In the AWS console, switch the region to **US East (N. Virginia) us-east-1**.
2. **CloudFormation → Create stack → With new resources**, upload `monitoring.yaml`, name the stack `account-monitoring`.
3. Enter your email for `AlertEmail` and keep the other defaults. Create the stack.
4. AWS Budgets sends no confirmation email; alerts arrive from `aws-budgets@...`.
5. Delete the old `BillingAlarm` CloudWatch alarm in us-west-1. Billing metrics only exist in us-east-1, so it can never fire.

The email address is a stack parameter on purpose, so it never lands in this public repo.
