# sitekit

One CLI for Markdown sites. The CLI owns Eleventy, the layout, CSS and palettes,
syntax highlighting, table of contents, robots.txt, sitemap, cache headers,
pgs.sh uploads and Cloudflare DNS. A new site has three tracked files:

```text
notes.example.org/
  site.json       {"domain": "notes.example.org"}
  src/index.md    # notes.example.org
  .gitignore
```

## Install once

Use Node 22.12+ and Git. From the CLI checkout:

```sh
npm ci
npm link
sitekit --help
```

Publishing requires `rsync`, an SSH key registered with [pgs.sh](https://pico.sh/pgs),
and a Cloudflare token with Zone Read and DNS Edit for the zones you use.
The domains must already be delegated to Cloudflare.

```sh
# Import an existing site's account credentials:
sitekit setup /path/to/old-site/.env
# Or run `sitekit setup` with the variables exported in your shell.
```

`setup` creates `~/.config/sitekit/env` (or `$XDG_CONFIG_HOME/sitekit/env`)
with mode 0600. It imports only the keys below and refuses to overwrite an
existing file. Edit it directly to rotate credentials. Environment variables
override a site's optional `.env`, which overrides the account file.

```dotenv
PGS_USER=your-pico-user
CLOUDFLARE_API_TOKEN=your-token
# PGS_IDENTITY=/absolute/path/to/key
# GITHUB_OWNER=your-org
```

## Create and publish

```sh
sitekit init notes.example.org
cd notes.example.org
$EDITOR src/index.md
sitekit dev                    # live preview, Ctrl-C to stop
sitekit build                  # local public/
sitekit publish --dry-run      # offline build + intended target and DNS
sitekit publish                # preflight DNS, upload, then apply DNS
```

`sitekit deploy` is the content-only shortcut after first publication.
`sitekit dns` configures only the DNS records. Both support `--dry-run`.
Deployments build in a fresh temporary directory and use `rsync --delete`
to mirror that build to the selected pgs.sh project. Every rendered page is
public; keep drafts outside `src/`.

To push **source commits**, use `sitekit push`:

```sh
git add .gitignore site.json src
git commit -m "Add homepage"
sitekit push
```

It uses the existing `origin`. On first push without an origin it runs
`gh repo create` to create a private repo named after the domain under the
authenticated account (or `GITHUB_OWNER`). Run `gh auth login` once for this.
`sitekit push --dry-run` previews the action. Publication works without GitHub.

## Site settings

Only `domain` is required. Add pages like `src/about.md` or
`src/docs/index.md`, optionally with `title` and `description` front matter.
Put images under `src/assets/` and link to `/assets/...`. `src/proofs/`,
`src/_redirects` and `src/_headers` are also copied through.

```json
{
  "domain": "notes.example.org",
  "name": "Field notes",
  "description": "Notes on software.",
  "lang": "en",
  "nav": { "About": "/about/", "Notes": "/notes/" },
  "footer": { "Contact": "mailto:hello@example.org" },
  "collections": ["notes"]
}
```

`collections.notes` contains pages from `src/notes/*.md`, excluding the
section index and sorted by URL. Nunjucks is available in Markdown:

```md
# Notes

{% for post in collections.notes %}
- [{{ post.data.title }}]({{ post.page.url }})
{% endfor %}
```

### Routing

For `notes.example.org` the default project is `notes-example-org`. Long
or hyphenated names get a hash suffix to avoid collisions. Set `"project"`
explicitly when adopting a pre-existing project. The same project is used
for rsync and the TXT record. Check `sitekit publish --dry-run` before
switching an existing site.

Cloudflare zone discovery tries the hostname, then its parents. Set `"zone"`
to pin a particular parent. For account `alice`, publishing ensures:

```text
notes.example.org       CNAME  pgs.sh                  DNS only
_pgs.notes.example.org  TXT    alice-notes-example-org
```

DNS changes stop on conflicting destinations. `"fastmail": true` additionally
requests Fastmail MX, DKIM, SPF and DMARC records for this hostname. Existing
DMARC policies are preserved. Mail is off by default.

## Development

`npm test` builds temporary sites and exercises deployment and DNS with
test doubles. No external accounts are used.
