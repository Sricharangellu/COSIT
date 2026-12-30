// The scripts for tests and release files create and drop databases and roles. This stops them unless Postgres is on this computer, also when
// the terminal still has the settings of a backup of live. Used by release-sql.mjs and test-db.sh.
const { PGHOST = "", PGHOSTADDR = "", PGSERVICE = "" } = process.env;
const isLocal = (host) => host === "" || host.startsWith("/") || ["localhost", "127.0.0.1", "::1"].includes(host);
if (PGSERVICE || ![PGHOST, PGHOSTADDR].every(isLocal)) {
  console.error("Stopped, nothing was done: this needs a Postgres on this computer. PGHOST, PGHOSTADDR or PGSERVICE point to another one. Unset them, or set PGHOST=localhost.");
  process.exit(1);
}
