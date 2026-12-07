# Publishing a post on www.nvo.one

Pushing to the `publish` branch publishes the site. The GitHub Action builds it with
Hugo 0.122.0 and syncs it to S3, then clears the CloudFront cache. It takes about 30 seconds.

## One-time setup (Mac)

```bash
brew install hugo            # any recent version works for local preview
git clone --recurse-submodules https://github.com/nhatvo1502/MyPaperModSite.git
cd MyPaperModSite
```

## Write a post

```bash
git pull
hugo new posts/my-new-post.md   # creates content/posts/my-new-post.md with draft: true
```

Put images in `static/images/my-new-post/` and reference them as
`![alt text](/images/my-new-post/picture.png)`.

## Preview

```bash
hugo server -D        # http://localhost:1313, drafts included
```

## Publish

1. In the post's front matter, change `draft: true` to `draft: false`.
2. Commit and push:

```bash
git add content/posts/my-new-post.md static/images/my-new-post
git commit -m "Post: my new post"
git push origin publish
```

3. Check the run under GitHub → Actions → Deploy www.nvo.one, then open the site.

## Drafts

Posts with `draft: true` stay in the repo but are **not** published. Commit them
whenever you like. They go live only once you set `draft: false`.

## Unpublish or delete

Set the post back to `draft: true`, or delete the file, and push. The deploy removes
the page from the site. Bucket versioning keeps old copies for 30 days if you
need one back.
