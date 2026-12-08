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

# Private bucket behind CloudFront

Goal: the `www.nvo.one` bucket is no longer public. Only CloudFront distribution
`E5LTIUDGYVYXU` can read it, through an Origin Access Control (OAC). A
CloudFront Function does the `index.html` mapping the S3 website endpoint used
to do, and a response headers policy adds security headers. Do the steps in
order: the site stays up the whole time.

1. **Create the stack.** CloudFormation (us-west-2 is fine) → create stack
   `site-edge` from `site-edge.yaml`. Note the three outputs.
2. **Point CloudFront at the bucket's REST endpoint.** CloudFront →
   `E5LTIUDGYVYXU` → **Origins** → edit the origin:
   - Origin domain: `www.nvo.one.s3.us-west-1.amazonaws.com` (not the `s3-website` one)
   - Origin access: **Origin access control settings** → `www-nvo-one-oac`
   - Save. Ignore the bucket policy banner for now; step 4 does it.
3. **Edit the default behavior** (Behaviors → Default (*) → Edit):
   - Viewer protocol policy: Redirect HTTP to HTTPS (unchanged)
   - Response headers policy: `www-nvo-one-security-headers`
   - Function associations → Viewer request: CloudFront Functions →
     `www-nvo-one-index-rewrite`
   - Save. Then **Error pages** → create custom error responses for **403** and
     **404**: response page `/404.html`, HTTP response code **404**.
   - Wait until the distribution shows **Deployed**, and check the site.
4. **Lock the bucket.** S3 → `www.nvo.one` → **Permissions**:
   - Bucket policy: replace it with the policy below (fill in your account id).
   - Block public access: turn **on** all four settings.
   - Properties → Static website hosting: **Disable**.
5. **Versioning.** Properties → Bucket Versioning → **Enable**. Management →
   lifecycle rule `expire-old-versions`: permanently delete noncurrent versions
   after 30 days, and delete expired object delete markers.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowCloudFrontRead",
      "Effect": "Allow",
      "Principal": { "Service": "cloudfront.amazonaws.com" },
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::www.nvo.one/*",
      "Condition": {
        "StringEquals": {
          "AWS:SourceArn": "arn:aws:cloudfront::<ACCOUNT_ID>:distribution/E5LTIUDGYVYXU"
        }
      }
    }
  ]
}
```

Rollback: put the old origin (`www.nvo.one.s3-website-us-west-1.amazonaws.com`,
no OAC) back on the distribution and restore the public-read bucket policy.

The apex distribution (`nvo.one` → redirect to www) keeps its empty redirect
bucket; it holds no content, so it is left as is.

# Moving the blog to blog.nvo.one

The blog now lives at `blog.nvo.one`. `www.nvo.one` and `nvo.one` redirect to it
with a 301 that keeps the path, so old links and search results carry over.
The bucket keeps its old name `www.nvo.one`; with OAC the name doesn't matter.
The `*.nvo.one` certificate already covers `blog.nvo.one`. Do the steps in order:

1. **Route 53.** Delete the unused `blog.nvo.one` hosted zone (it was never
   delegated). In the `nvo.one` zone, create `blog` as type **A**, Alias on →
   CloudFront distribution `d1gb1rdnv2g3yb.cloudfront.net`. Repeat as type **AAAA**.
2. **CloudFront.** `E5LTIUDGYVYXU` → General → Edit → Alternate domain names →
   add `blog.nvo.one` (keep `www.nvo.one`). Same certificate. Save and wait for
   **Deployed**. Check that https://blog.nvo.one loads.
3. **Merge the PR** that sets `baseURL: https://blog.nvo.one/`. The deploy
   rebuilds every link, the RSS feed and the sitemap for the new name.
4. **Update the `site-edge` stack** (CloudFormation → `site-edge` → Update →
   replace template with `site-edge.yaml`). The function now sends
   `www.nvo.one` requests to `blog.nvo.one`. AutoPublish puts it live.
5. **Apex.** S3 → bucket `nvo.one` → Properties → Static website hosting → Edit →
   redirect host name `blog.nvo.one`, protocol https.
6. **Disqus.** Admin → Settings → Advanced → Trusted domains: add `blog.nvo.one`.
   Then Moderation → Tools → Migration Tools → Domain migration: from
   `www.nvo.one` to `blog.nvo.one`, so existing comments follow their posts.

Rollback: revert the PR, and update `site-edge` with the previous template.
