// Loaded into the app by gmail.mjs: answers the app's calls to Google with invented emails. Everything else goes through as usual.
const day = 86_400_000;
const signature = (...lines) => ["Hi Ann,", "I have a role for you with our client Big Client Inc.", "MARKER-7781", "", "Thanks,", ...lines].join("\n");
const mails = [
  { from: '"Rita Verma_JAN2021" <rita@clifyx.com>', subject: "Data Engineer role", text: signature("Rita Verma", "Senior Technical Recruiter | Clifyx", "Direct: 555-010-7150") },
  { from: "Omar diaz <omar@genesis10.com>", subject: "BI role", text: "Can we talk tomorrow?" },
  { from: "Sam Lee <sam@quantomtech.com>", subject: "Hello", text: "Lunch?" },
  { from: "Copilot <copilot@optimhire.ai>", subject: "New role", text: signature("Copilot", "Recruiter") },
  { from: "Ant W <ant.wilson@supabase.com>", subject: "Your project was paused", text: "" },
  { from: '"(555) 010-7199" <1555.15550107199.abc@txt.voice.google.com>', subject: "New text message", text: "Hi" },
  { from: "Nora Old <nora@oldvendor.com>", subject: "Java role", text: signature("Nora Old", "Recruiter", "Oldvendor"), days: 400 },
].map((m, i) => ({ ...m, id: `m${i}`, at: Date.now() - (m.days ?? i + 1) * day }));

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "access" });
  if (url.hostname !== "gmail.googleapis.com") return real(input, init);
  const id = /messages\/(.+)$/.exec(url.pathname)?.[1];
  const q = url.searchParams.get("q") ?? "";
  const limit = (name, otherwise) => Number(new RegExp(`${name}:(\\d+)`).exec(q)?.[1] ?? otherwise) * 1000;
  if (!id) return Response.json({ messages: mails.filter((m) => m.at > limit("after", 0) && m.at < limit("before", 1e12)).filter((m) => !/from:\(/.test(url.searchParams.get("q")) || url.searchParams.get("q").includes(/<(.+)>/.exec(m.from)[1])).map((m) => ({ id: m.id })) });
  const m = mails.find((x) => x.id === id);
  const headers = [["From", m.from], ["To", "ann@gmail.com"], ["Subject", m.subject]].map(([name, value]) => ({ name, value }));
  const body = url.searchParams.get("format") === "full" ? { mimeType: "text/plain", body: { data: Buffer.from(m.text).toString("base64url") } } : { headers };
  return Response.json({ id, threadId: id, internalDate: String(m.at), payload: body });
};
