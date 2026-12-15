# Reusable Stockroom catalog setup

The app name stays Stockroom. Each isolated local brand gets its own embedded PostgreSQL directory under `.brand-db/<slug>`. The main Nike database and default `.local-db` are never selected by this launcher.

## Try the included catalog

Run these commands from the repository root in PowerShell with Node 22.19 and local authentication variables configured.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run test:brand
npm.cmd run brand -- sample-data/adidas.json
```

Visit http://127.0.0.1:43132. To use another port set `$env:BRAND_PORT` before starting. Stop with Ctrl+C. Run only one process for each slug. Use a new slug for a new dataset. The first run validates and inserts all products, stock and sales in a single transaction. Reopening a slug reuses existing data. A different name or origin for an existing slug fails. Changing a CSV does not trigger a replacement.

## Inputs

Set a JSON file alongside your CSV. Use a trusted, public HTTPS brand origin and USD prices.

```json
{
  "name": "Example",
  "slug": "example-demo",
  "url": "https://example.org/",
  "feed": "/catalog.json",
  "csv": "catalog.csv",
  "days": 90
}
```

The optional feed must be a public same-origin HTTPS endpoint returning a JSON array or a products array. Redirects, credentials, query parameters and non-public IPv4 addresses are refused. There is no generic HTML crawler. Omit feed for CSV-only mode. A network failure can fall back to CSV. Invalid records stop initialization. Use at most 1,000 products and 2 MB. File paths must be trusted operator input. The five required columns are `sku,name,category,price,source_url`. Use unique style codes and public, query-free product links on the configured origin.

The example uses Adidas US [Samba OG](https://www.adidas.com/us/samba-og-shoes/B75806.html) and [Gazelle](https://www.adidas.com/us/gazelle-shoes/BB5476.html) with reference list prices. Each product stores its source URL and brand_source records the origin, initialization time and synthetic flag. Inventory and sales are deterministic examples generated relative to the database date, never actual brand performance.

## Reusable prompt

> Set up a new isolated Stockroom demo for [brand] at [official HTTPS URL]. Use the approved same-origin JSON feed [path] or the attached catalog CSV. Verify each SKU, USD price and public source URL. Reject duplicate SKUs, off-origin links and incomplete records. Keep Stockroom branding, preserve all existing databases and use a new local slug [slug]. Generate [days] days of clearly labeled synthetic sales and a nonnegative stock snapshot. Run a disposable test, verify counts and that restarting does not duplicate rows. Report source limitations and never print secrets. Do not deploy or overwrite an existing catalog.
