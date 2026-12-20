<div dir="rtl">

[English](README.md) · [עברית](README.he.md)

![AI QA & Fix Framework](assets/banner.svg)

![Status](assets/badge-status.svg) ![Automated tests](assets/badge-tests.svg) ![Node](assets/badge-node.svg) ![Platform](assets/badge-platform.svg) ![License](assets/badge-license.svg)

**שני סוכני AI בודקים ומתקנים תוכנה. אדם מחליט מה מתפרסם.**
סוכני QA ותיקון באגים לשימוש חוזר, מבוססי Claude Code, עם בדיקות אוטומטיות, מנגנוני הגנה ואישור אנושי לכל פרסום.

> **Release Candidate, לא מוכן ל-production.** הבדיקות האוטומטיות עוברות עם תחליף למודל ול-GitHub. **עוד לא רץ אף סוכן עם מודל אמיתי**, ולא בוצע מחזור מלא מול GitHub אמיתי. אין להשתמש על קוד של לקוח. ראו [מה הוכח ומה לא](#מה-הוכח-ומה-לא).

<p align="center">
  <a href="https://github.com/hodaya73-prog/AI-QA-Fix-Framework/releases/tag/demo-video-v1">
    <img src="assets/demo-video-preview.png" alt="סרטון הדגמה: AI QA & Fix Framework, Release Candidate" width="720">
  </a>
</p>

**סרטון הדגמה (1:49, באנגלית, עם מוזיקה):** [צפייה בעמוד ה-Release](https://github.com/hodaya73-prog/AI-QA-Fix-Framework/releases/tag/demo-video-v1) · [הורדת קובץ ה-MP4](https://github.com/hodaya73-prog/AI-QA-Fix-Framework/releases/download/demo-video-v1/AI-QA-Fix-Framework-demo.mp4) (11.9MB). הדוגמה בסרטון היא המחשה סינתטית עם תחליף למודל, לא הרצה חיה.

## למה זה קיים
AI יודע למצוא ולתקן תקלות מהר. הסיכון הוא במה שמסביב למהירות: "תיקון" שמחליש בדיקה, טענה בלי הוכחה, הוראה שמוסתרת בתוך טיקט, שינוי שמתפרסם בלי שאיש קרא אותו.

המערכת מקיפה את הסוכנים בתהליך:

| הצורך העסקי | המענה |
|---|---|
| לדעת שתקלה שדווחה אמיתית | תקלה מאומתת דורשת חוק כתוב ובדיקה שנכשלה פעמיים. כל השאר מסומן כחשד |
| להישאר בשליטה | שום דבר לא מגיע ל-GitHub לפני שאדם ראה תצוגה מקדימה והקליד `yes` |
| להגן על הבדיקות | סוכן לא יכול לשנות בדיקה קיימת |
| להרחיק הרשאות מה-AI | הסוכנים רצים בחשבון נפרד שאין בו אף הרשאה כזו |
| להשאיר עקבות | כל הרצה מתועדת: הזמנה, ראיות ותוצאה |

## שני הסוכנים

| | QA Agent | Fix Agent |
|---|---|---|
| תפקיד | מוצא ומוכיח תקלות, ומאמת תיקונים | מתקן טיקט אחד שאושר |
| כותב | טיקטים ודוח | בדיקה שנכשלת, תיקון מינימלי ו-commit מקומי אחד |
| לא יכול | לשנות קוד מוצר | לבצע push, למזג, לסגור או לגעת בקבצים מוגנים |

![חלוקת אחריות](assets/responsibility.svg)

## ארכיטקטורה

<div dir="ltr">

```mermaid
flowchart LR
    subgraph owner["Owner account (a person)"]
        O[order.mjs]
        P[publish.mjs]
    end
    subgraph agent["Agent account (no GitHub credentials)"]
        R[run-agent.mjs] --> A{{QA or Fix Agent}}
        A --> G[[guard hook]]
        G --> T[agent-tool: run, probe, diff, commit]
        T --> S[(sandboxed project copy)]
    end
    O -- "snapshot without history" --> R
    A -- "untrusted output" --> P
    P -- "after a typed yes" --> GH[(GitHub)]
    classDef navy fill:#0B1F3A,stroke:#2DD4BF,color:#FFFFFF
    classDef teal fill:#2DD4BF,stroke:#0B1F3A,color:#0B1F3A
    class O,P,R,T,S,GH navy
    class A,G teal
```

</div>

## מתקלה לתיקון מאומת

<div dir="ltr">

```mermaid
flowchart TD
    Q[QA Agent tests against written rules] --> T[Ticket with evidence]
    T --> H1{Person approves?}
    H1 -- no --> X[Nothing happens]
    H1 -- "yes: label agent-ready" --> F[Fix Agent: reproduce, failing test, smallest fix]
    F --> PR[Person previews and opens a pull request]
    PR --> V[QA Agent verifies the exact commit]
    V -- fail --> F
    V -- pass --> H2{Person reviews and merges}
    H2 --> RC[QA Agent re-checks the merged commit]
    RC --> C[Person closes the ticket]
    classDef agent fill:#0B1F3A,stroke:#2DD4BF,color:#FFFFFF
    classDef human fill:#FFFFFF,stroke:#0F9488,color:#0B1F3A,stroke-width:3px
    class Q,T,F,V,RC agent
    class H1,H2,PR,C human
```

</div>

## שכבות ההגנה
1. חשבון נפרד בלי הרשאות פרסום.
2. session מוגבל של Claude Code.
3. ‏Guard hook: כל פעולה של כלי אסורה אלא אם הותרה.
4. קוד הפרויקט רץ ב-sandbox.
5. ה-publisher מתייחס לכל תוצר כקלט לא מהימן.
6. אדם בודק, מאשר וממזג.

השכבות מצמצמות את מה שסוכן יכול לעשות. הן **לא** מבטיחות אבטחה מלאה: הרשת עדיין פתוחה, וראיות מחשבון הסוכן אפשר לזייף. ראו [מודל האבטחה](docs/en/security-model.md).

## מה המערכת מפיקה
דוגמאות **סינתטיות**, שנוצרו על ידי קוד ה-publisher האמיתי מפרויקט מומצא (המודל ו-GitHub היו תחליפים):
[טיקט](examples/reports/ticket.md) · [דוח תיקון](examples/reports/fix-report.md) · [אימות](examples/reports/verification.md) · [דוח QA (המחשה שנכתבה ידנית)](examples/reports/qa-report.md) · [פרויקט לדוגמה](examples/sample-project/)

פלט אמיתי של הגרסה הזו, בלי פרטים של המחשב שעליו רץ:

![הרצת הבדיקות](assets/screenshots/tests.svg)

![preflight מסרב לחשבון לא בטוח](assets/screenshots/preflight.svg)

![בדיקת הזמנה בלי להפעיל סוכן](assets/screenshots/order-dry-run.svg)

## איפה אפשר להשתמש
**המחשות בלבד. אף אחת מהן לא הורצה.** היום הפרויקט חייב להיות Node, עם בדיקות ב-`node --test` ובלי תהליכי בן.

| פרויקט | חוק לדוגמה | מה המחזור היה מטפל בו |
|---|---|---|
| מודול תמחור לחנות | "הזמנה של 50 ומעלה במשלוח חינם" | טעות גבול בדיוק ב-50 |
| API לאימות הזמנות מקום | "הזמנה לא יכולה להסתיים לפני שהתחילה" | טווח תאריכים בלתי אפשרי שהתקבל |
| ספריית הרשאות | "צופה לעולם לא יכול למחוק" | בדיקה חסרה באחד המסלולים |

## חיבור פרויקט חדש
1. מקימים [חשבון סוכן מבודד](docs/en/isolation-setup.md).
2. מריצים `scripts/onboard.mjs` וכותבים את החוקים העסקיים: [חיבור פרויקט](docs/he/project-integration.md).
3. רושמים את [הבדיקות החיות](docs/en/live-checks.md).
4. מריצים את המחזור: [מדריך הפעלה](docs/he/operating-guide.md).

אפשר להתחיל בלי חשבון ובלי מודל:

<div dir="ltr">

```powershell
node --test "tests/*.test.mjs"
```

</div>

## מה הוכח ומה לא

| תחום | מצב |
|---|---|
| נבנה | שתי הגדרות הסוכנים, הזמנה / הרצה / פרסום, guard, ‏sandbox, ‏preflight, שער הבדיקות החיות, חיבור פרויקט |
| בדיקות אוטומטיות | **116 בדיקות ייחודיות**, כל אחת רצה פעם אחת, כולן עוברות ב-Windows 10 עם Node 24 |
| מדומה בבדיקות האלה | המודל, GitHub, בדיקת בידוד החשבון, רישום הבדיקות החיות וגרסת Claude Code |
| לא הורץ | בדיקות חיות, כל סוכן חי, מחזור מלא ב-GitHub אמיתי, בידוד `external` עם תהליכים אמיתיים |
| נדרש לפני שימוש אצל לקוח | סגירת כל [שערי החובה](docs/en/roadmap.md#gates-before-a-client-project), ובהם בידוד רשת והגנת branch בצד השרת |

![בדיקות לפי אבן דרך](assets/test-history.svg)

באבני דרך קודמות חלק מהבדיקות נספרו יותר מפעם אחת. הגרף מבדיל בין הרצות לבין בדיקות ייחודיות. המספר הייחודי בגרסאות הקודמות מחושב: מספר ההרצות שתועד פחות החזרות הידועות.

## טכנולוגיות
Claude Code (subagents, hooks) · Node.js והמודל Permission Model שלו · Git bundles · GitHub CLI · JSON Schema · חשבונות והרשאות Windows

## תיעוד
| | |
|---|---|
| בעברית | [תחילת עבודה](docs/he/getting-started.md) · [חיבור פרויקט](docs/he/project-integration.md) · [מדריך הפעלה](docs/he/operating-guide.md) · [פרומפטים](docs/he/prompts.md) |
| באנגלית | [ארכיטקטורה](docs/en/architecture.md) · [הגדרת הסוכנים](docs/en/agent-configuration.md) · [אבטחה](docs/en/security-model.md) · [בדיקות](docs/en/testing-strategy.md) · [תקלות](docs/en/troubleshooting.md) · [מגבלות](docs/en/known-limitations.md) · [Roadmap](docs/en/roadmap.md) |

## אודות

**Hodaya Kakun | sAImplicity**
*AI Implementation & Business Automation Specialist*
[תיק העבודות ב-GitHub](https://github.com/hodaya73-prog)

המערכת תוכננה והובלה על ידי היוצרת ו**פותחה בעזרת Claude Code**. זה פרויקט עצמאי, שאינו קשור ל-Anthropic ואינו מאושר על ידה.

רישיון: [Apache-2.0](LICENSE).

</div>
