# Security

Threadwatch controls real devices in your home, including locks. It is built for **one home network** and assumes that network is trusted.

## What is protected

- The Matter server started with `--matter` listens on `127.0.0.1` only. Other devices reach it only through the helper.
- Without `--lan` the helper listens on `127.0.0.1` only.
- With `--lan`, every request from another device needs a login:
  - The password is generated randomly and stored only as a scrypt hash.
  - A session is an HttpOnly, SameSite=Strict cookie. Only its SHA-256 hash is stored.
  - 10 failed logins per 15 minutes per address are allowed.
- Every request must be addressed to one of the computer's own names or addresses. This blocks DNS-rebinding attacks from websites.
- Requests that change something, and the WebSocket, must come from the dashboard's own page (`Origin` must match `Host`).

## What is not protected

- **The connection is plain HTTP.** Anyone who can read traffic on your network can read the password while it is being entered, and the session cookie. Use `--lan` only on a network you trust, such as a WPA2/WPA3 home Wi-Fi without guests.
- **Never forward port 5581 (or 5580) to the internet.** For remote access, use a VPN into your home network.
- Anyone with access to the computer running Threadwatch can use the dashboard without a password and can read `data/`, which holds the Matter controller's private keys.

## Reporting a vulnerability

Please report security problems privately through GitHub's **Report a vulnerability** button on the repository's Security tab, not as a public issue.
