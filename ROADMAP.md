# TrackFlow roadmap

Ideas for future versions, in the order they are worth building. Nothing here is built yet.

**Ground rule:** everything must work with free or open source tools.

**Before starting:** use the app with real data for a couple of weeks first. Real bank emails will show what needs fixing better than any list.

## App features

| # | Feature | What it does | Why it matters |
|---|---|---|---|
| 1 | Statement import (PDF/CSV) | Upload a bank or card statement and add the missing transactions | Catches payments the bank never emails about, the biggest gap in Gmail import |
| 2 | Approve several emails at once | Tick many emails under To review, then add or dismiss them together | Clears a long review list quickly |
| 3 | Monthly summary and unusual spending alerts | "Food is up 40% this month", sent as a notification | Tells you something without having to look |
| 4 | Learn from corrections | Change a shop's category once and it is remembered | Fewer repeat fixes |
| 5 | Suggested budgets | Propose limits based on past spending | Makes budgets easy to start |
| 6 | Card bill tracking | Due dates and the amount owed on each card | Helps avoid late fees |
| 7 | Duplicates across currencies | Match a dollar receipt to its rupee card alert | Stops foreign purchases counting twice |
| 8 | Savings goals | Set a target and follow progress each month | Gives saving a purpose |
| 9 | Offline entry | Add an expense with no signal and sync it later | Useful while travelling |
| 10 | Shared household account | Two or more people track spending together | Biggest job, so it comes last |

### Notes for building

- **1. Statement import:** reuse the duplicate rules in `src/lib/gmail/duplicate-rules.ts`, so payments already imported from email are not added again. Read CSV files with plain code and keep AI for PDFs, to save the free allowance.
- **2. Bulk approve:** leave out emails that ask a question, such as "Is this a self transfer?". Those need their own answer.
- **4. Learn from corrections:** the "don't count" rules in `src/lib/counting` already remember a choice per shop. Categories can work the same way.
- **7. Currencies:** exchange rates and card fees mean amounts never match exactly. Compare within a few percent, and ask instead of deciding.
- **9. Offline entry:** the service worker (`public/sw.js`) only shows an offline page today. It would need a queue that sends saved entries later.
- **10. Shared account:** every record belongs to one user today, so this changes the data model and permissions.

## AI chat

### What it can do today

- Totals and breakdowns by category, shop, month, payment method or type
- Leave out shops, categories or payment methods
- Find specific transactions
- Check budgets, subscriptions and who owes you money
- Convert between INR, USD and EUR
- Draft a new transaction, saved only after you confirm

### What to add next

| # | Feature | Example |
|---|---|---|
| 1 | Suggested questions based on your own data | "You spent more on Travel this month. See why?" |
| 2 | Fix entries by chat, with a confirm step | "Change yesterday's Uber to Travel" |
| 3 | Set budgets by chat | "Limit food to ₹8,000 a month" |
| 4 | Charts in answers | "Show my spending trend this year" |
| 5 | "Can I afford this?" answers | Uses budgets and upcoming bills |
| 6 | Written monthly summary | A short recap of where the money went |
| 7 | Receipt photos and voice | Send a photo or speak instead of typing |

### Notes for building

- **Changes need a confirm step.** Follow `proposeTransaction` in `src/lib/ai/tools.ts`: the AI drafts, the user approves, then it is saved. Never let the AI edit or delete directly.
- **The database does the maths.** Tools should return exact totals, so the AI never adds up rows itself.
- **Suggested questions should not use AI.** Work them out from the data with plain code. They load faster and save the free allowance.
- **Free limits are shared.** Chat, receipt scanning and Gmail import all use the same daily allowance, so prefer plain code wherever it is good enough.
