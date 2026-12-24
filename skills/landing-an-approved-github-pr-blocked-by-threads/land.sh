#!/bin/zsh
# Stop on any "Hold:" review thread; else reply to and resolve review threads, bring the branch current, then merge (or arm auto-merge) a GitHub PR.
# Usage: land.sh <pr> [-R owner/repo] [--replies replies.json] [--resolve-unreplied] [--wait SECS=600] [--dry-run]
#   replies.json: [{"cid":"<first comment databaseId of the thread>","body":"markdown"}]
# Exit: 0 merged (or armed with --wait 0) | 2 unresolved threads with no reply | 3 conflicts | 4 not merged in time | 5 bad state
#       6 no approval yet, or a standing changes-request (never merges or arms auto-merge on green CI alone)
#       7 held: an open review thread has a comment starting with "Hold:" (no option overrides it)
set -euo pipefail
PR=${1:-}; [[ $PR == <-> ]] || { sed -n "2,7p" $0; exit 5; }; shift; R=""; REPLIES=""; FORCE=0; WAIT=600; DRY=0
while (( $# )); do case $1 in
  -R) R=$2; shift 2;; --replies) REPLIES=$2; shift 2;; --resolve-unreplied) FORCE=1; shift;;
  --wait) WAIT=$2; shift 2;; --dry-run) DRY=1; shift;; *) print -u2 "unknown arg $1"; exit 5;; esac; done
[[ -n $R ]] || R=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
O=${R%/*}; N=${R#*/}; GR=(-R $R)
LOG=${LOG:-/tmp/land-pr/$N-$PR.log}; mkdir -p ${LOG:h}
say() { print -r -- "$(date +%T) $*" | tee -a $LOG; }
run() { if (( DRY )); then say "DRY: $*"; else "$@"; fi; }
me=$(gh api user --jq .login)

retry() { local i; for i in 1 2 3 4 5; do "$@" && return 0; say "retry $i: $1 failed (transient API error?)" >&2; sleep $((i*5)); done; return 1; }
pr() { retry gh pr view $PR $GR --json state,isDraft,mergeable,mergeStateStatus,reviewDecision,headRefOid,baseRefName,autoMergeRequest,author; }
s=$(pr); say "PR $R#$PR as $me: $(jq -c '{state,isDraft,mergeable,mergeStateStatus,reviewDecision}' <<<$s)"
[[ $(jq -r .state <<<$s) == MERGED ]] && { say "already merged"; exit 0; }
[[ $(jq -r .state <<<$s) == OPEN ]] || { say "not open"; exit 5; }

