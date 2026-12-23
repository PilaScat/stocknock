# Status API

This document describes the one address that other programs can read.

## GET /api/status

It needs the key of the app, in `Authorization: Bearer <key>` or in `X-Api-Key: <key>`. Without a valid key it answers `401`.

```json
{
  "version": "2026.12.1",
  "openOrders": 1,
  "readyOrders": 0,
  "unsentMessages": 0,
  "orders": [
    { "id": 1, "name": "Office", "store": "eu", "ready": false, "available": 2, "items": 3, "total": 657.58, "vatIncluded": true, "currency": "EUR" }
  ],
  "stores": [
    { "store": "eu", "lastReadAt": "2026-12-22T10:00:21.000Z", "nextCheckAt": "2026-12-22T10:15:02.000Z", "problem": null }
  ]
}
```

- Only open orders are listed. `ready` is true when every item that is not optional can be bought.
- `total` includes the memory surcharge, and VAT when `vatIncluded` is true.
- `unsentMessages` counts the messages still to send: those that failed and those that wait for the end of the quiet hours.
- `lastReadAt` is the last complete read of the store, `null` before the first. `problem` says in English why the last round did not go well.

`GET /healthz` answers `{"ok":true}` without a key.

## gethomepage

```yaml
- Stocknock:
    href: http://IP:8791
    widget:
      type: customapi
      url: http://IP:8791/api/status
      headers:
        X-Api-Key: "{{HOMEPAGE_VAR_STOCKNOCK_KEY}}"
      mappings:
        - field: readyOrders
          label: Ready
          format: number
        - field: openOrders
          label: Open
          format: number
```
