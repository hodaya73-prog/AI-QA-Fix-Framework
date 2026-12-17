<div dir="rtl">

[English](../en/getting-started.md) · [עברית](getting-started.md)

# תחילת עבודה

> **Release Candidate.** הבדיקות האוטומטיות עוברות, אבל מחזור מלא עם מודל אמיתי עוד לא רץ. מתחילים על פרויקט סינתטי, לא על קוד של לקוח. ראו [מגבלות ידועות](../en/known-limitations.md).

## דרישות

| מה | הגרסה שנעשה בה שימוש |
|---|---|
| Windows 10 | הפלטפורמה היחידה שנתמכת היום |
| Node.js | ‏22.13+ או 23.5+ (הפיתוח על 24) |
| Git | ‏2.55 |
| GitHub CLI (`gh`) | ‏2.101, מחובר בחשבון הבעלים בלבד |
| Claude Code | ‏2.1.304, מותקן בחשבון הסוכן |

## 1. להכיר את המערכת בלי חשבון ובלי מודל

<div dir="ltr">

```powershell
git clone https://github.com/OWNER/AI-QA-Fix-Framework.git
```
```powershell
cd AI-QA-Fix-Framework
```
```powershell
node --test "tests/*.test.mjs"
```

</div>

הבדיקות משתמשות בפרויקטים חד־פעמיים ובתחליפים למודל ול-GitHub. הן לא מפעילות AI ולא צורכות מכסה. הריצה נמשכת כמה דקות.

## 2. בידוד
יוצרים חשבון ותיקיות נפרדים לסוכנים: [הקמת הבידוד](../en/isolation-setup.md). בחשבון שמחזיק הרשאות פרסום הסוכנים מסרבים לרוץ.

## 3. חיבור פרויקט
לפי [חיבור פרויקט](project-integration.md).

## 4. בדיקות חיות
הסוכנים לא יופעלו עד שאדם רשם שלוש בדיקות שעברו מול Claude Code אמיתי: [בדיקות חיות](../en/live-checks.md).

## 5. הרצת המחזור
לפי [מדריך ההפעלה](operating-guide.md).

</div>
