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
