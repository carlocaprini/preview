# Search indexing boundary

The production Home page is Preview's only indexable public product page and the
only URL in the application-origin sitemap. Its canonical URL uses the configured
application origin without query parameters. The old `/about` and `/about/` URLs
permanently redirect directly to Home, preserving their query parameters.

Privacy and What's new remain public but noindex and outside the sitemap. Shared
bearer links, unavailable states, login/admin/owner previews, MCP/API routes,
PDF responses, assets, and every content-origin response retain noindex via
HTML metadata and/or `X-Robots-Tag`. Staging and test environments keep Home
noindex and do not serve a sitemap.

Both origins allow crawlers to request routes in `robots.txt` so they can observe
noindex directives. Robots directives are not access control. Authentication,
signed capabilities, share-link validation, expiry, revocation and origin
isolation remain the security boundary.

After an authorized deployment, a self-hosting operator can submit only their
public application-origin sitemap and use stored or indexed Search Console data
to check coverage. Google decides whether and how to index or rank pages. Sitemap
submission and any recrawl request are operational post-release steps; they do
not guarantee visibility or ranking.

Valid share URLs intentionally provide social-card metadata to bearer recipients while retaining `noindex,nofollow,noarchive` and private, no-store responses. Document text is disclosed only after the owner opts in; the common image is served from the configured app origin. No share URL is added to the sitemap or given a canonical discovery URL. External services may cache cards after edits or revocation.
