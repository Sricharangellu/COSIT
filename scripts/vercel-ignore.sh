#!/usr/bin/env bash
# Vercel "ignored build step": exit 1 builds, exit 0 skips.
# Production builds only from a merge of test (or hotfix/*) into main.
if [ "$VERCEL_ENV" != "production" ]; then
  exit 1
fi

first_line=${VERCEL_GIT_COMMIT_MESSAGE%%$'\n'*}
if [[ $first_line =~ ^Merge\ pull\ request\ \#[0-9]+\ from\ Sricharangellu/(test$|hotfix/) ]]; then
  exit 1
fi

echo "Skipping production build: main was not updated by a merge from test or hotfix/*."
exit 0
