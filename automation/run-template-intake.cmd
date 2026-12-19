@echo off
setlocal

"C:\Users\Samuel\.vscode\extensions\openai.chatgpt-26.51111.21308-win32-x64\bin\windows-x86_64\codex.exe" exec --approve-for-me --json -C "C:\project\test" --add-dir "C:\Users\Samuel\Downloads\template\unready" --skip-git-repo-check "Inspect the newest complete saved web page in C:\Users\Samuel\Downloads\template\unready. Import it as a new invitation template in C:\project\test. Copy its HTML and companion assets into frontend\templates\{slug}; preserve its design and asset paths; add a published template seed in backend\src\db.js; make its Template management card offer Preview and direct Edit mode; reuse the established editor behavior where compatible; do not modify existing templates; run syntax and asset-reference checks; then report the template name, slug, and validation results."

