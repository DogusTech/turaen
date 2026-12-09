# Authentication for Turaen

Turaen is local-first. **No account is required for local Ollama mode** — a guest
can open the workspace, edit real files and run local models with zero login.

An account is only needed for the cloud-side features: Overnight Cloud handoff,
frontier cloud models and cross-device sync.

## Human sign-in flow (web)
1. `/get-started` presents three paths: **Sign Up**, **Log In** and
   **Continue as Guest — Local Mode**.
2. **Sign Up** (`/register`) and **Log In** (`/login`) authenticate with Firebase
   Auth (email/password or Google).
3. On success the web session is established via a server-side session cookie and
   the user is returned to the Turaen workspace.

## Desktop hand-off (Electron → browser → app)
When the user starts sign-in from inside the Turaen desktop app, the app opens
the hosted auth page in the system browser with `?desktop_auth=1`:

```text
https://turaen.com/login?desktop_auth=1
https://turaen.com/register?desktop_auth=1
```

After the web session is established, the browser returns the signed-in user to
the app through the `turaen://auth-callback` deep link. No credentials are ever
typed inside the app frame.

## Agent / programmatic access
Programmatic API access for agents is not publicly self-serve yet. To request an
integration or an API key, contact us at agents@togetlink.com.

