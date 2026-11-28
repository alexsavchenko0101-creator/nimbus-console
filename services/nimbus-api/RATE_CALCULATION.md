# Nimbus Model Rate Configuration

## Owner's Exchange Rate
**$1 = 27 ₽** (owner's cost basis for APINET)

## APINET Published Rates for claude-sonnet-5-5

| Token Type | APINET Cost ($/1M) | Conversion (27 ₽/$) | Nimbus Cost (₽/1M) | Nimbus Cost (kopecks/1M) |
|---|---|---|---|---|
| Input tokens | $2.00 | × 27 | 54.00 ₽ | 5,400 |
| Output tokens | $10.00 | × 27 | 270.00 ₽ | 27,000 |
| Cache write (creation) | $2.50 | × 27 | 67.50 ₽ | 6,750 |
| Cache read | $0.10 | × 27 | 2.70 ₽ | 270 |

## Example NIMBUS_MODEL_RATES Configuration

### Without margin (break-even, pilot testing):
```json
{
  "claude-sonnet-5-5": {
    "inputKopecksPerMillion": 5400,
    "outputKopecksPerMillion": 27000,
    "cacheWriteKopecksPerMillion": 6750,
    "cacheReadKopecksPerMillion": 270
  }
}
```

### With 20% margin:
```json
{
  "claude-sonnet-5-5": {
    "inputKopecksPerMillion": 6480,
    "outputKopecksPerMillion": 32400,
    "cacheWriteKopecksPerMillion": 8100,
    "cacheReadKopecksPerMillion": 324
  }
}
```

### With 50% margin:
```json
{
  "claude-sonnet-5-5": {
    "inputKopecksPerMillion": 8100,
    "outputKopecksPerMillion": 40500,
    "cacheWriteKopecksPerMillion": 10125,
    "cacheReadKopecksPerMillion": 405
  }
}
```

## Notes

- These are **user-facing prices** in the Nimbus API `.env` file.
- The owner pays APINET separately and reconciles the shared APINET account.
- Cache token rates were added in migration `003_cache_tokens.sql` and code updated in this deployment.
- Setting `cacheWriteKopecksPerMillion` and `cacheReadKopecksPerMillion` to `0` will not charge cache tokens (not recommended for production).
- All rates must be positive integers; validation enforces this in `safeModelRates()`.

## Image generation: FLUX.1-schnell

The APINET storefront lists `black-forest-labs/FLUX.1-schnell` at **$0.0135 per request**. In APINET Top-up mode, 300 ₽ credits $10, so the credit basis is 30 ₽/$; applying the selected 20% Nimbus margin gives 36 ₽/$.

`$0.0135 × 36 ₽/$ = 0.486 ₽` per image. Rounded up to whole kopecks, configure **49 kopecks per generated image**:

```json
{
  "black-forest-labs/FLUX.1-schnell": {
    "imageKopecksPerImage": 49
  }
}
```

Merge this entry into the existing `NIMBUS_MODEL_RATES` JSON; do not replace the token rates already in the server configuration. The image rate is based on the storefront's per-request price and must be refreshed if APINET changes that price.
