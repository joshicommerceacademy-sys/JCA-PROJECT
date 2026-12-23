# JCA Device Agent (full "Restart Device")

A website cannot restart a computer. **Settings > Device Restart** therefore does two things:

| Device | What "Restart Device" does |
|---|---|
| Exam laptop / PC **with this agent installed** | Deletes the exam data held on it, then **restarts the whole computer** (Windows, Linux, macOS). |
| Laptop / PC without the agent, phones, tablets | Deletes the exam data and returns the page to the login screen (the browser page restarts). **A website can never restart a phone** - use the phone's own restart. |

The Settings table shows which candidates have the agent ("Full restart") and which only restart the page.

## One-time setup
1. Pick a long secret, e.g. 30 random characters. On the server (Render > Environment) add
   `DEVICE_AGENT_KEY = <secret>` and redeploy.
2. On every exam computer: install **Node.js LTS**, copy this `device-agent` folder to it, copy
   `agent.config.json.example` to `agent.config.json`, and put the **same secret** as `key` and the site address in
   `allowedOrigins` (for example `https://your-app.onrender.com`).
3. Windows: double-click `install-windows.bat` (starts at every sign-in, hidden).
   Linux / macOS: run `node agent.js` at login (systemd user service / Login Items).
4. Check: open `http://127.0.0.1:17871/info` on that computer - it shows the computer name and its LAN IP.

The agent listens only on 127.0.0.1, restarts only on a request carrying the secret key (the server hands the key out
only while a restart is pending for that very candidate), and only for the allowed site.
Test without restarting: set the environment variable `DRY_RUN=1`.
