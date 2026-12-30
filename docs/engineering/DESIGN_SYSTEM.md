# COSIT design system

The parts that exist in code. Use them before making new ones, and do not add a component library without asking.

| Part | File | Use for |
| --- | --- | --- |
| `Input`, `Textarea`, `Select`, `Field` | `src/components/ui.tsx` | Every form field. `Field` adds the label, required mark and error |
| `buttonClass` | `src/components/ui.tsx` | `primary` once per form, `secondary`, `danger`, `ghost` |
| `Card`, `CardTitle`, `PageHeader`, `EmptyState`, `Details` | `src/components/ui.tsx` | Page structure. `Details plain` inside a card: no second frame |
| `Badge` | `src/components/ui.tsx` | Status |
| `ActionForm`, `SubmitButton` | `src/components/action-form.tsx` | Forms on the personal pages |
| `ConfirmButton` | `src/components/action-form.tsx` | Deleting on the personal pages. Confirms in place. `variant="secondary"` for what can be undone, such as archiving |
| Menu entries | `src/app/app/_components/nav-entries.ts` | A new personal page: its one line here serves desktop and phone |
| `ListFrame`, `FilterPanel`, `FilterChips`, `ListSearch`, `JumpSelect`, `ViewBar`, `ListPages`, `ExportLink` | `src/app/app/_components/` | Lists with filters. The address holds the state (`src/lib/filters.ts`), a definition in `src/lib/list-defs.ts` says what can be filtered, `list-data.ts` reads |
| `CrmForm` | `src/app/w/[id]/_crm/form.tsx` | Forms on workspace pages, and "save as a new contact". Still confirms with the browser's `confirm()` |

- **Color:** slate for text and surfaces, indigo for the main action and links. Badges: green good, amber warning, red problem,
  sky and indigo for progress. Never use color alone to say something.
- **Type:** Geist Sans. Page titles `text-2xl font-semibold tracking-tight`.
- **Two form components:** a fix to one usually belongs in the other too. Issue #3 was first fixed in only one.
- **Forms:** keep what was typed when saving fails, show each error at its field, clear it when the field changes.
- **Dates:** show them in the user's time zone with `formatDate`.
- **Empty lists:** say what belongs there and how to add the first one. After a filter, say that nothing matched.
- **Words:** plain and specific. Never say something happened if the app only recorded it.
- **Check** each change at phone and desktop width, and with the keyboard alone.
