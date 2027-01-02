import Form from "next/form";
import Link from "next/link";
import { Card, Details, buttonClass, cn, formatDate } from "@/components/ui";
import { formatRate } from "@/lib/domain";
import { getTimeZone } from "@/lib/request-timezone";
import { statusLabel } from "@/lib/stages";
import { submissionHref } from "@/lib/submission-rules";
import { sentState, submittedHref, submittedVerdict, type SubmittedAnswer as Answer, type SubmittedGroup, type SubmittedRow } from "@/lib/submitted";
import { loadSentToClient, loadSubmitted } from "../search/submitted-data";
import { PartFailed } from "./part-failed";

const FEW = 3; // where the answer stands beside something else
const MOST = 200; // rows of one list
const link = "font-medium text-indigo-700 underline";

/** Who sent the person, when and at what rate, and below it for which job. Opens the submission. */
function Row({ s, timeZone, from, client }: { s: SubmittedRow; timeZone: string; from: string; client?: boolean }) {
  const day = (value: string) => formatDate(value, false, timeZone);
  const state = sentState(s);
  const sent = state === "unknown" ? "No date sent recorded" : state === "unsent" ? `Not sent yet, added ${day(s.created_at)}` : s.submitted_at ? `Submitted ${day(s.submitted_at)}` : "Submitted, date not recorded";
  const facts = [
    s.recruiter_name ? `Recruiter ${s.recruiter_name}` : null,
    s.rate === null ? "No rate recorded" : formatRate(s.rate, s.rate_unit),
    sent,
  ];
  const job = [s.job_title, s.reference_id ? `Reference ${s.reference_id}` : null, client ? (s.company_name ?? "Client not recorded") : null, statusLabel(s.status, s)];
  return (
    <li>
      <Link href={submissionHref(s, from)} prefetch={false} className="-mx-2 block min-h-11 rounded-md px-2 py-2 text-sm wrap-anywhere hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600">
        {/* Deleting a vendor empties the field, so an older record may have had one. */}
        <span className="font-medium text-slate-900">{s.vendor_name ?? "No vendor (direct, or the vendor was deleted)"}</span>
        <span className="text-slate-700"> · {facts.filter(Boolean).join(" · ")}</span>
        <span className="block text-xs text-slate-600">{job.filter(Boolean).join(" · ")}</span>
      </Link>
    </li>
  );
}

const Left = ({ of }: { of: number }) => (of > MOST ? <p className="mt-2 text-sm text-slate-600">These are the first {MOST} of {of}.</p> : null);

function Groups({ title, groups, timeZone, from, most = MOST }: { title?: string; groups: SubmittedGroup<SubmittedRow>[]; timeZone: string; from: string; most?: number }) {
  if (!groups.length) return null;
  const rows = groups.flatMap((g) => [...g.sent, ...g.unknown, ...g.unsent]);
  return (
    <div className="mt-4">
      {title ? <h3 className="text-sm font-semibold text-slate-900">{title}</h3> : null}
      <ul className="mt-1 divide-y divide-slate-100">
        {rows.slice(0, most).map((s) => <Row key={s.id} s={s} timeZone={timeZone} from={from} client />)}
      </ul>
      {most === MOST ? <Left of={rows.length} /> : null}
    </div>
  );
}

/** Keeps what was typed. Without a claim: an ordinary search does not say "no" to a word that may be no client at all. */
export function AskLink({ q }: { q: string }) {
  return (
    <p className="text-sm text-slate-700">
      <Link href={submittedHref(q)} prefetch={false} className={cn(link, "inline-block wrap-anywhere max-sm:py-3")}>
        Was I already submitted{q ? ` to "${q}"` : ""}?
      </Link>
    </p>
  );
}

/**
 * The answer for a client or a reference ID. `always`: the person asked, so "no" is an answer too. Otherwise it stands above ordinary results
 * and speaks up only when the whole name or the whole reference ID fits.
 */
