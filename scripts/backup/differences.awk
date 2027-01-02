# Compares two lists made by contents.sql and structure.sql and prints the names of what differs: nothing when the copy is complete.
#   awk -f differences.awk <list of live> <list of the copy>
# Counters ("sequence") move on while people save, also during a backup. So the list of live has each one twice, read before and after the dump,
# and the copy has to lie between the two.
function name(line,  w) {
  if (line ~ /^(rows|trigger) /) { split(line, w, " "); return w[1] " " w[2] }
  sub(/ [0-9]+ [0-9a-f]+$/, "", line); return line
}
NR == FNR && $1 == "sequence-before" { low[$2] = $3; next }
NR == FNR && $1 == "sequence" && NF == 3 { high[$2] = $3; next }
NR == FNR { live[$0] = 1; next }
$1 == "sequence" && NF == 3 { seen[$2] = 1; if (!($2 in low) || !($2 in high) || $3 + 0 < low[$2] + 0 || $3 + 0 > high[$2] + 0) print "sequence " $2; next }
$0 in live { delete live[$0]; next }
{ print name($0) }
END { for (line in live) print name(line); for (s in high) if (!(s in seen)) print "sequence " s }