# Holds. Every page of threads and comments is read, and a read that fails or comes back short stops the run.
q_comments='comments(first:100,after:$after){totalCount pageInfo{hasNextPage endCursor} nodes{databaseId url bodyText author{login}}}'
q_threads="query(\$o:String!,\$n:String!,\$p:Int!,\$after:String){repository(owner:\$o,name:\$n){pullRequest(number:\$p){reviewThreads(first:100,after:\$after){totalCount pageInfo{hasNextPage endCursor} nodes{id isResolved isOutdated ${q_comments/,after:\$after/}}}}}}"
q_more="query(\$id:ID!,\$after:String){node(id:\$id){... on PullRequestReviewThread{$q_comments}}}"
page() { # <jq path to the connection> <gh api graphql args...>
  local sel=$1 out; shift
  out=$(gh api graphql "$@") || return 1
  [[ -n $out ]] || return 1
  jq -ce "select((.errors // [] | length) == 0) | $sel | select((.nodes|type) == \"array\" and (.totalCount|type) == \"number\" and (.pageInfo.hasNextPage|type) == \"boolean\")" <<<$out
}
pages() { # like page, but follows the cursor and prints all nodes; fails unless the count matches totalCount
  local after="" got all='[]' i
  for i in {1..100}; do
    got=$(retry page "$@" ${after:+-f} ${after:+"after=$after"}) || return 1
    all=$(print -r -- "$all"$'\n'"$got" | jq -cs '.[0] + .[1].nodes') || return 1
    if [[ $(jq -r .pageInfo.hasNextPage <<<$got) == false ]]; then
      jq -ce --argjson total "$(jq .totalCount <<<$got)" 'select(length == $total and (unique_by(.id // .databaseId) | length) == $total)' <<<$all; return
    fi
    after=$(jq -r '.pageInfo.endCursor // ""' <<<$got); [[ -n $after ]] || return 1
  done
  return 1
}
read_threads() {
  local all id more
  all=$(pages .data.repository.pullRequest.reviewThreads -f query=$q_threads -f o=$O -f n=$N -F p=$PR) || return 1
  for id in $(jq -r '.[] | select(.comments.pageInfo.hasNextPage != false) | .id' <<<$all); do
    more=$(pages .data.node.comments -f query=$q_more -f id=$id) || return 1
    all=$(print -r -- "$all"$'\n'"$more" | jq -cs --arg id $id '.[1] as $c | .[0] | map(if .id == $id then .comments = {totalCount: ($c|length), nodes: $c} else . end)') || return 1
  done
  jq -ce 'select(all(.[]; (.id|type) == "string" and (.isResolved|type) == "boolean"
    and (.comments.nodes|length) > 0 and (.comments.nodes|length) == .comments.totalCount
    and all(.comments.nodes[]; (.bodyText|type) == "string")))' <<<$all
}
ARMED=0 MINE='[]' ALL='[]'   # MINE: threads this run resolved; a hold added to one of them still counts
disarm() {
  (( ARMED )) || return 0
  if gh pr merge $PR $GR --disable-auto >>$LOG 2>&1; then say "auto-merge disarmed"
  else say "COULD NOT DISARM AUTO-MERGE, do it now: gh pr merge $PR -R $R --disable-auto"; fi
}
# Read the threads again and stop on a hold. Called first, and again right before each write.
check_holds() {
  local holds h
  ALL=$(read_threads) && holds=$(jq -r --argjson mine "$MINE" '.[] | select((.isResolved|not) or (.id as $i | $mine | index($i)))
      | .comments.nodes[] | select(.bodyText | test("^\\s*hold\\s*:"; "i")) | "\(.url) (by \(.author.login // "a deleted user"))"' <<<$ALL) \
    || { say "could not read every review thread; refusing to go on"; disarm; exit 5; }
  [[ -n $holds ]] || return 0
  for h in ${(f)holds}; do say "HELD: $h"; done
  say "to lift a hold: once it no longer applies, resolve the thread on GitHub (or edit the Hold: comment), then rerun. This script never resolves a held thread."
  (( ARMED )) || [[ $(jq -r .autoMergeRequest <<<$s) == null ]] || say "auto-merge is already armed on this PR and this run did not change that; to stop it: gh pr merge $PR -R $R --disable-auto"
  disarm; exit 7
}
check_holds
[[ $(jq -r .isDraft <<<$s) == false ]] || { say "draft: mark ready first (gh pr ready)"; (( DRY )) || exit 5; }

# 1. conflicts / behind
case $(jq -r .mergeable <<<$s) in
  CONFLICTING) say "CONFLICTS with $(jq -r .baseRefName <<<$s): merge the base in a worktree, resolve, test, push, rerun"; exit 3;;
esac
if [[ $(jq -r .mergeStateStatus <<<$s) == BEHIND ]]; then say "behind base: update-branch"; run gh pr update-branch $PR $GR | tee -a $LOG; fi

# 2. threads
T=$(jq -c '[.[] | select(.isResolved|not) | {id, isOutdated, cid: (.comments.nodes[0].databaseId|tostring), url: .comments.nodes[0].url,
  by: .comments.nodes[0].author.login, last: .comments.nodes[-1].author.login}]' <<<$ALL); say "unresolved threads: $(jq length <<<$T)"
