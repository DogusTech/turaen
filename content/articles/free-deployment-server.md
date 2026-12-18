---
title: "Infrastructure & Cloud"
slug: "free-deployment-server"
description: "Compare managed hosting with running a Linux server yourself. Check free-tier limits, reverse proxy settings, HTTPS and whether the app survives a restart."
coverImage: "/free-deployment-server-cover.jpg"
publishedAt: "2026-10-07T10:00:00.000Z"
---

# Free deployment servers: A self-hosting checklist

A free-tier Linux server can host an application if the provider's current limits fit its workload. Unlike a managed deployment, you are responsible for the runtime, network configuration, updates and recovery.

## Before choosing a host

Check the allowance for memory, disk, outbound traffic and public IP addresses. Verify whether the instance sleeps, when a trial ends and what happens if the app exceeds its allowance. A free compute allocation does not necessarily include storage, backups or network traffic.

## Before pointing a domain at the instance

1. Build the intended revision and start the app as an unprivileged service. Check a known URL on the loopback interface before configuring a proxy.
2. Configure the reverse proxy and run `nginx -t` before reloading Nginx. Check the public hostname over HTTPS, not just the internal port.
3. Restart the service and verify that it serves the same revision. On a systemd host, inspect `systemctl status <unit>` and `journalctl -u <unit>` with your actual unit name.
4. Keep the previous working revision and test a rollback before relying on the server. Back up persistent data separately and verify that it can be restored.

If your SSH session ends during deployment, [check the remote service before retrying](/blog/fix-ssh-drops-deployment-automation). Disconnecting a client does not establish whether a remote change succeeded.
