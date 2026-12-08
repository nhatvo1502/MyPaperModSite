---
title: 'My First Terraform: A Public and Private Subnet VPC on AWS'
date: 2025-02-13T17:04:35-08:00
draft: false
author: Nhat Vo
summary: 'A VPC with public and private subnets and a NAT Gateway, built with Terraform, and the missing route table association that broke it.'
categories:
    - AWS
    - Terraform
cover:
    image: '/images/my-first-terraform/my-first-terraform.drawio.png'
    alt: 'A VPC with public and private subnets and a NAT Gateway'
    dark: true
---
![Architecture: a VPC with a public subnet, an internet gateway, a NAT Gateway and a private subnet](/images/my-first-terraform/my-first-terraform.drawio.png)

My first Terraform project was the classic AWS network: a VPC with a public subnet that faces the internet and a private subnet that can reach out but can't be reached. Building it as code instead of in the console means I can create it, break it, destroy it and rebuild it in minutes. And I did break it, which turned out to be the most useful part.

The code is on [GitHub](https://github.com/nhatvo1502/my-first-terraform).

## What's in the network

- **A VPC** in `us-west-1` with the CIDR block `10.0.0.0/16`.
- **A public subnet** (`10.0.1.0/24`) whose route table sends `0.0.0.0/0` to an **internet gateway**. Instances here get public IPs.
- **A private subnet** (`10.0.2.0/24`) with no direct route from the internet.
- **A NAT Gateway** with an Elastic IP, placed in the public subnet. The private subnet's route table sends outbound traffic to it, so private instances can download updates without being exposed.
- **One `t3.micro` instance in each subnet**, and a security group that allows SSH in and all traffic out.

## Testing, and the bug

I SSHed into the public instance using its public IP:

![SSH session into the public instance](/images/my-first-terraform/sshpublic.png)

From there, I jumped to the private instance using its private IP:

![SSH session from the public instance into the private instance](/images/my-first-terraform/sshprivate.png)

So far so good. But on the private instance, `ping google.com` and `yum update` both failed.

I checked the route tables first. I had defined a private route table pointing at the NAT Gateway, but I never associated it with the private subnet. A subnet without an explicit association uses the VPC's **main route table**, which only has the local route. So the private instance had no path to the NAT Gateway, and no internet.

![The private subnet still associated with the VPC's main route table](/images/my-first-terraform/routetablemessup.png)

The fix was one resource:

```hcl
# Associate Private Route Table with Private Subnet
resource "aws_route_table_association" "private" {
  subnet_id      = aws_subnet.terraform_private_subnet_1.id
  route_table_id = aws_route_table.terraform_rt_private_1.id
}
```

Then I applied it:

```bash
terraform plan
terraform apply --auto-approve
```

The private subnet now uses the private route table:

![The private subnet associated with the private route table](/images/my-first-terraform/routetablecorrected.png)

And the private instance can reach the internet through the NAT Gateway:

![Ping from the private instance succeeding](/images/my-first-terraform/testconnection1.png)
![yum update on the private instance succeeding](/images/my-first-terraform/testconnection2.png)

The lesson: in Terraform, creating a route table does nothing until something uses it. `terraform plan` was happy, because nothing was wrong with the code, only with what I asked for.

## Keys, and what I'd do differently

I generated one key pair on my laptop and used it for both instances:

```bash
ssh-keygen -t rsa -b 2048 -f C:\path\to\your\keyfile
```

To reach the private instance, I copied the private key onto the public instance. It kept the demo simple, but a private key should never sit on a bastion host: anyone who gets into that host gets into everything behind it. If I built this again:

- **Use `ssh -J` (ProxyJump) or agent forwarding**, so the key never leaves my laptop.
- **Better, use AWS Systems Manager Session Manager.** It needs no SSH keys, no open port 22, and no public instance at all.
- **Limit SSH to my own IP.** The security group allows port 22 from `0.0.0.0/0`, which invites constant scanning.
- **Destroy it when done.** A NAT Gateway is billed by the hour, about $32 a month in most regions before data charges, so this stack shouldn't be left running.
