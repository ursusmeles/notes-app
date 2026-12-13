# Self-hosting Notes

[Overview](../README.md) · [User guide](guide.md) · [Development](development.md)

Android works offline on its own. Run this service if you want the web app, sync between devices or read-only links. One Docker container serves the web app and API. SQLite databases and attachments live in a Docker volume.

## Start the service

Use a machine with Git, Docker Engine and Docker Compose v2. The commands below assume a Linux host. Run them in the same project directory each time.

```sh
git clone https://github.com/ursusmeles/notes-app.git
cd notes-app
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:18765/health
```

Wait for the build to finish. The health check should return `{"service":"notes-sync","version":1}`. If it fails, run `docker compose logs --tail=100 notes`. The app listens on the host's loopback interface. You can try it at <http://127.0.0.1:18765> from that machine.

## Set up HTTPS

Use a dedicated hostname and serve Notes at the root of the site. Android and notebook pairing require HTTPS. Point your DNS record at the server. With Caddy installed on the same host, add the following to your Caddyfile, replacing `notes.example.org` with your hostname.

```caddyfile
notes.example.org {
    reverse_proxy 127.0.0.1:18765
}
```

Reload Caddy. For a public installation, allow inbound HTTP and HTTPS on ports 80 and 443 and keep 18765 private. Verify `https://notes.example.org/health` from the phone and open the site in a browser.

With another proxy, pass paths, authorization headers and OPTIONS requests through unchanged. Allow for 16 MiB sync requests, 20 MiB attachments and 64 MiB notebook imports plus the JSON envelope. A proxy in a separate container can join the Compose network and use `notes:8787`.

## Set up access

1. Run this command once in a private terminal. Store the result in your password manager. Running it again replaces the server owner key.

   ```sh
   docker compose exec -T notes node server/notes.mjs notebook-creation-key
   ```

2. Open **Notebooks** at the bottom of the sidebar and choose **New notebook**. Enter a name, your server's HTTPS address and the owner key. The web app fills in its own HTTPS origin by default. Android asks for your server on first use.
3. Open the notebook's **… → Access and devices**. Enter the owner key and choose **Copy invitation key**. This key is for one notebook. Keep the owner key private.
4. On another device, choose **Notebooks → Join with a key**. Enter the same HTTPS address and the invitation key. Write a short note and check that it appears on both devices.

Creating a synced notebook leaves existing local notes in place. To bring a local notebook to the server, export it to a `.notes.json` file, then choose **Import → On the server**. Check the imported notebook before removing any local copy.

The server can read synced content. Sync uses HTTPS without end-to-end encryption. Anyone with a valid share link can read the shared content. Keep authorization headers and share URLs out of logs. Revoking a device rotates the invitation and leaves its offline data intact. Change a shared note's link separately to invalidate its old URL.

## Optional Unsplash search

The included illustrations and local file uploads work without an API key. To enable photo search, register an [Unsplash application](https://unsplash.com/oauth/applications). Put `UNSPLASH_ACCESS_KEY` in a local `.env` file next to `compose.yaml` and run `docker compose up -d`. Keep that file private.

## Backups and upgrades

The named volume `notes-data` contains notebooks, keys, attachments, sync history and public links. Check which volume is actually mounted.

```sh
docker inspect "$(docker compose ps -q notes)" --format '{{range .Mounts}}{{println .Name .Destination}}{{end}}'
```

Stop writes with `docker compose stop notes`, snapshot or copy the entire volume mounted at `/data`, then run `docker compose start notes`. Keep backups private. For a restore, stop the service, restore the complete volume with ownership preserved and verify the notebooks and an attachment before reconnecting devices. A notebook export contains readable data and excludes device credentials.

To upgrade, back up first and use the same directory and Compose project name so the service reuses the volume. Avoid `docker compose down -v`, which removes the volume.

```sh
git pull --ff-only
docker compose up -d --build
curl -fsS http://127.0.0.1:18765/health
```

Close all web tabs and installed app windows and reopen the web app online. For Android, download the [latest signed APK](https://github.com/ursusmeles/notes-app/releases/latest/download/Notes.apk) and install it over the previous public release. Export local notebooks before uninstalling or switching between differently signed builds.
