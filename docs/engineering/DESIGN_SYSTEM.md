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
| `ListCount`, `ListRows`, `ListLink`, `SortSelect`, `LayoutSwitch` | `src/app/app/_components/list-nav.tsx` | Inside a `ListFrame`: the count that takes the focus after filtering, the rows, links that keep the old rows until the new ones are there, sorting without table headings, table or board. A menu that loads a page (`JumpSelect`, `ViewBar`) waits for its button: arrow keys change a closed menu |
| `ShowSelect`, `AllArchived`, `LeftOut`, `ColumnPicker` | `list-parts.tsx`, `column-picker.tsx` beside it | In use, archived or all; what an empty list says when its records are archived; what the page could not use from an address; which columns to show |
| `StageMenu`, `MoveDialog` | `src/app/app/_components/stage-menu.tsx` | Changing the stage of a submission, everywhere. Asks before important moves. `MoveDialog` is the same in a window, for a table row |
| `Board`, `CardContent` | `board.tsx`, `board-card.tsx` beside it | The pipeline and what a card says |
| `PipelineBadge`, `Mark`, `ExceptionBadge` | `src/app/app/_components/status.tsx` | Where a submission stands, and that it is a second one on purpose |
| `alertsOf`, `Alerts` | `src/app/app/_components/alerts.tsx` | Follow-up due, RTR ending, sent twice. Always from here, so that every page says the same |
| `Timeline` | `src/app/app/_components/timeline.tsx` | History and logged activities together. The words are in `src/lib/timeline.ts` |
| `DuplicateQuestion`, `SimilarJobs`, `SimilarRecords` | `duplicate-question.tsx`, `similar-jobs.tsx`, `similar-records.tsx` beside it | Questions inside a form, above its button: a submission, a job, a vendor or contact that may exist already |
| `ArchiveControl` | `src/app/app/_components/archive-control.tsx` | Archive with its question, and "Bring back" |
| `FormNote`, `DoNotUseNote` | `form-note.tsx`, `choice-note.tsx` beside it | A sentence that depends on what is chosen. Informs, never blocks |
| `MoreDetails`, `EditLink`, `OpenField` | `more-details.tsx`, `edit-link.tsx` beside it | Fields few people need, and links that open and reach a field |
| `PartFailed` | `src/app/app/_components/part-failed.tsx` | In place of a part of a page that could not be read, with the reference |
| `SearchBox` | `src/app/app/_components/search-box.tsx` | The search on every personal page. Once, in the layout |
| `CrmForm` | `src/app/w/[id]/_crm/form.tsx` | Forms on workspace pages, and "save as a new contact". Still confirms with the browser's `confirm()` |

- **Color:** slate for text and surfaces, indigo for the main action and links. Badges: green good, amber warning, red problem,
  sky and indigo for progress. Never use color alone to say something.
- **Type:** Geist Sans. Page titles `text-2xl font-semibold tracking-tight`.
- **Two form components:** a fix to one usually belongs in the other too. Issue #3 was first fixed in only one.
- **Controls:** standard buttons and fields are at least 44 pixels high below 640 pixels. Input boundaries have stronger contrast. Keyboard focus is visible, including on links, buttons and field controls. Cards and empty states use less padding on small screens.
- **Forms:** keep what was typed when saving fails, show each error at its field, clear it when the field changes.
- **Dates:** show them in the user's time zone with `formatDate`.
- **Empty lists:** say what belongs there and how to add the first one. After a filter, say that nothing matched.
- **Words:** plain and specific. Never say something happened if the app only recorded it.
- **Check** each change at phone and desktop width, and with the keyboard alone.
