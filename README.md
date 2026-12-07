# Clone
```bash
git clone https://github.com/nhatvo1502/MyPaperModSite.git
```

# Install Hugo + Papermod submodel
Only required for running server locally
```bash
git submodule update --init --recursive
sudo snap install hugo
```

# Run hugo local (-D for draft)
```bash
hugo server -D
```

# Posting
See `POSTING.md` for the full write, preview and publish routine.

Pushing to the `publish` branch triggers the Deploy workflow. It builds the site with Hugo, syncs it to S3 and clears the CloudFront cache. AWS access uses GitHub OIDC with a site-only role; see `infra/README.md`.
