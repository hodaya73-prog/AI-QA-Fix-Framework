[English](isolation-setup.md) · [עברית](../../README.he.md)

# Isolation setup (Windows)

Agents run as a separate, non-administrator Windows user. These commands reflect one Windows 10 setup. They change users and permissions: read each one, adapt it, and verify the result on your machine.

## Layout

| Folder | Holds | Owner | `qa-agent` |
|---|---|---|---|
| `C:\qa-tool` | a clean copy of the framework | full | read and execute |
| `C:\qa-owner` | clones, configuration, order records | full | **no access** |
| `C:\qa-exchange` | orders handed to the agent, record of live checks | write | read |
| `C:\qa-work` | the agent's run folders | read | write |

The path `C:\qa-exchange\live-checks.json` is fixed in the code.

## Create the user
In an elevated PowerShell. You type the password; do not store it in a file or a chat.

```powershell
$pw = Read-Host "Password for qa-agent" -AsSecureString
New-LocalUser -Name qa-agent -Password $pw -PasswordNeverExpires -UserMayNotChangePassword
Add-LocalGroupMember -Group Users -Member qa-agent
```

Then confirm that `(Get-LocalUser qa-agent).PasswordRequired` is `True`. An empty password creates an account that does not require one.

## Folders and permissions

```powershell
$owner = "YOUR-COMPUTER\your-user"
New-Item -ItemType Directory C:\qa-tool, C:\qa-owner, C:\qa-exchange, C:\qa-work
icacls C:\qa-tool /inheritance:r /grant:r "SYSTEM:(OI)(CI)F" "Administrators:(OI)(CI)F" "${owner}:(OI)(CI)F" "qa-agent:(OI)(CI)RX"
icacls C:\qa-owner /inheritance:r /grant:r "SYSTEM:(OI)(CI)F" "Administrators:(OI)(CI)F" "${owner}:(OI)(CI)F"
icacls C:\qa-exchange /inheritance:r /grant:r "SYSTEM:(OI)(CI)F" "Administrators:(OI)(CI)F" "${owner}:(OI)(CI)M" "qa-agent:(OI)(CI)RX"
icacls C:\qa-work /inheritance:r /grant:r "SYSTEM:(OI)(CI)F" "Administrators:(OI)(CI)F" "qa-agent:(OI)(CI)M" "${owner}:(OI)(CI)RX"
```

A folder created directly under `C:\` can inherit write access for every signed-in user. Check the folder that holds your own copy of the framework too.

## In the agent account
- The owner clones the framework into `C:\qa-tool`, at the same commit as the owner's copy.
- Install Claude Code, pin its version and disable auto-update.
- **Never** run `gh auth login` there, add an SSH key or set a `credential.helper`.
- Sign in to Claude. Read [known limitations](known-limitations.md) first: an environment token or API key does not reach the agent with the current code.

## Verify
From the agent account, reading the owner's home folder and `C:\qa-owner` must fail, and creating a file in `C:\qa-tool`, `C:\qa-exchange` or `C:\qa-owner` must fail. Then run `preflight.mjs`.
