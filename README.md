# Layercast

Layercast controls transparent overlays through one browser source per workspace. It runs as a single Node.js application with a React editor, an OBS output page and a phone controller. It does not change native OBS sources or scenes.

## Start on this computer

Use Node.js 24 with npm. On Windows PowerShell you can use `npm.cmd` when script execution is disabled.

```sh
npm ci
npm run build
npm start
```

Open [the studio](http://127.0.0.1:5173/account) and create the first owner account. The first account is available from loopback only unless you configure an owner setup code. After setup, additional accounts require invitations. Use **Workspaces and account** to create or switch workspaces and sign out. Keep the owner password safe. This personal server has no email delivery or self-service password recovery.

| Route | Purpose |
| --- | --- |
| [Local editor](http://127.0.0.1:5173/) | Browser-only draft and explicit save checkpoint, with files in IndexedDB |
| [Broadcast studio](http://127.0.0.1:5173/account) | Sign in, choose a workspace or set up the first owner |
| [One-hour demo](http://127.0.0.1:5173/demo) | New temporary workspace with sample scenes, an image, a video and its own output |
| `/studio/{id}` | Shared dashboard, with compact controls on narrow screens |
| `/mobile/{id}` | Quick controller, using the same workspace, draft and permissions |
| `/overlay/{token}` | Read-only output for OBS, including automatic reconnection |
| `/preview` | Snapshot opened from the Preview button using the tab's session storage |

Only this computer can use a loopback address. To operate from a different computer or phone, host the app at an HTTPS origin reachable by all devices. Use that origin when copying the output URL and generating QR codes.

## First broadcast

1. Select **Broadcast studio** from the local editor, sign in and open a workspace. If you have a previous local project, choose **Project menu → Import local draft**. Confirming copies its referenced local media into the workspace. JSON files contain asset references, so exporting JSON alone does not back up media.
2. In **Workspace settings → Output**, choose **Copy OBS URL**. In OBS add a Browser Source with that URL, 1920 × 1080 and a target of 60 FPS. Keep the background transparent. **Open output** tests the same page in a separate tab.
3. Select a scene and edit the shared draft. **Preview** opens a private snapshot. Changes in the draft are visible to workspace members. Only **Publish** or confirmed **Go live** sends the selected scene to the output. A new permanent workspace starts with an empty output.
4. **Go live** immediately publishes the selected scene. Subsequent edits and scene switches go directly to the output. **Exit live** returns to editing the shared draft. The live mode setting is local to the controlling tab.
5. **Hide all** immediately blanks the output without a confirmation. This remains in effect across edits, publication and reconnections. A publisher must explicitly **Restore output**. Hiding needs a working network connection. Keep an OBS-side fallback for a network or server outage.
6. The URL grants access to visible output and its referenced media. Keep it private. **Regenerate URL** invalidates the previous URL and disconnects its renderers. Replace the source URL in OBS after rotation.

The connection indicator counts connected output pages, including test tabs. It cannot tell whether OBS is broadcasting. Output pages can report playback telemetry only. They cannot edit, publish or inspect drafts.

## Phone demo

On Windows, double-click **Start-Phone-Demo.cmd** in the project folder. Keep its window open and use the printed HTTPS address on the phone. This launcher builds the app and runs a separate test workspace server on port 5182. The window reports the first connection from another device and the first HTTPS request. If neither message appears, check that the phone can reach the PC over the local network. Guest Wi-Fi or wireless client isolation can prevent this even when both devices have similar IP addresses. If only the connection message appears, check certificate trust.

For a local phone test, connect both devices to the same private network. With dependencies and OpenSSL installed, run `npm run build` followed by `node scripts/phone-demo.mjs`. The launcher uses a separate database under `.layercast/phone-demo` and listens on the PC's private network address at port 5180. Set `LAN_IP` when the PC has multiple network interfaces. Anyone who can reach that address can create a temporary demo. Stop the server with Ctrl+C when finished.

The local launcher generates a seven-day self-signed certificate and prints its SHA-256 fingerprint. Phones may show a certificate warning. For reliable phone access, use an HTTPS origin trusted by the phone. Keep the private key on the PC.

For a standalone phone test, open the printed demo URL on the phone. To control the same workspace from two devices, open that URL on the PC and use **Workspace settings → Output → Pair phone**. Opening the demo URL separately creates different workspaces.

## Editor and media

- Open **Multiview** to compare scenes and select one. **Active** marks the current draft scene. **Published** identifies the scene used for OBS, which may have unpublished edits.
- Select a layer or group and choose **Properties → Entrance animation → Dither wave**. Set the duration from 200 to 4000 ms. Hide the layer to stage it, then press its play button in Layers or on the phone controller to reveal it. Press again to replay. Use **Go live** for immediate OBS changes, or **Publish** to send a staged reveal. The effect also runs when the overlay first loads, unless the viewing browser requests reduced motion.
- Use **+** next to Scenes for a blank scene. **Add overlay** adds shapes, text, uploaded media and links. Drag layers and scenes to reorder. Higher layers appear in front. Right-click a layer to rename, duplicate, group or reorder it.
- Drag handles to resize or rotate. Hold Shift for proportional resizing or 15-degree rotation increments. Alt-drag a side or corner handle to crop, drag outward to restore, or choose **Reset crop**. Alt suspends snapping while moving a layer. **Scale & anchor** applies a relative percentage around a fixed point. Select several layers with Shift-click and use Ctrl G to group or Ctrl Shift G to ungroup. One level of grouping is supported. The lower-left shortcut guide lists other bindings.
- Test backgrounds, guides, zoom and selection are editor-only. Fullscreen preview uses a black viewing background. A browser may display white behind the transparent output.
- PNG, JPEG, WebP, GIF, browser-compatible MP4 and WebM uploads support fit, crop, flips, borders, shadows and opacity. Use **Library** to reuse an upload. Owners can delete unreferenced files in the Media settings tab.
- Use **Browser or media link** for public HTTPS webpages, widgets and media. Full-page sources run in a fresh headless Google Chrome session on the app server. Install Chrome on that machine or set `BROWSER_EXECUTABLE` to a Chromium executable. The Docker image includes Chromium. The host must support sandboxed Chrome processes. Each open view streams live JPEG frames without audio, up to 3840 x 2160, with six concurrent views per server. Disable **Render full page in Chrome** for transparent embedded widgets. Hosted full-page sources require a workspace or published output. Select **Open as browser source** to load the original URL even when the app detects a media player. Social adapters handle canonical YouTube and Shorts links, TikTok video links, Instagram post and Reel links and X or Twitter status links. Use full links instead of redirect shorteners. Full-page links load on the server. Embedded widgets and direct media load on each device.
- Shared editor playback is muted on the controller. Use the output to monitor actual sound. Enable autoplay for a clip to start on its first publication. After playback, **Hide when finished** hides the clip in the renderer. **Restart** plays it from the beginning. Mute, seek, volume, loop and rate controls are shown according to provider capabilities. Browser autoplay policy, rights, geography and provider restrictions can prevent playback. An embed that fails readiness checks stays hidden, with errors in the editor. Provider-controlled content and supported events can change.
- Provider references include the [YouTube iframe API](https://developers.google.com/youtube/iframe_api_reference), [TikTok embed player](https://developers.tiktok.com/docs/en/embed-player), [Instagram embedding documentation](https://developers.facebook.com/documentation/instagram-platform/oembed) and [X embedded posts](https://publish.twitter.com/).

## Collaborate

Owners create one-use, 24-hour invitation links in **Workspace settings → Team**. Share the link privately. Moderators can edit a shared draft and hide output. Owners separately grant upload and publish access. Publishing also enables live editing, output restoration and scene publication. Only owners can change scene structure, invite members, manage storage and regenerate output credentials. Viewers can inspect draft and published scenes without editing. Removing a member or changing permissions closes their active editor stream. Workspace activity is recorded with a username, action, affected target and timestamp.

**Pair phone** creates a one-use QR link valid for five minutes. It opens a scoped moderator session with upload and publish rights lasting up to eight hours or until workspace expiry. Remove the phone from Team to revoke it earlier. On the phone choose a scene, upload a file or paste a link, select a placement, check the draft and publish. Layer visibility, removal, playback and emergency controls are also available.

Concurrent edits use optimistic version checks. If another user saved first, the conflicting tab retains its unsent edits in memory and leaves live mode. **Export my copy** preserves that project as JSON. **Reload shared draft** replaces it with the latest server state. Retry is useful for transport failures. There is no automatic merge of simultaneous edits.

## Hosting and storage

Run one application instance with persistent disk. The embedded PostgreSQL engine (PGlite) and in-process event streams are designed for one small production team. The process needs a long-lived server. A static host or a short-lived serverless function cannot run this backend.

### Docker with Caddy

Point a domain to the server and allow inbound TCP 80 and 443. Copy `.env.example` to `.env`, set `DOMAIN` to the hostname without a scheme and set `OWNER_SETUP_CODE` to a random private value. Generate a value locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Leave the direct TLS variables unset. Then run the following in the project folder.

```sh
docker compose up -d --build
```

The included Compose configuration keeps the studio behind Caddy, forwards unbuffered event streams and stores application data and certificates in persistent volumes. Visit `https://your-domain/account` to complete setup. Avoid exposing the internal application port. Keep the same domain for OBS, pairing and login. Limit access to logs because browser-source paths contain secrets.

### Direct Node hosting

Configure `PUBLIC_ORIGIN` as an HTTPS origin without a trailing slash, `OWNER_SETUP_CODE` and a persistent `DATA_DIR`. To serve HTTPS directly set `TLS_CERT_FILE`, `TLS_KEY_FILE`, `HOST` and `PORT` to match the deployment. Alternatively, run behind one trusted reverse proxy that supplies the original HTTPS protocol, forwards the host and client IP, keeps event streams open and disables response buffering. Do not expose the plain HTTP upstream. The local development command is `npm run dev` with the default loopback configuration.

### Media storage

The default private object directory is `.layercast/objects`. PostgreSQL stores file metadata, membership, sessions, activity, versioned drafts and published output. For cloud object storage configure `S3_BUCKET`, `AWS_REGION`, credentials accepted by the AWS SDK and, for a compatible provider, `S3_ENDPOINT`. Keep the bucket private and scope credentials to the required object reads, writes and deletions. Requests pass through the application for workspace and output authorization, including video range requests. Configure storage before uploading. Switching stores requires copying the existing object keys.

Back up the data directory with the server stopped and back up any cloud objects separately. Keep secrets, databases and media out of the public assets folder. Demo sessions expire in one hour. The server removes expired sessions and associated objects on startup and once per minute. Demo uploads are limited to 8 MB per file, 8 files and 24 MB total. Regular workspaces allow 100 MB per file and 2 GB total with up to 500 assets. Uploads are rate limited and checked by file signature and media type. The server does not transcode video or scan uploads for malware.

## Development and verification

```sh
npm run check
npm audit
```

The check runs TypeScript, builds the production client, runs Playwright against an isolated temporary database and exercises the object store adapter, row isolation, expiry and database recovery. Tests use installed Chrome. To use Playwright Chromium instead, install it and set `PLAYWRIGHT_CHANNEL=chromium`. The storage test uses a loopback S3 HTTP fixture. It never connects to the configured bucket.

- `src/model.ts` and `src/mediaSchema.ts` define the discriminated layer union and URL validation. Add a widget schema, creation menu entry, inspector, renderer and any special remote actions together. Canvas transformations and scene publication are shared across types.
- `src/Renderer.tsx`, `MediaView.tsx` and `providers.tsx` draw the shared scene tree. `Output.tsx` listens for published snapshots only. The renderer has no editor UI.
- `src/store.ts`, `geometry.ts` and `remote.ts` handle local history, interaction geometry and versioned server writes. Live transforms are throttled and transient. Completing the gesture persists the final state.
- `server/database.ts` initializes PostgreSQL, scopes document, asset and activity queries using a non-owner role and [row security policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html). Account and membership operations use separate privileged queries. Passwords are salted and hashed with scrypt following [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
- `server/accounts.ts`, `broadcast.ts`, `streams.ts` and `assets.ts` implement authentication, permissions, publishing, event streams and private files. `src/Workspace.tsx` contains the account, demo, mobile and read-only dashboard routes.
