[English](CONTRIBUTING.md) · [עברית](README.he.md)

# Contributing

Thank you for looking. The project is a Release Candidate, so issues that report a gap between the documents and the code are especially welcome.

## Feedback
Use **Issues** for bug reports and improvement requests (there are forms for both) and **Pull Requests** for changes. English and Hebrew are both welcome.

## Before you start
- Open an issue and describe the problem before writing a large change.
- Report security problems privately: see [SECURITY.md](SECURITY.md).

## Rules
- No third-party npm packages.
- Write the failing test first. A change to a protection needs a test that fails without it.
- Never weaken a test or a protection to make something pass.
- Code, comments and file names in English.
- Do not commit credentials, personal data, local paths or material you do not have the right to share.
- Keep the English and Hebrew guides consistent when behaviour changes.

```powershell
node --test "tests/*.test.mjs"
```

By contributing you agree that your contribution is licensed under [Apache-2.0](LICENSE).
