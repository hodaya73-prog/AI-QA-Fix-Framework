<div dir="rtl">

[English](../en/operating-guide.md) · [עברית](operating-guide.md)

# מדריך הפעלה

לפרויקט שכבר [חובר](project-integration.md). **המחזור המלא עוד לא רץ עם מודל אמיתי ו-GitHub אמיתי**, ולכן מריצים אותו קודם על פרויקט סינתטי, צעד צעד.

## מי עושה מה

| חשבון הבעלים | חשבון הסוכן | רק אדם |
|---|---|---|
| `order.mjs`, `publish.mjs`, `live-checks.mjs record`, `metrics.mjs` | `preflight.mjs`, `run-agent.mjs`, `live-checks.mjs run` | מתייג `agent-ready`, מקליד `yes`, סוקר, ממזג, סוגר |

## לפני כל יום עבודה
בחלון הבעלים מגדירים את [המשתנים](project-integration.md) ומעדכנים את הפרויקט:

<div dir="ltr">

```powershell
git -C $repo pull --ff-only
```

</div>

כל עוד יש הזמנה פתוחה, תיקיית מערכת הסוכנים נשארת נקייה, על ה-commit שרשום ב-`agents.version`.

בחלון הסוכן:

<div dir="ltr">

```powershell
$tool = 'C:\qa-tool\AI-QA-Fix-Framework'; $work = 'C:\qa-work'
```
```powershell
node $tool\scripts\preflight.mjs
```

</div>

כל שורה חייבת להיות `OK`.

## 1. ‏QA
בעלים:

<div dir="ltr">

```powershell
node $tool\scripts\order.mjs qa --config $cfg --repo $repo --workspace $ws --exchange $ex
```

</div>

רושמים את מזהה ההזמנה. בחשבון הסוכן:

<div dir="ltr">

```powershell
$order = 'ORDER-ID'
```
```powershell
node $tool\scripts\run-agent.mjs --order C:\qa-exchange\$order --workspace $work
```

</div>

בעלים: קוראים קודם בלי לפרסם, ואז מפרסמים.

<div dir="ltr">

```powershell
$order = 'ORDER-ID'; $run = "C:\qa-work\$id\runs\$order"
```
```powershell
node $tool\scripts\publish.mjs tickets --order $order --run $run --workspace $ws --dry-run
```
```powershell
node $tool\scripts\publish.mjs tickets --order $order --run $run --workspace $ws
```

</div>

טיקט על חוק שכבר יש לו טיקט פתוח לא יפורסם בלי `--allow-same-rule`. קוראים גם את `$run\outbox\qa-report.md`, כולל מה ש**לא** נבדק.

## 2. אישור אנושי ראשון: Triage
קוראים כל Issue ואת הבדיקה שמצורפת לו. ראיה מוכיחה שבדיקה נכשלה, לא שהיא בדקה את הדבר הנכון. כדי לאשר מוסיפים את התווית `agent-ready` ב-GitHub. עריכה של ה-Issue אחרי כן מבטלת את האישור.

## 3. תיקון
בעלים:

<div dir="ltr">

```powershell
node $tool\scripts\order.mjs fix --issue 12 --config $cfg --repo $repo --workspace $ws --exchange $ex
```

</div>

בחשבון הסוכן מריצים `run-agent.mjs` כמו למעלה. אחר כך הבעלים:

<div dir="ltr">

```powershell
node $tool\scripts\publish.mjs pr --order $order --run $run --workspace $ws --dry-run
```

</div>

קוראים את כל ה-diff לפני שמריצים קוד שהסוכן כתב. ואז:

<div dir="ltr">

```powershell
node $tool\scripts\publish.mjs pr --order $order --run $run --workspace $ws
```

</div>

אם הפרסום נדחה כי בדיקה קיימת או הגדרת בדיקות השתנו, קוראים את השינוי, ומוסיפים `--allow-test-changes` רק אם הוא מוצדק. בדיקה מדולגת נדחית עם הדגל ובלעדיו.

## 4. אימות עצמאי

<div dir="ltr">

```powershell
node $tool\scripts\order.mjs verify --issue 12 --pr 34 --config $cfg --repo $repo --workspace $ws --exchange $ex
```

</div>

בחשבון הסוכן: `run-agent.mjs`. בעלים:

<div dir="ltr">

```powershell
node $tool\scripts\publish.mjs verdict --order $order --run $run --workspace $ws --pr 34
```

</div>

## 5. אישור אנושי שני ובדיקה חוזרת
סוקרים וממזגים ידנית ב-GitHub. אחר כך `git -C $repo pull --ff-only`, מזמינים שוב `verify` עם אותם `--issue` ו-`--pr` (הוא ירוץ על commit המיזוג), מריצים ומפרסמים:

<div dir="ltr">

```powershell
node $tool\scripts\publish.mjs verdict --order $order --run $run --workspace $ws --pr 34 --post-merge
```

</div>

אדם סוגר את ה-Issue. מיזוג אינו פריסה.

## שחרור הזמנה שלא הגיעה ל-pull request
הדגל `--refund` מחזיר את הניסיון. משתמשים בו רק אם לא היה ניסיון אמיתי.

<div dir="ltr">

```powershell
node $tool\scripts\publish.mjs release --order $order --workspace $ws
```

</div>

אם הסוכן עצר וכתב דוח עצירה:

<div dir="ltr">

```powershell
node $tool\scripts\publish.mjs stop --order $order --run $run --workspace $ws
```

</div>

## תחזוקה
- אחרי עדכון של Claude Code, ‏Node או מערכת הסוכנים: מריצים את הבדיקות, ואז שוב את [הבדיקות החיות](../en/live-checks.md). רישום פג אחרי 30 יום כברירת מחדל.
- מדדים:

<div dir="ltr">

```powershell
node $tool\scripts\metrics.mjs --workspace $ws --project $id
```

</div>

כשמשהו נכשל: [פתרון תקלות](../en/troubleshooting.md).

</div>
