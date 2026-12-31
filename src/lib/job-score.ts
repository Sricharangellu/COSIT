import type { RateUnit, WorkMode } from "@/lib/domain";
import type { SeniorityLevel } from "@/lib/job-search";

// Reads a job posting and scores it with fixed rules. No I/O and no AI. Matching is by exact words, never by guess.

/** Raise this when the same posting and person could get another score, so saved scores can be told apart. */
export const RULES_VERSION = 1;

const SKILLS: Record<string, string> = {
  Python: "python",
  Java: "java",
  Go: "golang|go(?=[,/ ]+(?:python|java|rust|c\\+\\+|typescript|kotlin))|(?<=python, )go",
  Rust: "rust",
  "C++": "c\\+\\+",
  "C#": "c#",
  ".NET": "\\.net",
  Scala: "scala",
  TypeScript: "typescript",
  JavaScript: "javascript",
  SQL: "sql",
  PyTorch: "pytorch",
  TensorFlow: "tensorflow",
  JAX: "jax",
  "scikit-learn": "scikit[- ]learn|sklearn",
  "Hugging Face": "hugging ?face",
  LangChain: "langchain",
  LangGraph: "langgraph",
  LlamaIndex: "llama ?index",
  LLMs: "llms?|large language models?",
  RAG: "rag|retrieval[- ]augmented(?: generation)?",
  "Prompt engineering": "prompt (?:engineering|design)",
  "Fine-tuning": "fine[- ]?tun(?:e|ed|ing)",
  Agents: "(?:ai|llm|autonomous|agentic) (?:agents?|systems|workflows)|multi-agent",
  Evaluation: "(?:model|llm|ai) evaluations?|evals",
  NLP: "nlp|natural language processing",
  "Computer vision": "computer vision",
  "Reinforcement learning": "reinforcement learning|rlhf",
  "Deep learning": "deep learning",
  "Machine learning": "machine learning|ml",
  "Recommendation systems": "recommend(?:ation|er) systems?",
  "Vector databases": "vector (?:databases?|stores?|search)|pinecone|weaviate|pgvector|faiss",
  MLOps: "mlops|ml ?ops",
  MLflow: "mlflow",
  Kubeflow: "kubeflow",
  SageMaker: "sagemaker",
  "Vertex AI": "vertex ai",
  Bedrock: "bedrock",
  Spark: "(?:apache |py)?spark",
  Airflow: "airflow",
  Kafka: "kafka",
  Ray: "ray",
  dbt: "dbt",
  Snowflake: "snowflake",
  Databricks: "databricks",
  "Power BI": "power ?bi",
  Tableau: "tableau",
  AWS: "aws|amazon web services",
  Azure: "azure",
  GCP: "gcp|google cloud(?: platform)?",
  Docker: "docker",
  Kubernetes: "kubernetes|k8s",
  Terraform: "terraform",
  "CI/CD": "ci/cd",
  FastAPI: "fastapi",
  Django: "django",
  Flask: "flask",
  "REST APIs": "rest(?:ful)? apis?",
  GraphQL: "graphql",
  PostgreSQL: "postgres(?:ql)?",
  MongoDB: "mongodb",
  Redis: "redis",
  React: "react",
  "Distributed systems": "distributed systems?",
  CUDA: "cuda",
  vLLM: "vllm",
};
const KNOWN = Object.entries(SKILLS).map(([name, p]) => ({
  name,
  inText: new RegExp(`(?<![\\w+#])(?:${p})(?![\\w+#])`, "i"),
  whole: new RegExp(`^(?:${p}|${name.replace(/[.+/]/g, "\\$&")})$`, "i"),
}));

const PREFERRED = /\b(nice[- ]to[- ]haves?|preferred|bonus|(?:a|big|strong) plus|ideally|desired|good to have|may also have|stand out)\b/i;
const REQUIRED =
  /\b(requirements?|required|qualifications|must[- ]have|what you.?(?:ll| will)? ?(?:need|bring)|what we(?:.?re| are)? look(?:ing)? for|what we require|who we.?re looking for|skills you.?ll need|who you are|about you|your (?:background|experience|profile)|you(?:.ve)? have|(?:ideal|successful) candidate|skills (?:and|&) experience|(?:might|may|will|could) (?:be a (?:good|great|strong) fit|thrive)|we.?d love to (?:hear|see)|you.?ll (?:bring|thrive)|experience you)\b/i;
