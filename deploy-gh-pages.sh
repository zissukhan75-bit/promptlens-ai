#!/usr/bin/env bash
set -euo pipefail

REPO_NAME="${1:-promptlens-ai}"

if ! gh auth status >/dev/null 2>&1; then
  echo "GitHub account login nahi hai. Pehle login karein:"
  echo "  gh auth login -p https -w"
  exit 1
fi

GH_USER="$(gh api user --jq .login)"
echo "Logged in as: $GH_USER"

if ! git remote get-url origin >/dev/null 2>&1; then
  gh repo create "$REPO_NAME" --public --source=. --remote=origin --push
else
  git push -u origin main
fi

# Enable GitHub Pages using GitHub Actions workflow
gh api -X POST "repos/$GH_USER/$REPO_NAME/pages" \
  -f build_type="workflow" >/dev/null 2>&1 || \
gh api -X PUT "repos/$GH_USER/$REPO_NAME/pages" \
  -f build_type="workflow" >/dev/null 2>&1 || true

echo ""
echo "Deploy started! 30-60 seconds me aapka permanent Android PWA link live ho jayega:"
echo "  https://$GH_USER.github.io/$REPO_NAME/"
echo ""
echo "Is link ko phone Chrome me kholo -> Install App tap karo!"