export async function SubmittedAnswer({ q, always }: { q: string; always: boolean }) {
  const [{ value: answer, failed }, timeZone] = await Promise.all([loadSubmitted(q), getTimeZone()]);
  if (!answer)
    return (
      <div role="alert" className="space-y-2 text-sm text-red-700">
        <p>We couldn&apos;t check whether you were already submitted. This is not a &quot;no&quot;.</p>
        <Form action="/app/search" prefetch={false}>
          {always ? <input type="hidden" name="ask" value="submitted" /> : null}
          <input type="hidden" name="q" value={q} />
          <button className={buttonClass.secondary}>Check again</button>
        </Form>
        <p className="text-xs text-slate-600">Reference for support: {failed}</p>
      </div>
    );
  const exact: SubmittedGroup<SubmittedRow>[] = [...answer.client, ...answer.reference];
  if (!always && !exact.length) return <AskLink q={q} />;

  const verdict = submittedVerdict(answer, q);
  const from = submittedHref(q);
  const shared = { timeZone, from };
  return (
    <Card>
      {/* Around the heading: on it, the role would take its place. */}
      <div role="status">
        <h2 className={cn("text-base font-semibold wrap-anywhere", verdict.sure === "no" ? "text-slate-900" : "text-amber-900")}>{verdict.text}</h2>
      </div>
      <Groups groups={exact} most={always ? MOST : FEW} {...shared} />
      {always ? <Rest answer={answer} q={q} sure={verdict.sure === "yes"} {...shared} /> : <p className="mt-3 text-sm"><Link href={from} prefetch={false} className={cn(link, "inline-block max-sm:py-3")}>See the whole answer</Link></p>}
    </Card>
  );
}

/** What else may be this client, and why a "no" is not certain. */
function Rest({ answer, q, sure, ...shared }: { answer: Answer<SubmittedRow>; q: string; sure: boolean; timeZone: string; from: string }) {
  return (
    <>
      <Groups title="Other jobs of the same client" groups={answer.sameClient} {...shared} />
      <Groups title="Similar names or reference IDs" groups={answer.similar} {...shared} />
      {answer.through ? (
        <p className="mt-4 text-sm wrap-anywhere text-slate-700">
          &quot;{q}&quot; is also a vendor of yours: {answer.through} {answer.through === 1 ? "submission was" : "submissions were"} sent through it.
        </p>
      ) : null}
      {sure ? null : (
        <div className="mt-4 space-y-3 text-sm text-slate-700">
          {answer.noClient.length ? (
            <div>
              <p>
                {answer.noClient.length === 1 ? "1 sent submission has no client recorded, so it" : `${answer.noClient.length} sent submissions have no client recorded, so one of them`} could be for this client.
              </p>
              <div className="mt-2">
                <Details plain summary={answer.noClient.length === 1 ? "Show it" : "Show them"}>
                  <ul className="divide-y divide-slate-100">{answer.noClient.toReversed().slice(0, MOST).map((s) => <Row key={s.id} s={s} {...shared} />)}</ul>
                  <Left of={answer.noClient.length} />
                </Details>
              </div>
            </div>
          ) : null}
          <p>Try other ways to write the name, such as the short or the full one. A vendor may also have sent you without it being recorded here.</p>
        </div>
      )}
    </>
  );
}

/** On the page of a job: what was already sent to its client for other jobs. Only says so. It asks nothing and stops nothing. */
export async function SentToClient({ client, jobId, companies }: { client: { id: string; name: string }; jobId: string; companies: { id: string; name: string }[] }) {
  const [{ value, failed }, timeZone] = await Promise.all([loadSentToClient(client, jobId, companies, FEW), getTimeZone()]);
  if (!value) return <Card><PartFailed what="what was sent to this client before" reference={failed} /></Card>;
  if (!value.total) return null;
  return (
    <Card>
      <h2 className="text-base font-semibold wrap-anywhere text-slate-900">Already sent to {client.name} for other jobs ({value.total})</h2>
      <ul className="mt-1 divide-y divide-slate-100">{value.rows.map((s) => <Row key={s.id} s={s} timeZone={timeZone} from={`/app/jobs/${jobId}`} client={s.company_name !== client.name} />)}</ul>
      <p className="mt-2 text-sm"><Link href={submittedHref(client.name)} prefetch={false} className={link}>{value.total > FEW ? `See all ${value.total}` : "Check this client"}</Link></p>
    </Card>
  );
}