const STOP =
  /\b(benefits|compensation|salary|what we offer|perks|equal opportunity|^about (?!you)|^why |responsibilities|what you.?ll (?:do|own|build|work on)|in this role|you will:?$|the impact|day[- ]to[- ]day|how to apply|application policy|interview process|our (?:mission|values|culture))/i;
const COMPANY = /^about|^why|benefit|compens|salary|perks|offer|equal|apply|policy|process|our /i;
const YEARS = /(\d{1,2})\s*(?:\+|-\s*\d{1,2}|–\s*\d{1,2}|to\s+\d{1,2})?\s*(?:or more\s+)?(?:years|yrs)\b/gi;
const ABOUT_WORK = /experience|building|working|developing|in (?:a|an|the)?\s*\w+/i;
/** Things only the person can judge. Shown word for word, never decided here. */
const CHECKS: [string, RegExp][] = [
  ["Work authorization or sponsorship", /sponsor(?:ship)?|work authori[sz]ation|authori[sz]ed to work|u\.?s\.? citizen/i],
  ["Security clearance", /security clearance|ts\/sci/i],
];

export const MAX_SKILLS = 40;
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export type Requirements = {
  required: string[];
  preferred: string[];
  years: number | null;
  /** "mentioned": the posting has no readable list of requirements, so these are skills it names elsewhere. */
  basis: "listed" | "mentioned" | "none";
};

/** Required skills, preferred skills and years, each taken from the words of the posting. */
export function understand(text: string): Requirements {
  const required = new Set<string>();
  const preferred = new Set<string>();
  const mentioned = new Set<string>();
  let years: number | null = null;
  let section: "body" | "required" | "preferred" | "company" = "body";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.length < 80) {
      if (PREFERRED.test(line)) section = "preferred";
      else if (REQUIRED.test(line)) section = "required";
      else if (STOP.test(line)) section = COMPANY.test(line) ? "company" : "body";
    }
    const soft = section === "preferred" || PREFERRED.test(line);
    const into = soft ? preferred : section === "required" ? required : section === "body" ? mentioned : null;
    if (into) for (const k of KNOWN) if (k.inText.test(line)) into.add(k.name);
    if (soft) continue;
    for (const m of line.matchAll(YEARS)) {
      const n = Number(m[1]);
      const after = line.slice(m.index + m[0].length, m.index + m[0].length + 80);
      if (n <= 20 && (years === null || n > years) && ABOUT_WORK.test(after)) years = n;
    }
  }
  const basis = required.size ? "listed" : mentioned.size ? "mentioned" : "none";
  const need = required.size ? required : mentioned;
  return {
    required: [...need].sort(byName).slice(0, MAX_SKILLS),
    preferred: [...preferred].filter((s) => !need.has(s)).sort(byName).slice(0, MAX_SKILLS),
    years,
    basis,
  };
}