missing=()
for row in ${(f)"$(jq -c '.[]' <<<$T)"}; do
  id=$(jq -r .id <<<$row); cid=$(jq -r .cid <<<$row); url=$(jq -r .url <<<$row); last=$(jq -r .last <<<$row)
  body=""; [[ -n $REPLIES ]] && body=$(jq -r --arg c $cid '.[]|select(.cid==$c)|.body' $REPLIES)
  if [[ -n $body ]]; then
    print -r -- $body > ${LOG:h}/body.$cid
    (( DRY )) || check_holds
    (( DRY )) && say "DRY: reply $url" || say "replied $(gh api -X POST repos/$R/pulls/$PR/comments/$cid/replies -F body=@${LOG:h}/body.$cid --jq .html_url)"
  elif [[ $last != $me ]] && (( ! FORCE )); then missing+=$url; continue; fi
  (( DRY )) || { check_holds; MINE=$(jq -c --arg i $id '. + [$i]' <<<$MINE) }
  run gh api graphql -f query="mutation{resolveReviewThread(input:{threadId:\"$id\"}){thread{isResolved}}}" --silent && say "resolved $url"
done
(( ${#missing} )) && { say "NO REPLY (draft one per thread, pass --replies): ${(j: :)missing}"; exit 2; }

# 3. approval gate: each person's latest APPROVED / CHANGES_REQUESTED from the full REST list (not latestReviews), author excluded
author=$(jq -r .author.login <<<$s)
latest=$(retry gh api repos/$R/pulls/$PR/reviews --paginate --slurp | jq -c --arg a "$author" '[.[][] | select(.user and .submitted_at and .user.login != $a and (.state == "APPROVED" or .state == "CHANGES_REQUESTED"))] | sort_by(.submitted_at) | group_by(.user.login) | map(last | {login: .user.login, state})')
appr=$(jq -r 'map(select(.state == "APPROVED") | .login) | join(" ")' <<<$latest)
cr=$(jq -r 'map(select(.state == "CHANGES_REQUESTED") | .login) | join(" ")' <<<$latest)
[[ -z $cr ]] || { say "CHANGES REQUESTED by: $cr (standing; refusing to merge or arm auto-merge until they re-review)"; exit 6; }
[[ -n $appr ]] || { say "NO APPROVAL: refusing to merge or arm auto-merge on green CI alone; get 1+ approval, then rerun"; exit 6; }
say "approved by: $appr"

# 4. merge: direct, else auto-merge with the repo's allowed method
m=$(gh api repos/$R --jq 'if .allow_squash_merge then "squash" elif .allow_merge_commit then "merge" else "rebase" end')
(( DRY )) && { say "DRY: gh pr merge --$m (then --auto)"; exit 0; }
check_holds
if gh pr merge $PR $GR --$m 2>>$LOG; then say "merged ($m)"; else
  check_holds
  say "direct merge refused, arming auto-merge"; ARMED=1; gh pr merge $PR $GR --$m --auto 2>&1 | tee -a $LOG; fi
end=$((SECONDS+WAIT))
while (( SECONDS < end )); do s=$(pr); [[ $(jq -r .state <<<$s) == MERGED ]] && break; (( ARMED )) && check_holds; sleep 15; done
s=$(pr); (( ARMED )) && [[ $(jq -r .state <<<$s) != MERGED ]] && check_holds
s=$(retry gh pr view $PR $GR --json state,mergeStateStatus,mergeCommit,reviewDecision,statusCheckRollup)
if [[ $(jq -r .state <<<$s) == MERGED ]]; then say "MERGED $(jq -r .mergeCommit.oid <<<$s)"; exit 0; fi
say "not merged yet: $(jq -c '{mergeStateStatus,reviewDecision,failing:[.statusCheckRollup[]|select((.conclusion//.state)|test("FAIL|ERROR|CANCEL"))|.name//.context],pending:[.statusCheckRollup[]|select((.status//"")|test("PROGRESS|QUEUED|PENDING"))|.name]}' <<<$s)"
(( WAIT == 0 )) && exit 0 || exit 4
