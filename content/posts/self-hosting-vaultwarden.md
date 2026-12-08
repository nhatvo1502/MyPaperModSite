---
title: 'Self-Hosting a Family Password Manager: Vaultwarden on AWS Lightsail for $5 a Month'
date: 2026-12-08T10:00:00-08:00
draft: false
author: Nhat Vo
summary: 'Vaultwarden behind Caddy on one small Lightsail instance, reachable only from allowlisted IPs, with daily snapshots. Built by hand first, then adopted into Terraform without rebuilding anything.'
categories:
    - AWS
    - Terraform
    - Security
    - Self-hosting
cover:
    image: '/images/self-hosting-vaultwarden/cover.jpg'
    alt: 'The Vaultwarden logo on a cloud server, connected to a laptop, phone, browser and family'
    hiddenInSingle: false # show the illustration at the top of the post too
---

My family needed a shared password manager, and I wanted one where I control where the data lives. I now run [Vaultwarden](https://github.com/dani-garcia/vaultwarden) at `vault.nvo.one` on a single AWS Lightsail instance. It costs $5 a month, works with the regular Bitwarden apps and browser extensions, and only answers to a short list of IP addresses.

I first built it by hand in the Lightsail console to see what it needed. Then I wrote Terraform for it and imported the running resources, so the code now describes the server without ever having rebuilt it. That second step was the most interesting part.

The code is on [GitHub](https://github.com/nhatvo1502/vaultwarden-infra).

![Architecture: family devices and Let's Encrypt reach a Lightsail firewall, which forwards to Caddy, Vaultwarden and SQLite on one instance](/images/self-hosting-vaultwarden/architecture.svg)

## Why Vaultwarden

Vaultwarden is a community-built server that speaks the Bitwarden API, written in Rust. The official Bitwarden apps, browser extensions and CLI all work with it unchanged. The standard self-hosted Bitwarden server is built for organizations and runs several containers. Vaultwarden is one small container with a SQLite database. For a handful of users, it runs comfortably on the smallest Lightsail plan.

Bitwarden's design does most of the security work: the vault is encrypted and decrypted on each device with the user's master password, so the server only ever stores encrypted data. My job is to keep that server available, patched, backed up and hard to reach.

## The setup

**One Lightsail instance.** Ubuntu on the $5 plan: 512 MB of memory, which is tight, so the first-boot script adds a 1 GB swap file. A static IP keeps the address stable across restarts.

**Two containers with Docker Compose.** Vaultwarden, and Caddy in front of it (trimmed):

```yaml
services:
  vaultwarden:
    image: vaultwarden/server
    restart: unless-stopped
    environment:
      DOMAIN: "https://vault.nvo.one"
    volumes:
      - ./vw-data:/data
  caddy:
    image: caddy:2
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - ./caddy-data:/data
```

**Caddy for HTTPS.** The whole Caddyfile is four lines. Caddy gets and renews a Let's Encrypt certificate on its own and redirects HTTP to HTTPS:

```
vault.nvo.one {
  encode zstd gzip
  reverse_proxy vaultwarden:80
}
```

**DNS.** A Route 53 A record points `vault.nvo.one` at the static IP, in the same hosted zone as this blog.

## Locking it down

A password manager on the open internet is a target, even an encrypted one. Most of the protection here is at the network edge, before a request ever reaches Vaultwarden:

- **HTTPS (443) is allowlisted.** Only a short list of known IP addresses can reach the vault at all. To everyone else, the port is closed.
- **SSH (22) is allowlisted too**, plus Lightsail's browser-based SSH for when I'm away from those addresses.
- **HTTP (80) is open to everyone**, on purpose. Let's Encrypt has to reach the server to prove I own the domain, and it can't get past the allowlist on 443. Caddy answers on port 80 only to complete that check and to redirect to HTTPS.

The allowlist is a trade-off. When a phone leaves home Wi-Fi, it can't reach the server. The Bitwarden apps keep an encrypted copy of the vault, so passwords still work offline, but new changes sync only once the device is back on an allowed network. For a family vault, that is a fair price for not exposing it to the whole internet.

## Adopting a hand-built server into Terraform

Building by hand first was useful for learning, but it left me with a server nobody could rebuild from scratch. Rather than tearing it down and recreating it with Terraform, I used Terraform's `import` blocks (Terraform 1.5 and later) to adopt what was already running:

```hcl
import {
  to = aws_lightsail_instance.vaultwarden
  id = "vaultwarden"
}

import {
  to = aws_lightsail_static_ip.vaultwarden
  id = "vaultwarden-ip"
}
```

The goal was a first `terraform plan` that showed imports and **zero resources to destroy**. Getting there took a few details:

- **`user_data` is ignored.** The first-boot script that installs Docker and writes the Compose file only ever runs once, and AWS doesn't return it on import. If Terraform compared it, it would decide the instance had to be replaced. `ignore_changes = [user_data]` stops that.
- **`prevent_destroy` on the instance.** If a future change would rebuild the server, Terraform refuses instead of quietly deleting the vault.
- **The firewall can't be imported.** Lightsail's port rules have no import support, so the first apply rewrites the same rules in place. I checked the plan line by line before applying.
- **Allowed IPs live outside Git.** They're in a git-ignored `terraform.tfvars`, so the repository never lists the addresses that can reach the vault.

Now adding a family member's new IP is a one-line change and a `terraform apply`.

## Backups

The vault is only as good as its last backup:

- **Daily Lightsail snapshots** at 2 AM Pacific, keeping the last seven.
- **A monthly encrypted export** from the web vault, stored offline. Snapshots protect against a broken server; an offline export protects against losing the AWS account itself.

## What it costs

$5 a month for the instance, which includes its public IPv4 address. The static IP is free while it's attached, and a week of snapshots of a small disk costs cents. DNS shares the hosted zone I already pay for.

## What I'd still improve

- **Off-site, automated backups.** Snapshots live in the same AWS account and region as the server. A nightly encrypted copy of the data folder to another account or provider would remove that single point of failure.
- **Pinned image versions.** Using `latest` and updating by hand each month is simple, but pinning versions makes updates deliberate and easy to roll back.
- **Update and uptime alerts.** Something should tell me when Vaultwarden releases a security fix, or when the vault stops responding.
- **A VPN instead of an IP allowlist.** Putting the vault behind WireGuard or Tailscale would let phones sync from anywhere without opening it to the internet.
- **Remote Terraform state.** State is local for now; moving it to S3 with locking would make the setup safe to manage from more than one machine.
