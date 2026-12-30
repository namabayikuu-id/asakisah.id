# Docker deployment

This stack is independent of the repository's existing production deployment. It uses the server's external `caddy-proxy` network. The shared Caddy should contain:

```caddyfile
asakisah.id {
    reverse_proxy asakisah-web:80
}
```

Validate and reload the shared Caddy configuration after adding the block. Point DNS to this server only when ready to migrate traffic; ports 80 and 443 must be reachable for automatic HTTPS. The Docker database starts empty: migrate existing data separately before switching an existing site. Back up the PostgreSQL volume and `templates` volume. The latter holds template files and uploads modified through the API; Docker seeds it only on first creation, so later repository changes to existing templates must be merged into the volume deliberately, without overwriting user changes.

Copy `.env.example` to `.env`, choose unique strong secrets and the real initial admin email, then run `docker compose up -d --build --wait`. The admin credentials are used for initial database bootstrap; editing them later does not reset an existing account. Protect `.env` and back up the JWT secret. Inspect status with `docker compose ps` and `docker compose logs`. Never run `docker compose down -v` on a production installation.

`docker-ci.yml` builds both images and validates Caddy on every push and pull request. To enable its separate CD job, first provision this checkout at `/root/asakisah.id`, configure `.env`, ensure the server can fetch the repository, and set repository variable `DOCKER_DEPLOY_ENABLED` to `true`. Add GitHub Actions secrets `DOCKER_DEPLOY_HOST`, `DOCKER_DEPLOY_USER`, `DOCKER_DEPLOY_KEY` (SSH private key), and `DOCKER_DEPLOY_HOST_KEY` (verified known_hosts line). The SSH user needs access to the checkout and Docker. Deployment runs only after the build job succeeds and skips a revision if main has advanced. The script fast-forwards a clean checkout, builds and waits for the services. Database initialization runs on API startup and is not automatically rolled back; back up before deployments.

The legacy SSH workflow has been removed because it targets an obsolete server account. Before enabling deployment, merge this branch into main and align the server checkout with that merged revision. The existing checkout is on a divergent branch, so the fast-forward-only script cannot perform that initial transition. Back up the database and templates volume first; preserve user-modified template files when incorporating the newer repository templates.

## Hidden Administrator Login & Google Sign-In

The public `/admin` shortcut is disabled (`404`) and the public login page (`/index.html`) hides all Administrator login controls from visitors, sellers, and clients. Administrators can activate or rotate a random 32-character secret portal key (`#portal=<KEY>`) and toggle Google-Only Master Admin mode directly from the **Keamanan Akses Login Administrator** panel inside the Master Overview dashboard (stored hashed & AES-256-GCM encrypted in PostgreSQL `platform_settings` — no VPS `.env` access required). Optionally, `ADMIN_PORTAL_KEY` and `ADMIN_GOOGLE_ONLY=true` in `/root/asakisah.id/.env` override the database setting. The hash `#portal=<KEY>` is immediately cleared from the URL bar and verified in constant time by the backend.
