[English](project-integration.md) · [עברית](../he/project-integration.md)

# Project integration

How to connect one project. Day-to-day use: [operating guide](operating-guide.md).

## Which projects fit today

| The project | Supported? |
|---|---|
| Node, tests run with `node --test`, no child processes | Yes (`node-permission`) |
| Another tool that is an `.exe` (for example Python) | Not tried; needs `external` isolation |
| npm scripts, Playwright, a browser | No |
| Tests against a database, or testing a site without its code | No |
| Repository with symbolic links, or a committed `.env` or key | No; the run is refused |
| SHA-256 repository, or a repository not on `github.com` | No |

A client project also needs every [gate in the roadmap](roadmap.md#gates-before-a-client-project) closed. **Today they are not.**

## Variables used below
In a PowerShell window of the **owner**. Replace only the value of `$id`:

```powershell
$id = 'my-project'
```
```powershell
$tool = 'C:\dev\AI-QA-Fix-Framework'; $ws = 'C:\qa-owner\ws'; $ex = 'C:\qa-exchange'
```
```powershell
$repo = "C:\qa-owner\repos\$id"; $cfg = "C:\qa-owner\config\$id\project-config.json"
```

The clone, the workspace, the exchange folder and the framework must be four separate folders, none inside another.

## 1. The owner's clone

```powershell
git clone https://github.com/OWNER/NAME.git $repo
```

## 2. Starting files

```powershell
node $tool\scripts\onboard.mjs --out C:\qa-owner\onboard\$id --workspace $ws
```

Existing files are never overwritten by this command.

| File written | Where it goes |
|---|---|
| `project-config.json`, `connection-checklist.md` | `C:\qa-owner\config\<id>\` |
| `qa\business-rules.md`, `qa\ux-checklist.md`, `qa\feature-template.md` | the project repository, through a normal pull request |
| `CLAUDE.md` | the project repository, only if it has none |
| `allowlist.json` (created in `$ws`) | stays there; add `"OWNER/NAME"` to `repositories` |

The next two commands are for the first time only, because `Copy-Item` overwrites:

```powershell
New-Item -ItemType Directory -Force C:\qa-owner\config\$id
```
```powershell
Copy-Item C:\qa-owner\onboard\$id\project-config.json, C:\qa-owner\onboard\$id\connection-checklist.md C:\qa-owner\config\$id
```

## 3. Write the rules
`qa/business-rules.md` and `qa/ux-checklist.md` define what "correct" means. Without them nothing runs. Give each rule an id (`R-001`, `U-09`), a sentence that can be quoted and checked, and its boundary values. Fill in or delete every «…» field, merge, and pull:

```powershell
git -C $repo pull --ff-only
```

## 4. Fill in `project-config.json`
See [agent configuration](agent-configuration.md), then:

```powershell
node $tool\scripts\validate.mjs $cfg
```

## 5. Create the labels
Once per project. It asks you to type `yes`:

```powershell
node $tool\scripts\publish.mjs labels --config $cfg --workspace $ws
```

## 6. Test the connection without starting an agent

```powershell
node $tool\scripts\order.mjs qa --config $cfg --repo $repo --workspace $ws --exchange $ex --dry-run
```
