---
title: 'My First Terraform'
date: 2025-02-13T17:04:35-08:00
draft: false
---
![image](/images/my-first-terraform/my-first-terraform.drawio.png)

Check out my project on [GitHub](https://github.com/nhatvo1502/my-first-terraform)
## The Goal:
The idea is to use Infrastructure as Code (IaC) to quickly spin up a simple yet secure virtual network on AWS. Terraform CLI is my tool of choice for managing it all, so I can automate the setup and ensure everything stays organized and reproducible.

## What’s Inside the Infrastructure:
- **A VPC** in the `us-west-1` region with a CIDR block of `10.0.0.0/16`—this is the foundation of the network.  
- **A Public Subnet** (`10.0.1.0/24`) connected to the internet via an Internet Gateway. The cool thing is that all the traffic from this subnet can flow freely to the internet, thanks to a simple Public Route Table.  
- **A Private Subnet** (`10.0.2.0/24`) that’s a little more closed off—this one doesn’t have direct internet access.  
- **A NAT Gateway** placed in the public subnet, with an Elastic IP. This allows instances in the private subnet to reach the internet for things like updates, but without exposing them to the outside world. We handle all this securely with a Private Route Table.

## Testing:
- I launched a `t3.micro` Linux instance in both the **Public Subnet** and **Private Subnet**.  
- First, I SSHed into the **Public Instance** using its public IP address.
![image](/images/my-first-terraform/sshpublic.png)
- Then, I copied my private key to the Public Instance before SSHing into the **Private Instance** using its private IP address.
![image](/images/my-first-terraform/sshprivate.png)
- From the Private Instance, I couldn't ping google.com or run `yum update`. The first thing I checked was my route tables. I had forgotten to associate my Private Route Table with the Private Subnet. Without that association, the subnet used the VPC's main route table, which has no route to the NAT Gateway, so the instance had no internet access.
![image](/images/my-first-terraform/routetablemessup.png)
- I went back to my main.tf and added this block...
```
# Associate Private Route Table with Private Subnet
resource "aws_route_table_association" "private" {
	subnet_id = aws_subnet.terraform_private_subnet_1.id
	route_table_id = aws_route_table.terraform_rt_private_1.id
}
```
...rerun terraform...
```
terraform plan
terraform apply --auto-approve
```
...and checked that the Private Route Table is in place. As you can see, the Private Subnet is now properly associated...
![image](/images/my-first-terraform/routetablecorrected.png)
...and I can ping and update the Private Instance, because traffic now flows through the Private Route Table to the NAT Gateway!
![image](/images/my-first-terraform/testconnection1.png)
![image](/images/my-first-terraform/testconnection2.png)


## Key Pairs and Security Notes:
- To keep things simple, I generated a **public/private key pair** on my local computer using PowerShell:  
  ```bash  
  ssh-keygen -t rsa -b 2048 -f C:\path\to\your\keyfile  
  ```  
- I used this key pair for both the **Public** and **Private Instances**.  
- To SSH into the private instance, I created a new private key on the **Public Instance**, pasted it in, and used it for access. I know this isn’t the most secure way to handle things, but it kept this demo simple. A private key should never sit on a bastion host.

## Room for Improvement:
- Instead of copying the private key to the Public Instance, use **SSH agent forwarding** or `ssh -J` (ProxyJump), so the key never leaves my computer.
- Better still, use **AWS Systems Manager Session Manager**. It needs no SSH keys, no open port 22, and no public instance at all.
- Remember that a **NAT Gateway** is billed per hour (about $32 a month in most regions), so destroy the stack when the demo is done.
