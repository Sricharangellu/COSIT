#!/usr/bin/env bash
# Vercel "ignored build step": exit 1 builds, exit 0 skips.
# Production builds only from a merge of test, hotfix/* or a branch of GitHub's Revert button (revert-46-test) into main.
# If it skipped a build that is needed: docs/engineering/RUNBOOK.md, "The live site stays old after a merge".
if [ "$VERCEL_ENV" != "production" ]; then
  exit 1
fi

first_line=${VERCEL_GIT_COMMIT_MESSAGE%%$'\n'*}
if [[ $first_line =~ ^Merge\ pull\ request\ \#[0-9]+\ from\ Sricharangellu/(test$|hotfix/|revert-[0-9]+-) ]]; then
  exit 1
fi

echo "Skipping production build: main was not updated by a merge commit from test, hotfix/* or a revert."
exit 0
