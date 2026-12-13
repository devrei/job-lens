# Job Spec Lens

A local-first Electron prototype for applicants pursuing more than one kind of role. Keep a career profile, create multiple editable Markdown resume drafts, and compare target positions against a job posting using a local Ollama model.

## Run

Requirements: Node.js 22–25 (Node 22 recommended), npm, and [Ollama](https://ollama.com/) for AI features. The app itself works without Ollama for entering a profile and writing drafts manually. On npm versions that block dependency install scripts, allow Electron's install script so it can download the desktop runtime.

```sh
npm install
npm start
```

In another terminal, start Ollama if it is not already running and pull an instruction-following model:

```sh
ollama serve
ollama pull llama3.2
```

If Ollama is already running, skip `ollama serve`. In the app, use **Refresh** to list locally installed models and select one, or type the model name manually. Refresh does not install models. Models vary in quality; a stronger model may follow the requested JSON and citation format more reliably.

## Workflow

1. Enter factual career details and add up to 12 target positions. If you need ideas, ask local AI to suggest positions from your profile, review the explanations, and add the ones you want. Suggestions don't replace existing targets.
2. Select a target and generate a draft or create one manually. Edit and export Markdown; each generated draft is saved separately.
3. Paste a job posting, give it a library name, and optionally enter its URL for reference. Ask local AI to extract company details, dates, applicant count, experience, and skills. Save the job to retain its text, URL, and extracted details, and save again after changes. Load saved jobs from the library.
4. For a saved job, use **I applied** only after you submit an application. Confirm it, then optionally record the application date and later status. Enter posting dates, deadlines, and follow-up dates (up to 100 per job); use **Save tracking** to persist edits.
5. View local analytics and the calendar. Upcoming deadlines include today and the next 29 days. Required-skill counts come from saved AI extractions; applicant counts are displayed as individual, potentially outdated reports, not summed. The calendar uses manually entered dates and does not send reminders.
6. Compare a posting against your targets. Results show supporting quotes and qualifications not demonstrated by the profile; the model can also report that no target is clearly preferable.
7. Export a JSON backup to move your workspace or protect against loss. Importing replaces the current workspace and, if included, the saved-job library. Older backups without a job library leave existing saved jobs unchanged.

In **Settings**, choose light or dark theme, a date-entry/display format (YYYY-MM-DD, MM/DD/YYYY, or DD/MM/YYYY), and number grouping independently. The interface supports English, Mexican Spanish, Filipino (Tagalog), Korean, Hindi, Simplified Chinese, and Japanese. Translations were generated with locally run TranslateGemma, with some manual corrections, and have not been professionally reviewed; user-entered content, quoted sources, system dialogs, and some underlying error details remain in their original language. The translations are bundled and do not require TranslateGemma at runtime. By default the AI model chooses its response language; opt in to request the interface language instead. Models may not reliably follow this instruction. Settings are saved in the workspace and included in backups.

Use Tab and Shift+Tab to move between controls and Enter or Space to activate buttons. Switching workspace pages moves focus to the new page heading; calendar event buttons include their dates for screen readers. The layout adapts to narrower views, including when zoomed.

Generated suggestions, drafts, and assessments require human review. The model may invent or misinterpret facts despite the instructions. Extracted details and their quotes are based only on the pasted posting; the model may miss information and a real quote does not guarantee a correct interpretation. Dates are preserved as written in the extraction and must be entered separately for the calendar; relative dates are not guessed. An applicant count is included only when explicitly stated, not inferred from clicks. The analysis timestamp records when it was extracted, not when the count was originally observed. Match labels and model-reported confidence are subjective, uncalibrated judgments—not hiring probabilities. Suggestions and comparison output are temporary; added targets, the working profile and posting, drafts, and explicitly saved jobs are kept.

Input limits include 50,000 UTF-16 code units each for the profile and job posting, 150 per target position, and 100,000 per resume draft. Ollama HTTP responses are limited to 2,000,000 bytes and model discovery to 1,000 entries; comparison explanations, citations, and list lengths are also bounded. Backup imports and file exports are limited to 20,000,000 bytes. Oversized responses and files are rejected rather than truncated.

## Fictional examples

The app's example selector loads a fictional profile, its target positions, and a fictional job posting. Confirming replaces those three fields but preserves saved drafts. Export a backup first if you need to keep your current profile or posting.

[The dataset](data/fictional-cases.json) contains five fictional profiles, 20 fictional postings, and 20 proposed evaluation cases. The preferred target may be `null` when the example has insufficient evidence or neither target meets the stated requirements. The rationales are initial author-generated expectations, **not human-reviewed ground truth**. They are intended for discussion and testing, not as evidence of real-world model accuracy. No private career profile or job posting was used as source material.

## Privacy

The profile, drafts, and current working posting stay in Electron's local browser storage. The saved-job library is kept in a SQLite database in Electron's user-data directory. Neither is **encrypted by the app**. Exported backups and resumes are also unencrypted. Protect these files as you would any document containing personal details. Backups include the profile, working posting, targets, model name, drafts, and saved jobs. If the workspace cannot load, its raw recovery export does not include the separate saved-job database.

AI requests happen only when you request position suggestions, generate a draft, extract job details, or compare a job. They go to the Ollama server at `127.0.0.1:11434`: suggestions send the profile; draft generation sends the profile and selected target; job extraction sends the pasted posting; comparison sends the profile, all targets, and the posting. Refreshing the installed-model list also contacts local Ollama but sends no profile or job text. No hosted provider is configured. Ollama, the installed model, and the local machine are part of your trust boundary; review their settings separately.

This repository contains no real resume, private application notes, or job-post corpus. Use synthetic data for public examples and tests, and check rights before distributing third-party postings. Create a fresh public repository rather than copying private Git history.

## Development

```sh
npm test
npm run test:desktop
```

The desktop smoke test uses synthetic data and a temporary Electron profile. The prototype has no resume PDF export, profile file import, automated job collection, or application submission. It is not a hiring decision system.

The renderer's `public/app.js` coordinates workspace state and feature modules: `positions.js` handles targets and suggestions, `resumes.js` manages drafts, `jobs-view.js` manages the job library, `tracking.js` handles application dates and status, `comparison.js` displays job comparisons, and `insights-view.js` renders analytics and the calendar. The separate `insights.js` and `settings.js` contain calculations and formatting; `translations.js` contains bundled UI text.

To additionally check model discovery against a running local Ollama server with at least one installed model, run `TEST_OLLAMA_MODELS=1 npm run test:desktop`.

The standalone website is in [`site/`](site/), with a landing page, technology overview, and FAQ. Open `site/index.html` to preview it or deploy that directory as a static site. It describes source setup because an installer is not yet available.

## Job-post sourcing

This project intentionally does not scrape LinkedIn or other job sites. Users provide job-post text themselves; the app does not fetch postings or company information from a URL. Check applicable rights and terms before copying or sharing third-party content.
