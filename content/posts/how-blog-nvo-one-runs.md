---
title: 'How This Blog Runs: Hugo, GitHub Actions and a Private S3 Bucket Behind CloudFront'
date: 2026-12-08T09:00:00-08:00
draft: false
author: Nhat Vo
summary: 'A static blog on AWS for about $2 a month, deployed with GitHub OIDC instead of access keys, served from a private S3 bucket through CloudFront.'
categories:
    - AWS
    - GitHub Actions
    - Security
aliases:
    - /posts/007-website-hosting/
cover:
    image: '/images/how-blog-nvo-one-runs/architecture.png'
    alt: 'Architecture of blog.nvo.one'
---

This blog is a static Hugo site that costs about $2 a month to run on AWS. A `git push` builds and publishes it in about 30 seconds, with no AWS keys stored anywhere.

I first set it up in early 2024 with a public S3 bucket and an access key in GitHub. It worked, but it had the habits I'd flag in someone else's account. In December 2026 I rebuilt it properly. This post is how it runs now, and what I changed and why.

![Architecture of blog.nvo.one](/images/how-blog-nvo-one-runs/architecture.svg)

## The short version

- **Build:** Hugo with the PaperMod theme. Posts are Markdown files in a GitHub repo.
- **Deploy:** GitHub Actions on every push to the `publish` branch. It gets short-lived AWS credentials through OIDC.
- **Storage:** one private S3 bucket with versioning.
- **Delivery:** CloudFront with a TLS certificate from ACM, a small CloudFront Function, and security headers.
- **DNS:** Route 53. The domain is registered at GoDaddy, with its name servers pointed at Route 53.
- **Guardrails:** CloudTrail in every region and a $10 monthly budget alert.

## Publishing: GitHub Actions with OIDC

I write posts on my Mac and preview them with `hugo server -D`. When a post is ready, I set `draft: false` and push.

The workflow builds the site, then asks AWS for credentials. The interesting part is what it doesn't have: there is no `AWS_ACCESS_KEY_ID` secret. GitHub issues the job a signed OIDC token, and AWS trades it for temporary credentials for one IAM role.

```yaml
permissions:
  contents: read
  id-token: write # lets the job request an OIDC token

steps:
  - uses: aws-actions/configure-aws-credentials@v4
    with:
      role-to-assume: ${{ secrets.AWS_DEPLOY_ROLE_ARN }}
      aws-region: us-west-1

  - run: aws s3 sync "$BUILD_DIR" "s3://$SITE_BUCKET" --delete --no-progress

  - run: aws cloudfront create-invalidation --distribution-id "$CF_DISTRIBUTION_ID" --paths "/*"
```

The role's trust policy only accepts tokens from this repo's `publish` branch. A workflow on another branch, a fork, or another repo can't assume it.

```yaml
Condition:
  StringEquals:
    token.actions.githubusercontent.com:aud: sts.amazonaws.com
    token.actions.githubusercontent.com:sub: repo:nhatvo1502/MyPaperModSite:ref:refs/heads/publish
```

Its permissions are just as narrow: read, write and delete objects in the site bucket, and create invalidations on this one CloudFront distribution. If the role were ever misused, the worst case is a defaced blog, which versioning can roll back.

`--delete` on the sync matters too. Without it, a post I unpublish stays in the bucket and stays live.

## Serving: a private bucket behind CloudFront

The original setup used S3 static website hosting. That needs a public bucket, and the website endpoint only speaks HTTP, so CloudFront had to talk to it unencrypted.

Now the bucket blocks all public access. CloudFront reads it through an **Origin Access Control (OAC)**, and the bucket policy allows `s3:GetObject` only when the request comes from this distribution:

```json
"Principal": { "Service": "cloudfront.amazonaws.com" },
"Action": "s3:GetObject",
"Condition": {
  "StringEquals": {
    "AWS:SourceArn": "arn:aws:cloudfront::<account-id>:distribution/<distribution-id>"
  }
}
```

Turning off website hosting broke one thing I took for granted. Hugo writes pages as `/posts/my-post/index.html`, and the S3 website endpoint quietly served `index.html` for `/posts/my-post/`. The plain S3 endpoint doesn't. A short CloudFront Function now does that mapping on every request:

```js
if (uri.endsWith('/')) {
  request.uri = uri + 'index.html';
} else if (uri.split('/').pop().indexOf('.') === -1) {
  // no file extension: redirect to the trailing-slash URL
  return { statusCode: 301, statusDescription: 'Moved Permanently',
           headers: { location: { value: uri + '/' } } };
}
```

The same function sends `www.nvo.one` to `blog.nvo.one` with a 301 that keeps the path, so old links and search results still land on the right post.

A response headers policy adds HSTS, `X-Content-Type-Options`, `X-Frame-Options: DENY`, a referrer policy, and a `Permissions-Policy` that turns off camera, microphone and location. 403 and 404 errors from S3 return the site's own 404 page.

All three pieces (the OAC, the function and the headers policy) are in one CloudFormation template in the repo, so they are reviewed and versioned like the site itself.

## DNS and the domain

AWS can't register `.one` domains, so the domain lives at GoDaddy and its name servers point at a Route 53 hosted zone. `blog.nvo.one` is an alias A and AAAA record to CloudFront, so it works over IPv6 too.

The domain sends no email, so I said so in DNS: an SPF record of `v=spf1 -all`, a null MX record, and a DMARC policy of `reject`. That stops anyone from sending convincing mail as `@nvo.one`.

## Guardrails on the account

A small site still deserves a watched account:

- **CloudTrail** records management API calls in every region to a private, encrypted bucket. The first trail is free.
- **AWS Budgets** emails me at 80% of $10 actual spend, or when the month's forecast passes $10.
- **No long-lived keys.** The old deploy user and its access key are gone, the root user has no keys, and the admin user has MFA.

One lesson here: I had a CloudWatch billing alarm in us-west-1 for years. It could never fire, because billing metrics only exist in us-east-1. A budget is simpler and works in any region.

## What it costs

About $2 a month, most of it the Route 53 hosted zone. S3 storage, CloudFront traffic for a small blog, CloudTrail and the budget are all within free tiers or cost cents.

## What I'd still change

- **Infrastructure as code end to end.** The bucket, distribution and DNS records were created by hand in 2024. Importing them into Terraform or CloudFormation would make the whole site rebuildable from the repo.
- **Smarter invalidation.** Invalidating `/*` on every deploy is free at this scale, but invalidating only changed paths would be cleaner.
- **A Content Security Policy.** The comments widget loads third-party scripts, so a strict CSP needs some testing first.

The full workflow and templates are in the [site's repo](https://github.com/nhatvo1502/MyPaperModSite).
