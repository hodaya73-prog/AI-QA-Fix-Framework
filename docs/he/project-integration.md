<div dir="rtl">

[English](../en/project-integration.md) · [עברית](project-integration.md)

# חיבור פרויקט

איך מחברים פרויקט אחד. ההפעלה השוטפת: [מדריך ההפעלה](operating-guide.md).

## אילו פרויקטים מתאימים היום

| הפרויקט | נתמך? |
|---|---|
| Node, בדיקות ב-`node --test`, בלי תהליכי בן | כן (`node-permission`) |
| כלי אחר שהוא `.exe` (למשל Python) | לא נוסה. דורש בידוד `external` |
| npm scripts, Playwright, דפדפן | לא |
| בדיקות מול מסד נתונים, או בדיקת אתר בלי הקוד שלו | לא |
| ריפו עם symbolic links, או עם `.env` או מפתח ב-commit | לא. ההרצה נדחית |
| ריפו ב-SHA-256, או ריפו שאינו ב-`github.com` | לא |

פרויקט לקוח דורש גם שכל [שערי החובה](../en/roadmap.md#gates-before-a-client-project) סגורים. **היום הם לא סגורים.**

## משתנים לפקודות
בחלון PowerShell של **הבעלים**. מחליפים רק את `$id`:

<div dir="ltr">

```powershell
$id = 'my-project'
```
```powershell
$tool = 'C:\dev\AI-QA-Fix-Framework'; $ws = 'C:\qa-owner\ws'; $ex = 'C:\qa-exchange'
```
```powershell
$repo = "C:\qa-owner\repos\$id"; $cfg = "C:\qa-owner\config\$id\project-config.json"
```

</div>

ה-clone, ה-workspace, תיקיית ההחלפה ומערכת הסוכנים הם ארבע תיקיות נפרדות, שאף אחת מהן לא בתוך אחרת.

## 1. clone של הבעלים

<div dir="ltr">

```powershell
git clone https://github.com/OWNER/NAME.git $repo
```

</div>

## 2. קבצים התחלתיים

<div dir="ltr">

```powershell
node $tool\scripts\onboard.mjs --out C:\qa-owner\onboard\$id --workspace $ws
```

</div>

הפקודה לא דורסת קבצים קיימים.

| הקובץ שנוצר | לאן |
|---|---|
| `project-config.json`, `connection-checklist.md` | ‏`C:\qa-owner\config\<id>\` |
| `qa\business-rules.md`, `qa\ux-checklist.md`, `qa\feature-template.md` | לריפו של הפרויקט, ב-pull request רגיל |
| `CLAUDE.md` | לריפו של הפרויקט, רק אם אין לו כבר אחד |
| `allowlist.json` (נוצר ב-`$ws`) | נשאר שם. מוסיפים ל-`repositories` את `"OWNER/NAME"` |

שתי הפקודות הבאות הן לפעם הראשונה בלבד, כי `Copy-Item` דורס:

<div dir="ltr">

```powershell
New-Item -ItemType Directory -Force C:\qa-owner\config\$id
```
```powershell
Copy-Item C:\qa-owner\onboard\$id\project-config.json, C:\qa-owner\onboard\$id\connection-checklist.md C:\qa-owner\config\$id
```

</div>

## 3. כתיבת החוקים
הקבצים `qa/business-rules.md` ו-`qa/ux-checklist.md` מגדירים מה זה "תקין". בלעדיהם אין הרצה. לכל חוק מזהה (`R-001`, `U-09`), משפט שאפשר לצטט ולבדוק, וערכי גבול. ממלאים או מוחקים כל שדה «…», ממזגים, ומושכים:

<div dir="ltr">

```powershell
git -C $repo pull --ff-only
```

</div>

## 4. מילוי `project-config.json`
ראו [הגדרת הסוכנים](../en/agent-configuration.md), ואז:

<div dir="ltr">

```powershell
node $tool\scripts\validate.mjs $cfg
```

</div>

## 5. יצירת התוויות
פעם אחת לפרויקט. הפקודה מבקשת להקליד `yes`:

<div dir="ltr">

```powershell
node $tool\scripts\publish.mjs labels --config $cfg --workspace $ws
```

</div>

## 6. בדיקת החיבור בלי להפעיל סוכן

<div dir="ltr">

```powershell
node $tool\scripts\order.mjs qa --config $cfg --repo $repo --workspace $ws --exchange $ex --dry-run
```

</div>

</div>
