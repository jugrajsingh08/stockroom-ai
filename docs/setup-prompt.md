# Reusable brand setup prompt

Replace the bracketed values and provide an approved same-origin JSON feed or a catalog CSV. A brand homepage alone does not supply the catalog.

> Create an isolated Stockroom workspace for [brand] using [official HTTPS origin], [new slug] and [feed path or CSV]. Validate sku, name, category, price in USD and source_url for every item. Reject incomplete rows, duplicate SKUs and off-origin links. Preserve product provenance. Generate synthetic inventory and [days] days of sample sales. Keep all existing databases intact. Start the admin UI and agent endpoints for the same workspace. Check product counts, sign-in, authenticated JSON inventory, MCP tools/list and get_inventory for one SKU. Compare stock across all three interfaces. Restart and verify that rows were not duplicated. Report any missing inputs or failed checks without printing secrets.

## Reproduce the Adidas example

Follow the [local setup](../README.md) with embedded storage and no remote database URL. Stop the default local process first.

```powershell
npm.cmd run test:brand
npm.cmd run brand -- sample-data/adidas.json
```

Open http://127.0.0.1:43132 and check the brand. Use the same origin for /api/agent/v1 and /mcp. Configure the bridge with that MCP URL and a key from this isolated instance. See [brand setup](brand-setup.md) for feed limits, source links and restart behavior.
