# tests/

```powershell
node --test "tests/*.test.mjs"
```

`live/` holds the checks that start a real Claude and use a little of your quota. They are never part of the command above.

See [the testing strategy](../docs/en/testing-strategy.md).