/** Which of these skills a text names. Skills without a known pattern are looked for as typed. */
export function skillsNamed(text: string, skills: string[]): string[] {
  const lower = ` ${text.toLowerCase()} `;
  return skills.filter((s) => {
    const known = KNOWN.find((k) => k.whole.test(s.trim()));
    if (known?.inText.test(text)) return true;
    const own = s.trim().toLowerCase();
    for (let i = lower.indexOf(own); own && i > 0; i = lower.indexOf(own, i + 1))
      if (!/[\w+#]/.test(lower[i - 1]) && !/[\w+#]/.test(lower[i + own.length])) return true;
    return false;
  });
}

/** One key for the ways to write a skill: "k8s" and "Kubernetes" are the same, anything unknown stays as typed. */
export function skillKey(skill: string): string {
  const s = skill.trim();
  return (KNOWN.find((k) => k.whole.test(s))?.name ?? s).toLowerCase();
}

const SHORT: [RegExp, string][] = [
  [/machine[ -]learning/g, "ml"],
  [/generative[ -]ai|gen[ -]ai|genai/g, "genai"],
  [/natural language processing/g, "nlp"],
  [/large language models?|llms/g, "llm"],
  [/artificial intelligence/g, "ai"],
  [/ml ?ops/g, "mlops"],
  [/back[ -]end/g, "backend"],
  [/\bsr\b\.?/g, "senior"],
  [/\bjr\b\.?/g, "junior"],
  [/engineering/g, "engineer"],
];
const words = (value: string): string[] => SHORT.reduce((v, [a, b]) => v.replace(a, b), value.toLowerCase()).match(/[a-z0-9+#]+/g) ?? [];
const FILLER = new Set("software ai ml genai llm applied platform research product systems infrastructure infra data full stack backend senior staff".split(" "));
const some = (have: Set<string>, ...any: string[]) => any.some((w) => have.has(w));

/** The role's words in order, with only words like "software" between them. A Python role may be in any order. */
function fits(title: string[], role: string): boolean {
  const want = words(role);
  if (!want.length) return false;
  if (want.includes("python")) return want.every((w) => title.includes(w));
  return title.some((w, i) => {
    if (w !== want[0]) return false;
    let k = 1;
    for (const x of title.slice(i + 1)) {
      if (k < want.length && x === want[k]) k += 1;
      else if (!FILLER.has(x)) break;
    }
    return k === want.length;
  });
}

/** 1 for a target role, 0.6 for another AI/ML engineering title when the person looks for those, else 0. */
export function roleMatch(title: string, roles: string[]): { share: number; role: string | null } {
  const seq = words(title);
  const role = roles.filter((r) => fits(seq, r)).sort((a, b) => words(b).length - words(a).length)[0];
  if (role) return { share: 1, role };
  const ai = (have: Set<string>) => some(have, "ai", "ml", "genai", "llm", "nlp", "mlops");
  const have = new Set(seq);
  if (ai(have) && some(have, "engineer", "developer", "scientist") && roles.some((r) => ai(new Set(words(r))))) return { share: 0.6, role: null };
  return { share: 0, role: null };
}

/** The level a title states, or null. */
export function levelOf(title: string): SeniorityLevel | null {
  const t = new Set(words(title));
  if (some(t, "intern", "junior", "graduate", "entry")) return "junior";
  if (some(t, "principal", "distinguished", "fellow")) return "principal";
  if (some(t, "manager", "director", "head", "vp")) return "manager";
  if (t.has("staff")) return "staff";
  if (some(t, "senior", "lead")) return "senior";
  return null;
}

// ---------------------------------------------------------------------------
// Score
// ---------------------------------------------------------------------------
export const PARTS = ["role", "skills", "experience", "projects", "seniority", "work"] as const;
export type Part = (typeof PARTS)[number];
export const PART_LABEL: Record<Part, string> = {
  role: "Role",
  skills: "Skills",
  experience: "Experience",
  projects: "Projects",
  seniority: "Seniority",
  work: "Work preference",
};
export const DEFAULT_WEIGHTS: Record<Part, number> = { role: 25, skills: 25, experience: 20, projects: 15, seniority: 10, work: 5 };
/** With fewer points than this judged, a number would say more than is known. */
export const MIN_JUDGED = 60;

/** Confirmed facts and preferences only. Empty means unknown. */
export type Me = {
  roles: string[];
  levels: SeniorityLevel[];
  years: number | null;
  skills: string[];
  projects: { name: string; skills: string[] }[];
  work_modes: WorkMode[];
  min_pay: number | null;
  pay_unit: RateUnit;
  weights: Record<Part, number>;
};
export type Posting = {
  title: string;
  skills: string[];
  preferred_skills: string[];
  min_years: number | null;
  work_mode: WorkMode | null;
  salary_max: number | null;
  salary_unit: RateUnit;
  description?: string | null;
};
export type Reason = { part: Part; weight: number; points: number | null; why: string };
export type Score = { score: number | null; judged: number; parts: Reason[]; warnings: string[] };

/** Halves go to the even number, as in the discovery tool, so both give the same score. */
const round = (n: number) => (Math.abs(n % 1) === 0.5 ? 2 * Math.round(n / 2) : Math.round(n));
const list = (xs: string[]) => xs.join(", ") || "none";

/** A part that cannot be judged is left out. It never counts against the job. */
export function scoreJob(job: Posting, me: Me): Score {
  const parts: Reason[] = [];
  const warnings: string[] = [];
  const add = (part: Part, share: number | null, why: string) =>
    parts.push({ part, weight: me.weights[part], points: share === null ? null : round(me.weights[part] * share), why });

  if (!me.roles.length) add("role", null, "You have not set target roles");
  else {
    const { share, role } = roleMatch(job.title, me.roles);
    add("role", share, role ? `The title matches "${role}"` : share ? "An AI or ML engineering title, but not one of your target roles" : "The title is not one of your target roles");
  }

  const need = job.skills;
  const nice = job.preferred_skills;
  const mine = new Set(me.skills.map(skillKey));
  const has = (xs: string[]) => xs.filter((x) => mine.has(skillKey(x)));
  const lacks = (xs: string[]) => xs.filter((x) => !mine.has(skillKey(x)));
  if (!mine.size) add("skills", null, "You have no confirmed skills yet");
  else if (!need.length && !nice.length) add("skills", null, "No skills are listed for this job");
  else {
    const a = need.length ? has(need).length / need.length : null;
    const b = nice.length ? has(nice).length / nice.length : null;
    add(
      "skills",
      a === null ? b : b === null ? a : 0.8 * a + 0.2 * b,
      [need.length ? `Required and confirmed: ${list(has(need))}. Required, not confirmed: ${list(lacks(need))}.` : "", nice.length ? `Preferred and confirmed: ${list(has(nice))}.` : ""].filter(Boolean).join(" "),
    );
  }

  if (me.years === null) add("experience", null, "You have not set your years of experience");
  else if (job.min_years === null) add("experience", null, "The posting states no years");
  else {
    const why = `Asks for ${job.min_years}+ years, you have ${me.years}`;
    add("experience", me.years >= job.min_years ? 1 : me.years / job.min_years, why);
    if (job.min_years - me.years >= 3) warnings.push(why);
  }

  const asked = need.length ? need : nice;
  if (!me.projects.length) add("projects", null, "You have no confirmed projects with skills yet");
  else if (!asked.length) add("projects", null, "No skills are listed for this job");
  else {
    const proof = asked.flatMap((s) => {
      const project = me.projects.find((p) => p.skills.some((x) => skillKey(x) === skillKey(s)));
      return project ? [`${s}: ${project.name}`] : [];
    });
    add("projects", Math.min(1, (2 * proof.length) / asked.length), proof.join("; ") || "No project shows the skills asked for");
  }

  const level = levelOf(job.title);
  if (!me.levels.length) add("seniority", null, "You have not set a level");
  else if (!level) add("seniority", null, "The title states no level");
  else add("seniority", me.levels.includes(level) ? 1 : 0, `The title says ${level}, you want ${me.levels.join(" or ")}`);

  if (!me.work_modes.length) add("work", null, "You have not set a work arrangement");
  else if (!job.work_mode) add("work", null, "The posting does not state the work arrangement");
  else {
    const ok = me.work_modes.includes(job.work_mode);
    add("work", ok ? 1 : 0, `It is ${job.work_mode}, you want ${me.work_modes.join(" or ")}`);
    if (!ok) warnings.push(`The work arrangement is ${job.work_mode}`);
  }

  if (me.min_pay !== null && job.salary_max !== null && job.salary_unit === me.pay_unit && job.salary_max < me.min_pay)
    warnings.push(`Pays up to $${job.salary_max.toLocaleString("en-US")}, below your minimum of $${me.min_pay.toLocaleString("en-US")}`);
  for (const [name, pattern] of CHECKS) {
    const quote = sentenceWith(job.description ?? "", pattern);
    if (quote) warnings.push(`Check yourself, ${name.toLowerCase()}: "${quote}"`);
  }

  const known = parts.filter((p) => p.points !== null);
  const judged = known.reduce((sum, p) => sum + p.weight, 0);
  const points = known.reduce((sum, p) => sum + (p.points ?? 0), 0);
  return { score: judged >= MIN_JUDGED ? round((100 * points) / judged) : null, judged, parts, warnings };
}

function sentenceWith(text: string, pattern: RegExp): string | null {
  const m = pattern.exec(text);
  if (!m) return null;
  const end = m.index + m[0].length;
  const before = Math.max(text.lastIndexOf(".", m.index - 1), text.lastIndexOf("\n", m.index - 1));
  const rest = text.slice(end).search(/[.\n]/);
  return text.slice(m.index ? before + 1 : 0, rest < 0 ? undefined : end + rest).trim().slice(0, 200);
}

export type Band = "Excellent" | "Strong" | "Possible" | "Low";
export const bandOf = (score: number): Band => (score >= 85 ? "Excellent" : score >= 70 ? "Strong" : score >= 50 ? "Possible" : "Low");

/** Each job of a list with its match. Without one: an application was sent, so its status counts, or the job could not be read. */
export function withScores<T extends { id: string; sent_count: number }>(rows: T[], postings: (Posting & { id: string })[], me: Me | null): (T & { score: number | null })[] {
  const posting = new Map(postings.map((p) => [p.id, p]));
  return rows.map((j) => ({ ...j, score: me && !j.sent_count && posting.has(j.id) ? scoreJob(posting.get(j.id)!, me).score : null }));
}
/** Those without a match come last. Equal ones stay in the order they had. */
export const bestFirst = <T extends { score: number | null }>(rows: T[]): T[] => rows.toSorted((a, b) => (b.score ?? -1) - (a.score ?? -1));
