---
title: "Deploying a Flask Notes App to AWS ECS with Terraform and GitHub Actions"
summary: 'A Flask notes app taken from my laptop to ECS Fargate and RDS MySQL in five stages: Docker, the AWS console, Terraform, then a GitHub Actions pipeline with OIDC.'
categories:
    - AWS
    - Terraform
    - GitHub Actions
    - Python
date: 2025-03-07T07:54:28-08:00
draft: false
author: Nhat Vo
cover:
    image: '/images/nnote/python-website.drawio.png'
    alt: 'Architecture of the Flask notes app on ECS Fargate and RDS'
    dark: true
---

![image](/images/nnote/python-website.drawio.png)

I wanted to take a small web app all the way from my laptop to a repeatable cloud deployment. The result is **Nnote**, a Flask notes app running on ECS Fargate with an RDS MySQL database. One GitHub Actions run builds the infrastructure with Terraform, builds the Docker image, and deploys it, with no AWS keys stored in GitHub.

The idea came from a conversation with my friend Terry Duong in Australia, who suggested a lightweight framework like Flask. Thanks, Terry, for the push and the support.

The code is on [GitHub](https://github.com/nhatvo1502/python-website).

## Game plan

I split the project into five stages, each building on the last:

1. **Create the app:** a Flask notes app, plus a password reset feature I added.
2. **Run it locally:** MySQL, Gunicorn and Docker on my own machine.
3. **Deploy by hand:** RDS, ECR and ECS through the AWS console, to learn each piece.
4. **Deploy with Terraform:** the same resources, as code.
5. **Automate it:** GitHub Actions runs Terraform, builds and pushes the image, and redeploys the service.

The sources I used are listed at the end.

## Stage 1: Creating Nnote

I started from Tech With Tim's detailed [Flask tutorial](https://www.youtube.com/watch?v=dam0GPOAvVI).

I used a **Python virtual environment** and tracked dependencies in `requirements.txt`, which makes the Docker image easy to build later.

```bash
python -m venv .\venv
.\venv\Scripts\activate

pip freeze > requirements.txt
```

Once I was comfortable with Flask, I challenged myself to add a feature of my own: a **password reset** page.

First, I added a link to the navbar in `base.html`:

```html
<!--website/templates/base.html-->
<div class="collapse navbar-collapse" id="navbar">
  <div class="navbar-nav">
    {% if user.is_authenticated %}
    <a class="nav-item nav-link" id="home" href="/">Home</a>
    <a class="nav-item nav-link" id="resetPassword" href="/reset-password"
      >Reset Password</a
    >
    <a class="nav-item nav-link" id="logout" href="/logout">Logout</a>
    {% else %}
    <a class="nav-item nav-link" id="login" href="/login">Login</a>
    <a class="nav-item nav-link" id="signUp" href="/sign-up">Sign Up</a>
    {% endif %}
  </div>
</div>
```

Then, I created a new page, `reset_password.html`:

```html
<!--website/templates/reset_password.html-->
{% extends "base.html" %} {% block title %}Reset Password{% endblock %} {% block
content %}
<form method="POST">
  <h3 align="center">Reset Password</h3>
  <div class="form-group">
    <label for="password1">Current Password</label>
    <input
      type="password"
      class="form-control"
      id="current_password"
      name="current_password"
      placeholder="Enter current password"
    />
  </div>
  <div class="form-group">
    <label for="password2">New Password</label>
    <input
      type="password"
      class="form-control"
      id="new_password1"
      name="new_password1"
      placeholder="Enter new password"
    />
  </div>
  <div class="form-group">
    <label for="password2">New Password (Confirm)</label>
    <input
      type="password"
      class="form-control"
      id="new_password2"
      name="new_password2"
      placeholder="Re-enter new password"
    />
  </div>
  <br />
  <button type="submit" class="btn btn-primary">Submit</button>
</form>
{% endblock %}
```

Finally, I added a route to `auth.py` to handle the logic:

```python
#website/auth.py
@auth.route('/reset-password', methods=['GET', 'POST'])
def reset_password():
	if request.method == 'POST':
		current_password = request.form.get('current_password')
		new_password1 = request.form.get('new_password1')
		new_password2 = request.form.get('new_password2')

		if check_password_hash(current_user.password, current_password) == False:
			flash('Incorrect password!', category='error')
		else:
			if len(new_password1) < 7:
				flash('Password must be at least 7 characters.', category='error')
			elif new_password1!=new_password2:
				flash('Password don\'t match', category='error')
			else:
				current_user.password = generate_password_hash(new_password1, method='pbkdf2:sha256')
				db.session.commit()
				flash('Password  reset succesfully! Please login again.')
				logout_user()
				return redirect(url_for('auth.login'))
	return render_template('reset_password.html', user=current_user)
```

## Stage 2: Hosting Locally

### 2a. Database

The tutorial uses SQLite, which is great for a small project but is a file on disk, not a managed database. I switched to MySQL [¹](#ref1) because it's free, familiar, and available on Amazon RDS.

I installed [MySQL](https://dev.mysql.com/downloads/installer/) and [MySQL Workbench](https://dev.mysql.com/downloads/workbench/) locally, with a throwaway password for local testing only:

_Username:_ `root` \
_Password:_ `password` \
![image](/images/nnote/mysqlworkbench.png)

To point the app at MySQL, I changed the SQLAlchemy connection string and used `sqlalchemy_utils` to create the database on first run:

```bash
pip install sqlalchemy_utils
```

Then I updated `__init__.py`:

```python
#website/__init__.py
from sqlalchemy_utils import database_exists, create_database

#------------------------------------------------------------------

db = SQLAlchemy()
DB_USERNAME = "root"
DB_PASSWORD = "password"
DB_HOST = "host.docker.internal" # run from inside Docker
DB_NAME = "nnote_database"

#------------------------------------------------------------------

def create():
	app = Flask(__name__)
	app.config['SECRET_KEY'] = 'mysecretkey'
	url = f"mysql+pymysql://{DB_USERNAME}:{DB_PASSWORD}@{DB_HOST}/{DB_NAME}"
	app.config['SQLALCHEMY_DATABASE_URI'] = url

#------------------------------------------------------------------

def create_db(url, app):
    # Check if the database exists, if not, create it
    print('create_database is running')
    if not database_exists(url):
        create_database(url)
        # Use the app context to create all tables
        with app.app_context():
            db.create_all()
            print('Created Database!')
```

A quick test to see if the app can reach the database:

```bash
python .\main.py
```

It connected to the local MySQL database and created the two tables I expected, `user` and `note`.
![image](/images/nnote/localdb-test1.png)

Next, the Docker image. But first, a production web server.

### 2b. Gunicorn and Docker

Flask's built-in server is meant for development and doesn't handle concurrent traffic well. Gunicorn [²](#ref2) is the usual production WSGI server for Flask.

Install it and update the requirements:

```bash
pip install gunicorn
```

```bash
pip freeze > requirements.txt
```

Then I installed [Docker](https://docs.docker.com/desktop/setup/install/windows-install/) and wrote a `Dockerfile` in the project root that starts the app with Gunicorn:

```Dockerfile
FROM python:3.11

WORKDIR /app

COPY . .

RUN pip3 install -r requirements.txt

EXPOSE 5000

CMD ["gunicorn", "-b", "0.0.0.0:5000", "website:create_app()"]
```

### 2c. Testing

Build and run the container:

```bash
docker build -t nnote-app .
docker run -p 5000:5000 nnote-app
```

The image built, and because the container's port 5000 is mapped to port 5000 on my machine, the app is at `http://localhost:5000`.
![image](/images/nnote/docker2.png)

Stage 2 done. Next, AWS.

## Stage 3: Hosting on AWS using Console

### 3a. Building it in the console

On AWS the app needs a MySQL database on RDS, a container registry (ECR) for the image, and an ECS cluster on Fargate. In ECS, a task definition describes the container, and a service keeps one copy of it running.

**Database**

1. Create a **MySQL db** by navigating to _AWS Console_ -> _Amazon RDS_ -> Select _Create database_
2. Configure:
   - Engine options = `MySQL`
   - Templates = `Free tier`
   - Master username = `admin`
   - Master password = `password`
   - Public access = `Yes`
3. Click _Create database_
4. Once the database was up, I copied its `endpoint` from the RDS console and tested the connection with **MySQL Workbench**.

![image](/images/nnote/aws-rds-1.png)

5. Updated the app with the RDS endpoint and credentials:

```python
#website/__init__.py
#------------------------------------------------------------------

db = SQLAlchemy()
DB_USERNAME = "admin"
DB_PASSWORD = "password"
DB_HOST = "AWS-RDS-Endpoint" # run from inside Docker
DB_NAME = "nnote_database"

#------------------------------------------------------------------

def create():
	app = Flask(__name__)
	app.config['SECRET_KEY'] = 'mysecretkey'
	url = f"mysql+pymysql://{DB_USERNAME}:{DB_PASSWORD}@{DB_HOST}/{DB_NAME}"
	app.config['SQLALCHEMY_DATABASE_URI'] = url
```

**ECR**

1. To create an **Elastic Container Registry** repository [³](#ref3), navigate to _AWS Console_ -> _Amazon Elastic Container Registry_ -> _repository_ -> _Create repository_
2. Configure:
   - Repository name = `nnote-ecr/app`
   - Image tag mutability = `Mutable`
   - Encryption = `AES-256`
3. _Create_
4. Open the repo -> _View push commands_, and follow AWS's instructions to push the local image
   ![image](/images/nnote/ecr-push.png)
5. Copy the repo URI for the task definition

**ECS Cluster**

1. Navigate to _AWS Console_ -> _Amazon Elastic Container Service_ -> _Create cluster_
2. Configure:
   - Cluster name = `nnote-us-east-1-cluster`
   - Infrastructure = `AWS FarGate`
3. _Create_

**ECS Task definition**

1. In _AWS Elastic Container Service_ Console -> _Task Definition_
2. Configure - Infrastructure:
   - Task definition family = `nnote-td`
   - Launch Type = `AWS FarGate`
   - Task execution role = `ecsTaskExecutionRole`
3. Configure - Container - 1:
   - Name = `nnote-container`
   - Image URI = `<ECR repo URI>:latest`
   - Essential container = `Yes`
   - Container port = `80`

**ECS Cluster Service**

1. From _AWS Elastic Container Service_ console -> _Cluster_
2. Click on our cluster `nnote-us-east-1-cluster` -> under _Services_ tab -> _Create_
3. Configure:
   - Launch type = `FARGATE`
   - Application type = `Service`
   - Family = `nnote-td`
   - Service name = `nnote-service`
4. _Create_

If everything works, the service shows 1/1 tasks running shortly.

![image](/images/nnote/ecs-service-1-wait.png)

Nothing good comes easily. Something was wrong with my image and it caused my task to exit. Time for some troubleshooting.
![image](/images/nnote/ecs-service-1-error.png)
![image](/images/nnote/ecs-service-1-error-1.png)

### 3b. Debug

I ran the same image locally with `docker run` and got this error:
![image](/images/nnote/ecs-service-1-error-2.png)

`Access denied for user 'root'@'x.x.x.x'` gave it away: the image was still logging in as my local `root` user instead of the RDS `admin` user. I fixed the credentials in `__init__.py`, rebuilt the image, and it ran locally.
![image](/images/nnote/ecs-service-1-error-fixed.png)

I pushed the new image to ECR and redeployed the service:

1. Navigate _AWS Elastic Container Service_ console -> Cluster
2. _nnote-us-east-1-cluster_ -> _Services_ -> _nnote-service_
3. Switch to _Tasks_ tab -> Under _Update service_ drop-down arrow > select _Force new deployment_

Fingers crossed...
![image](/images/nnote/ecs-service-2-wait.png)

This time the task stayed up and connected to the database.
![image](/images/nnote/ecs-service-2-success.png)

### 3c. Testing

To test the app, I needed the task's public IP address:

1. Amazon _Elastic Container Service_ -> _Clusters_ -> _nnote-us-east-1-cluster_ -> _Services_ -> _nnote-service_
2. Switch to _Tasks_ tab -> Select task -> switch to _Networking_
3. Copy Public Ip address
4. Open `http://<public-ip>:5000` in a browser

The login screen loaded!
![image](/images/nnote/stage2-complete-1.png)

Signing up...
![image](/images/nnote/stage2-complete-1-sign-up.png)

...and adding a note:
![image](/images/nnote/stage2-complete-1-note.png)

Both rows showed up in RDS when I checked from MySQL Workbench with `SELECT * FROM nnote_database.user`:
![image](/images/nnote/stage2-complete-1-db-user.png)

and `SELECT * FROM nnote_database.note`:
![image](/images/nnote/stage2-complete-1-db-note.png)

It worked, but it took a lot of clicking, and the credentials were hardcoded in the image. Stages 4 and 5 fix the first problem and move the credentials out of the code.

## Stage 4: Hosting on AWS using Terraform

Next I rebuilt Stage 3 with Terraform: the VPC, RDS, ECR, the ECS cluster, task definition and service. At this point I still built and pushed the image by hand. I also replaced the default VPC with my own in `network.tf`:

```hcl
# terraform/network.tf
resource "aws_vpc" "nnote" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true

  tags = {
    Name = var.vpc_name
  }
}

resource "aws_internet_gateway" "nnote" {
  vpc_id = aws_vpc.nnote.id

  tags = {
    Name = "nnote_igw"
  }
}

resource "aws_subnet" "s1" {
  vpc_id            = aws_vpc.nnote.id
  cidr_block        = var.s1_cidr
  availability_zone = var.s1_az

  tags = {
    Name = "nnote_vpc_s1"
  }
}

resource "aws_subnet" "s2" {
  vpc_id            = aws_vpc.nnote.id
  cidr_block        = var.s2_cidr
  availability_zone = var.s2_az

  tags = {
    Name = "nnote_vpc_s2"
  }
}

resource "aws_route_table" "nnote" {
  vpc_id = aws_vpc.nnote.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.nnote.id
  }

  tags = {
    Name = "nnote_rt"
  }

  depends_on = [aws_internet_gateway.nnote]
}

resource "aws_route_table_association" "assoc1" {
  route_table_id = aws_route_table.nnote.id
  subnet_id      = aws_subnet.s1.id
}

resource "aws_route_table_association" "assoc2" {
  route_table_id = aws_route_table.nnote.id
  subnet_id      = aws_subnet.s2.id
}
```

with the values in `variables.tf`:

```hcl
# terraform/variables.tf
# NETWORK
variable "vpc_name" {
  default = "nnote_vpc"
  type    = string
}

variable "vpc_cidr" {
  default = "10.0.0.0/16"
  type    = string
}

variable "s1_cidr" {
  default = "10.0.1.0/24"
  type    = string
}

variable "s1_az" {
  default = "us-east-1a"
  type    = string
}

variable "s2_cidr" {
  default = "10.0.2.0/24"
  type    = string
}

variable "s2_az" {
  default = "us-east-1b"
  type    = string
}

variable "vpc_sg_name" {
  default = "nnote_vpc_sg"
  type    = string
}
```

This stage went smoothly, so on to the last one.

## Stage 5: Automate deployment with GitHub Actions

The goal: anyone can fork the repo, add a few secrets, and deploy the whole stack with one workflow run.

### 5a. The workflow

1. **Check out the repo** on the runner
2. **Sign in to AWS with OIDC**, no stored keys
3. **Create an S3 bucket** for the Terraform state
4. **Apply Terraform**
5. **Capture the Terraform outputs**
6. **Log in to ECR**
7. **Build and push the Docker image**
8. **Force a new ECS deployment**
9. **Tear down on failure**, so a failed test run doesn't leave resources behind

**AWS OIDC**

I read [⁴](#ref4) [⁵](#ref5) to set up the AWS OIDC role. It is straightforward, so I won't document every step. In AWS IAM, you add GitHub as an OIDC identity provider and create a role that trusts your repository. No long-lived AWS keys are stored in GitHub.

**Database secrets**

`deploy.yml` reads `DB_NAME`, `DB_USERNAME` and `DB_PASSWORD` from GitHub Actions secrets, so they are no longer in the code.

To set them up:

1. Open your GitHub repo
2. Go to _Settings_ > _Secrets and variables_ > _Actions_
3. Add three secrets with exactly these names:
   - `DB_NAME`= _your-db-name_ (any name works)
   - `DB_USERNAME` = _your-db-username_
   - `DB_PASSWORD` = _your-db-password_

**Passing the RDS endpoint to the image**

The image also needs the database host, which only exists after Terraform creates RDS. I added it as a Terraform output and exported it into the job's environment:

```hcl
# terraform/output.tf
output "db_endpoint" {
  value = aws_db_instance.nnotedb.endpoint
}
```

I also output `ecr_uri`, `cluster_arn`, `service_name` and `region`, which the later steps use to log in to ECR, push the image and redeploy the service.

```bash
# .github/workflows/deploy.yml
- name: Export Terraform output
        id: tf
        if: success()
        run: |
          echo "TF_EURI=$(terraform output -raw ecr_uri)" >> $GITHUB_ENV
          echo "TF_CARN=$(terraform output -raw cluster_arn)" >> $GITHUB_ENV
          echo "TF_SN=$(terraform output -raw service_name)" >> $GITHUB_ENV
          echo "TF_REGION=$(terraform output -raw region)" >> $GITHUB_ENV
          HOST=$(echo "$(terraform output -raw db_endpoint)" | cut -d ':' -f1)
          echo "TF_ENDPOINT=$HOST" >> $GITHUB_ENV
        working-directory: ./terraform
```

**Login AWS ECR**

```yml
- name: Log in to ECR
	run: aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin $TF_EURI
```

**Build and push the image**, passing in the four database values:

```yml
- name: Build Docker
	run: |
		docker build \
		--build-arg DB_USERNAME=${{ secrets.DB_USERNAME }} \
		--build-arg DB_PASSWORD=${{ secrets.DB_PASSWORD }} \
		--build-arg DB_NAME=${{ secrets.DB_NAME }} \
		--build-arg DB_HOST=${{ env.TF_ENDPOINT }} \
		-t nnote-app .
- name: Tag Docker
	run: docker tag nnote-app:latest $TF_EURI:latest

- name: Push Docker
	run: docker push $TF_EURI:latest
```

**Redeploy the service**

```yml
- name: Force Redeployment ECS
	run: aws ecs update-service --cluster $TF_CARN --service $TF_SN --force-new-deployment --region $TF_REGION
```

**Tear down on failure**

```yml
- name: Auto clean up if Apply failed
	if: failure()
	run: |
		terraform destroy --auto-approve -var='db_name="a"' -var='db_password="b"' -var='db_username="c"'
		aws s3 rm s3://nnote-tfstate-031225 --recursive
		aws s3 rb s3://nnote-tfstate-031225 --force
	working-directory: ./terraform
```

### 5b. What broke

Two issues took most of my time.

**Issue 1: the endpoint included the port.** The RDS `endpoint` output is `host:3306`, and the app adds its own port, so the connection string was invalid. The fix was to cut everything after the colon:

```yml
# .github/workflows/deploy.yml
HOST=$(echo "$(terraform output -raw db_endpoint)" | cut -d ':' -f1)
echo "TF_ENDPOINT=$HOST" >> $GITHUB_ENV
```

**Issue 2: the app only worked after I dropped the database by hand.** The cause was in my own `create_db()`: it creates the tables only when the database doesn't exist yet. Because Terraform passed `db_name`, RDS created an empty `nnote_database` up front, so the app saw that it existed and never created the tables. Removing `db_name` from the RDS resource lets the app create the database and its tables on first start.

Before:

```hcl
resource "aws_db_instance" "nnotedb" {
  db_name                = var.db_name
  allocated_storage      = 20
  engine                 = "mysql"
  engine_version         = "8.0"
  instance_class         = var.db_instance_class
  username               = var.db_username
  password               = var.db_password
  vpc_security_group_ids = [aws_security_group.nnote_vpc_sg.id]
  db_subnet_group_name   = aws_db_subnet_group.nnotedb.name
  skip_final_snapshot    = true
  publicly_accessible    = true
}
```

After:

```hcl
resource "aws_db_instance" "nnotedb" {
  allocated_storage      = 20
  engine                 = "mysql"
  engine_version         = "8.0"
  instance_class         = var.db_instance_class
  username               = var.db_username
  password               = var.db_password
  vpc_security_group_ids = [aws_security_group.nnote_vpc_sg.id]
  db_subnet_group_name   = aws_db_subnet_group.nnotedb.name
  skip_final_snapshot    = true
  publicly_accessible    = true
}
```

## What I'd change today

This was a learning project, and a few shortcuts would not survive a security review:

- **Secrets in the image.** Docker `--build-arg` values are saved in the image history, so anyone who can pull the image can read the database password. The better way is to keep the password in AWS Secrets Manager or SSM Parameter Store and let ECS inject it at runtime through the task definition's `secrets` block.
- **A public database.** RDS has `publicly_accessible = true` so I could check it from MySQL Workbench. It should live in private subnets, reachable only from the ECS tasks' security group.
- **No HTTPS.** The app is reached on a task's public IP over plain HTTP on port 5000. An Application Load Balancer with an ACM certificate and a custom domain would fix that and give the service a stable address.
- **Hardcoded Flask secret key.** `SECRET_KEY = 'mysecretkey'` signs session cookies, so it should come from Secrets Manager too.
- **A tidier port setup.** The task definition maps port 80 while Gunicorn listens on 5000. It worked, but the two should match.

The biggest lesson was how much the console hides. Doing Stage 3 by hand first made the Terraform in Stage 4 much easier to write, because I knew what every resource was for.

## References
### **[1] MySQL vs SQLite** {#ref1} 
[https://www.greengeeks.com/blog/sqlite-vs-mysql/#:~:text=Ultimately%2C%20SQLite%20is%20a%20lightweight,go%2Dto%20for%20RDBMS%20solutions](https://www.greengeeks.com/blog/sqlite-vs-mysql/#:~:text=Ultimately%2C%20SQLite%20is%20a%20lightweight,go%2Dto%20for%20RDBMS%20solutions)


### **[2] Gunicorn** {#ref2} 
[https://flask.palletsprojects.com/en/stable/deploying/gunicorn/](https://flask.palletsprojects.com/en/stable/deploying/gunicorn/)


### **[3] AWS ECS** {#ref3} 
[https://docs.aws.amazon.com/AmazonECS/latest/developerguide/create-container-image.html](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/create-container-image.html)


### **[4] AWS OIDC** {#ref4} 
[https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_providers_create_oidc.html](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_providers_create_oidc.html)


### **[5] GitHub Actions and AWS OIDC** {#ref5} 
[https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services)

