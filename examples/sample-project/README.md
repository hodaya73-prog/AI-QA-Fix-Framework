# Sample project (synthetic)

A two-file invented product with one deliberate boundary defect: `src/shipping.mjs` charges a fee for an order of exactly 50, while rule R-12 in `qa/business-rules.md` says it ships free. The existing test does not catch it.

It exists to try the framework without touching real code. See `../reports/` for what the publisher produces from such a defect.
