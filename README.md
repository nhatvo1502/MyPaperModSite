# blog.nvo.one

Source for my personal blog, **https://blog.nvo.one**: write-ups of the cloud, DevOps and self-hosting projects I build. It's a static [Hugo](https://gohugo.io/) site with the [PaperMod](https://github.com/adityatelange/hugo-PaperMod) theme, hosted on AWS for about $2 a month and deployed by GitHub Actions without any stored AWS keys.

How it all fits together is written up in [How This Blog Runs](https://blog.nvo.one/posts/how-blog-nvo-one-runs/).

![Architecture of blog.nvo.one](static/images/how-blog-nvo-one-runs/architecture.png)

## At a glance

| | |
| --- | --- |
| **Site** | Hugo 0.171.1 + PaperMod, auto light/dark theme, Projects page with live search and tech filter |
| **Hosting** | Private S3 bucket behind CloudFront (Origin Access Control), `*.nvo.one` ACM certificate, Route 53 |
| **Deploy** | Push to `publish` → GitHub Actions builds with Hugo, syncs to S3 (`--delete`) and invalidates CloudFront in about 30 seconds |
| **AWS access** | GitHub OIDC into a site-only IAM role (`nvo-one-site-deploy`); no access keys in GitHub |
| **Monitoring** | CloudTrail in all regions + a $10/month budget alert |
| **Cost** | About $2/month |

## Security

- **Keyless deploys.** The workflow assumes an IAM role through GitHub OIDC. The role trusts only the `publish` branch of this repo, and can only write to the site bucket and invalidate this one distribution.
- **Private bucket.** Public access is blocked and static website hosting is off. Only CloudFront can read the bucket, through OAC.
- **Edge.** A CloudFront Function maps clean URLs to `index.html` and 301-redirects `www.nvo.one` to `blog.nvo.one`. A response headers policy adds HSTS and other security headers.
- **Recoverable.** Bucket versioning with noncurrent versions expiring after 30 days.
- **Domain can't send mail.** `nvo.one` has no email, so SPF `-all`, a null MX and DMARC `p=reject` stop anyone spoofing it.
- **Nothing secret in the repo.** Alert email and role ARN are stack parameters or GitHub secrets.

## December 2026 polish

The blog was first set up in early 2024 with a public bucket and a long-lived access key. In December 2026 I reviewed and rebuilt it end to end:

- **Infrastructure:** OIDC deploy role (#1, #2), CloudTrail and budget alert (#3), private bucket behind CloudFront with security headers and versioning (#4), drafts that really stay drafts (#5), PaperMod and Hugo upgrade (#6), move to `blog.nvo.one` with redirects (#7), cache headers so browsers never show a stale page (#16).
- **Content:** cut outdated posts and fixed live issues (#8), rewrote About me (#9), new post on how the blog runs (#10), reworked every older post (#11, #12, #13), new post on self-hosting Vaultwarden (#14).
- **Design:** new home intro, Projects page, cover diagrams and accent color (#15), one searchable Projects list with a multi-tech filter (#17, #19), Vaultwarden cover and code links (#20, #21, #22), cleaner footer and menu (#18, #23).

Next up: more new posts, now that publishing is a quick `git push`.

## Repository layout

```
content/posts/   blog posts (Markdown)
content/         About me and other pages
data/            projects.yaml: the Projects page list
static/images/   post images and covers
layouts/         theme overrides
assets/          custom CSS
infra/           CloudFormation: deploy role, monitoring, CloudFront edge (see infra/README.md)
themes/PaperMod  theme (git submodule)
```

## Run it locally

```bash
git clone --recurse-submodules https://github.com/nhatvo1502/MyPaperModSite.git
cd MyPaperModSite
brew install hugo        # or: sudo snap install hugo (match Hugo 0.171.x)
hugo server -D           # http://localhost:1313, drafts included
```

## Publish a post

See [POSTING.md](POSTING.md) for the full write, preview and publish routine. In short: `hugo new posts/my-post.md`, write it, add it to `data/projects.yaml`, set `draft: false` and push to `publish`.
